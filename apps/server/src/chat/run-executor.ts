import { randomUUID } from 'node:crypto'
import {
  DEFAULT_EXECUTION_MODE,
  mcpToolRequiresApproval,
  ModelError,
  toolRequiresApproval,
  type AgentEngine,
  type ExecutionMode,
  type ModelTarget,
  type ToolApproval,
  type ToolEvent,
} from '@ashore/agent-runtime'
import type { ApprovalRequest, ProcessNoteEntry, Run, ToolSteps } from '../contracts/index.ts'
import { waitWithin } from '../infra/index.ts'
import { ChatError } from './errors.ts'
import type { McpToolProvider } from './mcp-port.ts'
import { eventBase, isActiveRun, type RunSubscriptions } from './run-subscriptions.ts'
import type { StartedRun, StartRunResult, Store } from './store/index.ts'

type ToolStep = ToolSteps[number]

export interface ActiveRun {
  controller: AbortController
  promise: Promise<void>
  instanceId?: string
  executionMode?: ExecutionMode
  mcpServerIds?: ReadonlySet<string>
  approval?: {
    id: string
    tool: ToolApproval['tool']
    decide(
      decision: ApprovalRequest['decision'],
      upgradeExecutionMode?: ApprovalRequest['upgradeExecutionMode'],
    ): boolean
  }
  applying: boolean
  superseded: boolean
}

interface PendingFinalization {
  runId: string
  text: string | undefined
  thinking: string | undefined
  status: Exclude<Run['status'], 'running' | 'cancelling'>
  error: string | undefined
  errorCode: string | undefined
  toolSteps: ToolStep[] | undefined
  superseded: boolean
}

const MAX_RESPONSE_CHARACTERS = 1_000_000
const MAX_THINKING_CHARACTERS = 500_000
const MAX_PROCESS_NOTES = 200
const MAX_PROCESS_NOTE_CHARACTERS = 4000
const MAX_TOOL_OUTPUT_BYTES = 16_384
const MAX_AGENT_TOOLS = 200
const MAX_AGENT_IDLE_MS = 5 * 60_000

function createIdleWatchdog(timeoutMs: number, onExpire: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastActivityAt = 0
  let paused = true
  let cleared = false

  const schedule = (delayMs: number) => {
    clearTimeout(timer)
    timer = setTimeout(
      () => {
        timer = undefined
        if (cleared || paused) return
        const remaining = timeoutMs - (Date.now() - lastActivityAt)
        if (remaining > 0) {
          schedule(remaining)
          return
        }
        onExpire()
      },
      Math.max(0, delayMs),
    ).unref()
  }

  const arm = () => {
    if (cleared) return
    paused = false
    lastActivityAt = Date.now()
    if (timeoutMs <= 0) {
      onExpire()
      return
    }
    schedule(timeoutMs)
  }

  const pause = () => {
    if (cleared || paused) return
    paused = true
    clearTimeout(timer)
    timer = undefined
  }

  return {
    start: arm,
    resume: arm,
    touch() {
      if (!cleared && !paused) lastActivityAt = Date.now()
    },
    pause,
    clear() {
      pause()
      cleared = true
    },
  }
}

function createStopwatch() {
  let state: { activeMs: number; resumedAt?: number } | undefined
  const pause = () => {
    if (!state || state.resumedAt === undefined) return
    state.activeMs += Math.max(0, Date.now() - state.resumedAt)
    delete state.resumedAt
  }
  return {
    start() {
      state = { activeMs: 0, resumedAt: Date.now() }
    },
    pause,
    resume() {
      if (!state) state = { activeMs: 0, resumedAt: Date.now() }
      else if (state.resumedAt === undefined) state.resumedAt = Date.now()
    },
    finish(): number | undefined {
      if (!state) return undefined
      pause()
      const durationMs = Math.max(0, Math.round(state.activeMs))
      state = undefined
      return durationMs
    },
  }
}

function trimToolOutput(text: string): string {
  if (Buffer.byteLength(text, 'utf8') <= MAX_TOOL_OUTPUT_BYTES) return text
  const suffix = '\n[输出已截断]'
  const limit = MAX_TOOL_OUTPUT_BYTES - Buffer.byteLength(suffix, 'utf8')
  const sliced = Buffer.from(text, 'utf8').subarray(0, limit).toString('utf8')
  // Avoid leaving an unpaired trailing replacement character after slicing multi-byte UTF-8.
  return sliced.replace(/\uFFFD+$/, '') + suffix
}

function toolStepFromApproval(approval: ToolApproval) {
  if (approval.tool === 'mcp_tool') {
    return {
      base: {
        tool: 'mcp_tool' as const,
        mcp: approval.mcp,
      },
      command: undefined,
      mcp: approval.mcp,
    }
  }
  const { tool, path, preview } = approval
  const diffTruncated = 'diff' in preview && preview.truncated ? true : undefined
  const createDirs =
    'diff' in preview && preview.createDirs?.length ? preview.createDirs : undefined
  const command =
    'program' in preview
      ? {
          program: preview.program,
          args: preview.args,
          ...(preview.via ? { via: preview.via } : {}),
        }
      : undefined
  return {
    base: {
      tool,
      path,
      ...(diffTruncated ? { diffTruncated } : {}),
      ...(createDirs ? { createDirs } : {}),
    },
    command,
    mcp: undefined,
  }
}

export class RunExecutor {
  private readonly active = new Map<string, ActiveRun>()
  private readonly pendingFinalizations = new Map<string, PendingFinalization>()
  private closed = false

  constructor(
    private readonly store: Store,
    private readonly engine: AgentEngine,
    private readonly subscriptions: RunSubscriptions,
    private readonly options: {
      isClosing: () => boolean
      agentIdleTimeoutMs?: number
      mcp?: McpToolProvider
    },
  ) {}

  getActive(runId: string): ActiveRun | undefined {
    return this.active.get(runId)
  }

  activeEntries(instanceId?: string): Array<[string, ActiveRun]> {
    return [...this.active].filter(([, task]) => !instanceId || task.instanceId === instanceId)
  }

  isBusy(instanceId?: string): boolean {
    return instanceId
      ? [...this.active.values()].some((task) => task.instanceId === instanceId)
      : this.active.size > 0
  }

  isMcpBusy(serverId: string): boolean {
    return [...this.active.values()].some((task) => task.mcpServerIds?.has(serverId))
  }

  hasPendingFinalization(conversationId: string): boolean {
    return this.pendingFinalizations.has(conversationId)
  }

  retryFinalization(conversationId: string): void {
    const result = this.pendingFinalizations.get(conversationId)
    if (!result) return
    try {
      this.commitFinalization(conversationId, result)
    } catch {
      throw new ChatError('storage_unavailable', '任务结果暂未保存，请稍后重试')
    }
  }

  launch(
    started: StartRunResult,
    target: ModelTarget | undefined,
    workspaceRoot: string | undefined,
  ): Run {
    if (!started.created) return started.run
    const runId = started.run.id
    const task: ActiveRun = {
      controller: new AbortController(),
      applying: false,
      superseded: false,
      ...(workspaceRoot ? { executionMode: started.executionMode ?? DEFAULT_EXECUTION_MODE } : {}),
      ...(started.mcpServerIds.length ? { mcpServerIds: new Set(started.mcpServerIds) } : {}),
      promise: Promise.resolve()
        .then(() => this.execute(started, task, target, workspaceRoot))
        .catch(() => {
          if (this.closed) return
          console.error('任务结束状态保存失败，等待重试', runId)
          this.subscriptions.closeRun(runId, new Error('任务结束状态保存失败'))
        })
        .finally(() => this.active.delete(runId)),
      ...(target ? { instanceId: target.instanceId } : {}),
    }
    this.active.set(runId, task)
    return started.run
  }

  requestCancel(run: Run, superseded = false): Run {
    const task = this.active.get(run.id)
    if (!isActiveRun(run) || !task) return run
    if (superseded && run.status !== 'cancelling') task.superseded = true
    try {
      if (run.status === 'cancelling') return run
      const result = this.store.setRunStatus(run.id, 'cancelling')
      this.subscriptions.publish({
        ...eventBase(result.run, result.sequence),
        type: 'run.updated',
        run: result.run,
      })
      return result.run
    } finally {
      // A storage outage must not prevent stopping a still-running model.
      task.controller.abort()
    }
  }

  async supersede(conversationId: string, runId: string): Promise<void> {
    const snapshot = this.store.snapshot(conversationId)
    const latest = snapshot.run
    if (!latest || !isActiveRun(latest)) return
    if (latest.id !== runId)
      throw new ChatError('conversation_busy', '该会话已有更新的任务正在运行')
    const task = this.active.get(runId)
    if (!task) throw new ChatError('conversation_busy', '该会话已有任务正在运行')
    const hasApplyingStep = Boolean(
      snapshot.messages.at(-1)?.toolSteps?.some((step) => step.status === 'applying'),
    )
    if (task.applying || hasApplyingStep)
      throw new ChatError('conversation_busy', '操作正在执行，请等待结束或先手动停止')
    this.requestCancel(latest, true)
    if (!(await waitWithin(task.promise, 3000)))
      throw new ChatError('conversation_busy', '当前任务仍在停止中，请稍后重试')
    this.retryFinalization(conversationId)
  }

  decideApproval(run: Run, { approvalId, decision, upgradeExecutionMode }: ApprovalRequest): void {
    const task = this.active.get(run.id)
    const approval = task?.approval
    if (run.status !== 'running' || task?.controller.signal.aborted || approval?.id !== approvalId)
      throw new ChatError('approval_unavailable', '审批已失效，请查看当前任务')
    if (upgradeExecutionMode !== undefined) {
      if (decision !== 'approve')
        throw new ChatError('execution_mode_unsupported', '仅批准操作时可同时升级执行权限')
      if (approval.tool !== 'edit_file' && approval.tool !== 'create_file')
        throw new ChatError(
          'execution_mode_unsupported',
          '仅审批创建或修改文件时可升级为自动改文件',
        )
    }
    if (!approval.decide(decision, upgradeExecutionMode))
      throw new ChatError('storage_unavailable', '审批决定保存失败')
  }

  abortAll(): void {
    for (const task of this.active.values()) task.controller.abort()
  }

  waitActive(timeoutMs: number): Promise<boolean> {
    return waitWithin(
      Promise.allSettled([...this.active.values()].map((task) => task.promise)),
      timeoutMs,
    )
  }

  flushFinalizations(): void {
    for (const id of this.pendingFinalizations.keys()) {
      try {
        this.retryFinalization(id)
      } catch {
        // A failure in one conversation must not discard other results.
      }
    }
    if (this.pendingFinalizations.size)
      throw new ChatError('storage_unavailable', '任务结果暂未保存，请稍后重试')
  }

  markClosed(): void {
    this.closed = true
  }

  private handleToolApproval(
    task: ActiveRun,
    approval: ToolApproval,
    signal: AbortSignal,
    updateCurrentStep: (step: ToolStep, upgradeExecutionMode?: ExecutionMode) => boolean,
  ): Promise<boolean> {
    signal.throwIfAborted()
    const requiresApproval =
      approval.tool === 'mcp_tool'
        ? mcpToolRequiresApproval(approval.approvalPolicy, task.executionMode, {
            ...(approval.mcp.readOnlyHint !== undefined
              ? { readOnlyHint: approval.mcp.readOnlyHint }
              : {}),
            ...(approval.mcp.destructiveHint !== undefined
              ? { destructiveHint: approval.mcp.destructiveHint }
              : {}),
          })
        : toolRequiresApproval(task.executionMode ?? DEFAULT_EXECUTION_MODE, approval.tool)
    if (!requiresApproval) {
      const { base, command } = toolStepFromApproval(approval)
      const saved = updateCurrentStep({
        ...base,
        ...(command ? { command } : {}),
        status: 'applying',
      })
      if (!saved) return Promise.reject(new ChatError('storage_unavailable', '工具步骤保存失败'))
      return Promise.resolve(true)
    }
    return this.waitForApproval(task, approval, signal, updateCurrentStep)
  }

  private waitForApproval(
    task: ActiveRun,
    approval: ToolApproval,
    signal: AbortSignal,
    updateCurrentStep: (step: ToolStep, upgradeExecutionMode?: ExecutionMode) => boolean,
  ): Promise<boolean> {
    signal.throwIfAborted()
    const { base, command, mcp } = toolStepFromApproval(approval)
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      const clear = () => {
        delete task.approval
        signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        clear()
        reject(new Error('审批已中断', { cause: signal.reason }))
      }
      task.approval = {
        id,
        tool: approval.tool,
        decide(decision, upgradeExecutionMode) {
          clear()
          const approved = decision === 'approve'
          const nextMode: ExecutionMode | undefined =
            approved && upgradeExecutionMode === 'auto_edit' && task.executionMode !== 'full_auto'
              ? 'auto_edit'
              : undefined
          const saved = updateCurrentStep(
            {
              ...base,
              ...(command ? { command } : {}),
              status: approved ? 'applying' : 'rejected',
            },
            nextMode,
          )
          if (saved) {
            if (nextMode) task.executionMode = nextMode
            resolve(approved)
          } else reject(new ChatError('storage_unavailable', '审批决定保存失败'))
          return saved
        },
      }
      signal.addEventListener('abort', abort, { once: true })
      const approvalPayload = mcp
        ? { id, mcp }
        : command
          ? { id, ...command }
          : {
              id,
              diff: (approval as Extract<ToolApproval, { preview: { diff: string } }>).preview.diff,
            }
      if (
        !updateCurrentStep({
          ...base,
          status: 'waiting_approval',
          approval: approvalPayload,
        })
      ) {
        clear()
        reject(new ChatError('storage_unavailable', '审批预览保存失败'))
      }
    })
  }

  private finishRun(conversationId: string, result: PendingFinalization): void {
    // Retain the actual outcome until it commits. Reconnecting or retrying a
    // request retries this write, never the model call or a replacement result.
    this.pendingFinalizations.set(conversationId, result)
    this.commitFinalization(conversationId, result)
  }

  private commitFinalization(conversationId: string, result: PendingFinalization): void {
    const finished = this.store.finalizeRun(
      result.runId,
      result.text,
      result.status,
      result.error,
      result.errorCode,
      result.toolSteps,
      result.thinking,
      result.superseded,
    )
    this.pendingFinalizations.delete(conversationId)
    this.subscriptions.publish({
      ...eventBase(finished.run, finished.messageSequence),
      type: 'message.completed',
      message: finished.message,
    })
    this.subscriptions.publish({
      ...eventBase(finished.run, finished.runSequence),
      type: 'run.updated',
      run: finished.run,
    })
  }

  private async execute(
    {
      run,
      assistantId,
      expectExistingContext,
      mcpServerIds,
      rewind,
      promptText,
      attachments,
    }: StartedRun,
    task: ActiveRun,
    target?: ModelTarget,
    workspaceRoot?: string,
  ): Promise<void> {
    const { controller } = task
    let receivedCharacters = 0
    let receivedThinkingCharacters = 0
    let lastThinkingEntryId: string | undefined
    let receivedProcessNotes = 0
    let finalText: string | undefined
    let finalThinking: string | undefined
    let status: Run['status'] = 'completed'
    let failure: ModelError | undefined
    let agentFailure: { code: string; message: string } | undefined
    let toolSteps: ToolStep[] = []
    const stepIndexByCallId = new Map<string, number>()
    const inFlight = new Map<string, ReturnType<typeof createStopwatch>>()
    let lastCallId: string | undefined
    const resolveCallId = (callId?: string): string | undefined => callId ?? lastCallId
    const failAgent = (code: string, message: string) => {
      if (controller.signal.aborted) return
      agentFailure = { code, message }
      controller.abort()
    }
    const saveStep = (
      step: ToolStep,
      targetIndex?: number,
      upgradeExecutionMode?: ExecutionMode,
    ): boolean => {
      const append = targetIndex === undefined
      const current = append ? undefined : toolSteps[targetIndex]
      const settlingAction =
        !append &&
        current?.tool === step.tool &&
        current.status === 'applying' &&
        (step.status === 'completed' || step.status === 'failed' || step.status === 'interrupted')
      if (this.closed || (controller.signal.aborted && !settlingAction)) return false
      if (append && toolSteps.length >= MAX_AGENT_TOOLS) {
        failAgent('agent_limit_exceeded', `已达到 ${MAX_AGENT_TOOLS} 次工具调用上限`)
        return false
      }
      const next = [...toolSteps]
      if (append) next.push(step)
      else next[targetIndex] = step
      try {
        const sequence = this.store.saveToolSteps(run.id, next, upgradeExecutionMode)
        toolSteps = next
        task.applying = next.some((item) => item.status === 'applying')
        this.subscriptions.publish({
          ...eventBase(run, sequence),
          type: 'message.tools_updated',
          messageId: assistantId,
          toolSteps,
        })
        return true
      } catch {
        if (settlingAction) {
          toolSteps = next
          task.applying = next.some((item) => item.status === 'applying')
        }
        failAgent('storage_unavailable', '工具步骤保存失败')
        return false
      }
    }
    let watchdog: ReturnType<typeof createIdleWatchdog> | undefined
    const syncWatchdog = () => {
      if (!watchdog) return
      if (inFlight.size > 0 || task.approval) watchdog.pause()
      else if (!controller.signal.aborted) watchdog.resume()
    }
    const updateApprovalStep = (
      rawCallId: string | undefined,
      step: ToolStep,
      upgradeExecutionMode?: ExecutionMode,
    ): boolean => {
      const callId = resolveCallId(rawCallId)
      const stepIndex = callId !== undefined ? stepIndexByCallId.get(callId) : undefined
      if (callId === undefined || stepIndex === undefined) return false
      const previous = toolSteps[stepIndex]
      const stopwatch = inFlight.get(callId)
      let durationMs = step.durationMs
      if (step.status === 'waiting_approval') stopwatch?.pause()
      else if (step.status === 'applying') stopwatch?.resume()
      else if (step.status === 'rejected') durationMs = stopwatch?.finish()
      const saved = saveStep(
        {
          ...step,
          ...(previous?.startedAt ? { startedAt: previous.startedAt } : {}),
          ...(previous?.input ? { input: previous.input } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        },
        stepIndex,
        upgradeExecutionMode,
      )
      if (saved) {
        if (step.status === 'rejected') inFlight.delete(callId)
        syncWatchdog()
      }
      return saved
    }
    const handleToolEvent = (event: ToolEvent): void => {
      const base = {
        tool: event.tool,
        ...(event.path !== undefined ? { path: event.path } : {}),
        ...(event.mcp ? { mcp: event.mcp } : {}),
      }
      if (event.type === 'started') {
        const stepIndex = toolSteps.length
        const callId = event.callId ?? `step-${stepIndex}`
        const startedAt = new Date().toISOString()
        const stopwatch = createStopwatch()
        stopwatch.start()
        if (
          saveStep({
            ...base,
            startedAt,
            ...(event.input ? { input: event.input } : {}),
            status: 'running',
          })
        ) {
          lastCallId = callId
          stepIndexByCallId.set(callId, stepIndex)
          inFlight.set(callId, stopwatch)
          syncWatchdog()
        }
        return
      }
      const callId = resolveCallId(event.callId)
      const stepIndex = callId !== undefined ? stepIndexByCallId.get(callId) : undefined
      if (callId === undefined || stepIndex === undefined) return
      const previous = toolSteps[stepIndex]
      const stopwatch = inFlight.get(callId)
      inFlight.delete(callId)
      const durationMs = stopwatch?.finish()
      const startedAt = previous?.startedAt
      const input = event.input ?? previous?.input
      const mcp = event.mcp ?? previous?.mcp
      const command = event.command ?? previous?.command
      const diffTruncated = event.diffTruncated ?? previous?.diffTruncated
      const createDirs = event.createDirs ?? previous?.createDirs
      const output = event.output ? trimToolOutput(event.output) : undefined
      saveStep(
        {
          ...base,
          ...(startedAt ? { startedAt } : {}),
          ...(mcp ? { mcp } : {}),
          ...(input ? { input } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
          status: event.status,
          ...(event.summary !== undefined ? { summary: event.summary } : {}),
          ...(event.appliedDiff !== undefined ? { appliedDiff: event.appliedDiff } : {}),
          ...(diffTruncated ? { diffTruncated } : {}),
          ...(createDirs?.length ? { createDirs } : {}),
          ...(command ? { command } : {}),
          ...(output ? { output } : {}),
        },
        stepIndex,
      )
      syncWatchdog()
    }
    try {
      const resolvedMcp =
        mcpServerIds.length && this.options.mcp
          ? await this.options.mcp.resolveForRun(mcpServerIds, controller.signal)
          : undefined
      const hasMcpTools = Boolean(resolvedMcp?.tools.length)
      const hasMcpContext = Boolean(
        resolvedMcp && (resolvedMcp.tools.length > 0 || resolvedMcp.unavailable.length > 0),
      )
      const hasToolBudget = Boolean(workspaceRoot || hasMcpTools)
      if (hasToolBudget) {
        watchdog = createIdleWatchdog(this.options.agentIdleTimeoutMs ?? MAX_AGENT_IDLE_MS, () =>
          failAgent('agent_limit_exceeded', '已连续 5 分钟无响应，任务已中止'),
        )
        watchdog.start()
      }
      const result = await this.engine.run({
        conversationId: run.conversationId,
        message: promptText,
        ...(expectExistingContext ? { expectExistingContext } : {}),
        ...(attachments.length ? { attachments } : {}),
        ...(!workspaceRoot ? { turn: { runId: run.id, replyId: assistantId } } : {}),
        ...(rewind ? { rewind } : {}),
        ...(target ? { target } : {}),
        ...(run.thinkingLevel ? { thinkingLevel: run.thinkingLevel } : {}),
        ...(workspaceRoot || hasMcpContext
          ? {
              agent: {
                ...(workspaceRoot ? { workspaceRoot } : {}),
                ...(task.executionMode ? { executionMode: task.executionMode } : {}),
                ...(resolvedMcp && this.options.mcp
                  ? {
                      mcp: {
                        tools: resolvedMcp.tools,
                        ...(resolvedMcp.unavailable.length
                          ? { unavailable: resolvedMcp.unavailable }
                          : {}),
                        callTool: (serverId, toolName, args, callOptions) =>
                          this.options.mcp!.callTool(serverId, toolName, args, callOptions),
                      },
                    }
                  : {}),
                onToolEvent: handleToolEvent,
                requestApproval: (approval, signal) =>
                  this.handleToolApproval(task, approval, signal, (step, upgradeExecutionMode) =>
                    updateApprovalStep(approval.callId, step, upgradeExecutionMode),
                  ),
              },
            }
          : {}),
        signal: controller.signal,
        onActivity: () => {
          if (this.closed || controller.signal.aborted) return
          watchdog?.touch()
        },
        onDelta: (delta) => {
          if (this.closed || controller.signal.aborted) return
          watchdog?.touch()
          receivedCharacters += delta.length
          if (receivedCharacters > MAX_RESPONSE_CHARACTERS) {
            controller.abort(new Error('模型回复超过长度限制'))
            return
          }
          const sequence = this.store.append(run.id, delta)
          this.subscriptions.publish({
            ...eventBase(run, sequence),
            type: 'message.delta',
            messageId: assistantId,
            delta,
          })
        },
        onThinkingDelta: (delta, meta) => {
          if (this.closed || controller.signal.aborted || !delta) return
          watchdog?.touch()
          const separatorLength =
            meta?.entryId && receivedThinkingCharacters > 0 && meta.entryId !== lastThinkingEntryId
              ? 2
              : 0
          const remaining = MAX_THINKING_CHARACTERS - receivedThinkingCharacters - separatorLength
          if (remaining <= 0) return
          const chunk = delta.length > remaining ? delta.slice(0, remaining) : delta
          receivedThinkingCharacters += separatorLength + chunk.length
          if (meta?.entryId) lastThinkingEntryId = meta.entryId
          const sequence = this.store.appendThinking(run.id, chunk, meta)
          this.subscriptions.publish({
            ...eventBase(run, sequence),
            type: 'message.thinking_delta',
            messageId: assistantId,
            delta: chunk,
            ...(meta?.entryId ? { entryId: meta.entryId } : {}),
            ...(meta?.startedAt ? { startedAt: meta.startedAt } : {}),
          })
        },
        onProcessNote: ({ id, text }) => {
          if (this.closed || controller.signal.aborted) return
          watchdog?.touch()
          if (receivedProcessNotes >= MAX_PROCESS_NOTES) return
          const trimmed = text.trim()
          if (!trimmed) return
          receivedProcessNotes++
          const entry: ProcessNoteEntry = {
            kind: 'note',
            id,
            text:
              trimmed.length > MAX_PROCESS_NOTE_CHARACTERS
                ? `${trimmed.slice(0, MAX_PROCESS_NOTE_CHARACTERS - 1)}…`
                : trimmed,
          }
          const sequence = this.store.appendProcessNote(run.id, entry)
          this.subscriptions.publish({
            ...eventBase(run, sequence),
            type: 'message.process_note',
            messageId: assistantId,
            entry,
          })
        },
      })
      finalText = result.text.slice(0, MAX_RESPONSE_CHARACTERS)
      finalThinking = result.thinking
        ? result.thinking.slice(0, MAX_THINKING_CHARACTERS)
        : undefined
      if (controller.signal.aborted) status = this.options.isClosing() ? 'interrupted' : 'cancelled'
    } catch (error) {
      if (error instanceof ModelError) failure = error
      status = controller.signal.aborted
        ? this.options.isClosing()
          ? 'interrupted'
          : 'cancelled'
        : 'failed'
    } finally {
      watchdog?.clear()
    }
    if (this.closed) return
    if (agentFailure) status = 'failed'
    this.finishRun(run.conversationId, {
      runId: run.id,
      text: status === 'completed' ? finalText : undefined,
      thinking: status === 'completed' ? finalThinking : undefined,
      status,
      error:
        status === 'failed'
          ? (agentFailure?.message ?? failure?.message ?? '模型请求失败，请检查模型连接或稍后重试')
          : status === 'interrupted'
            ? '服务已停止，任务没有自动重放'
            : undefined,
      errorCode: status === 'failed' ? (agentFailure?.code ?? failure?.code) : undefined,
      toolSteps: toolSteps.length ? toolSteps : undefined,
      superseded: task.superseded && status === 'cancelled',
    })
  }
}
