import { randomUUID } from 'node:crypto'
import {
  AcpRuntimeError,
  DEFAULT_EXECUTION_MODE,
  mcpToolRequiresApproval,
  ModelError,
  toAcpAgentId,
  toolRequiresApproval,
  type AgentEngine,
  type AgentId,
  type EngineRunControl,
  type ExecutionMode,
  type ModelTarget,
  type ToolApproval,
  type ToolApprovalResult,
  type ToolEvent,
} from '@ashore/agent-runtime'
import type {
  ApprovalRequest,
  CommitRunSteersRequest,
  Conversation,
  ConversationActivity,
  ConversationSnapshot,
  CreateRunSteerRequest,
  CreateRunSteerResponse,
  PendingSteer,
  ProcessNoteEntry,
  ProcessSteerEntry,
  Run,
  ToolSteps,
  UpdateRunSteerRequest,
} from '../contracts/index.ts'
import { waitWithin } from '../infra/index.ts'
import {
  activityFromToolSteps,
  sameConversationActivity,
  terminalConversationActivity,
} from './conversation-activity.ts'
import { ChatError } from './errors.ts'
import { asEngineResolver, type EngineResolver } from './engine-registry.ts'
import type { McpToolProvider } from './mcp-port.ts'
import { eventBase, isActiveRun, type RunSubscriptions } from './run-subscriptions.ts'
import type { StartedRun, StartRunResult, Store } from './store/index.ts'

type ToolStep = ToolSteps[number]

interface PendingApproval {
  id: string
  callId?: string
  decide(request: ApprovalRequest): boolean
  supersede(): boolean
}

export interface ActiveRun {
  controller: AbortController
  promise: Promise<void>
  run: Run
  assistantId: string
  agentId: AgentId
  instanceId?: string
  executionMode?: ExecutionMode
  mcpServerIds?: ReadonlySet<string>
  approvals: Map<string, PendingApproval>
  applying: boolean
  superseded: boolean
  hasProse: boolean
  inFlightCount: number
  control?: EngineRunControl
  pendingSteers: PendingSteer[]
  steerRequests: Map<string, CreateRunSteerResponse>
  liveOutputTails: Map<number, string>
  latestActivity: ConversationActivity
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
const MAX_PENDING_STEERS = 10
const MAX_LIVE_OUTPUT_TAIL_CHARS = 4096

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
      acp: undefined,
    }
  }
  if (approval.tool === 'acp_tool') {
    return {
      base: {
        tool: 'acp_tool' as const,
        ...(approval.acp.locations?.[0] ? { path: approval.acp.locations[0] } : {}),
        ...(approval.diffTruncated ? { diffTruncated: true } : {}),
        acp: approval.acp,
      },
      command: undefined,
      mcp: undefined,
      acp: approval.acp,
      acpOptions: approval.options,
      acpDiff: approval.diff,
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
    acp: undefined,
  }
}

export class RunExecutor {
  private readonly active = new Map<string, ActiveRun>()
  private readonly pendingFinalizations = new Map<string, PendingFinalization>()
  private readonly engines: EngineResolver
  private closed = false

  constructor(
    private readonly store: Store,
    engine: AgentEngine | EngineResolver,
    private readonly subscriptions: RunSubscriptions,
    private readonly options: {
      isClosing: () => boolean
      agentIdleTimeoutMs?: number
      mcp?: McpToolProvider
      onActivityChange?: (conversationId: string, activity: ConversationActivity | null) => void
    },
  ) {
    this.engines = asEngineResolver(engine)
  }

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

  isAcpBusy(profileId: string): boolean {
    const targetId = toAcpAgentId(profileId)
    return [...this.active.values()].some((task) => task.agentId === targetId)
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
    const initialActivity: ConversationActivity = {
      status: 'running',
      runId,
      updatedAt: started.run.updatedAt,
    }
    const task: ActiveRun = {
      controller: new AbortController(),
      run: started.run,
      assistantId: started.assistantId,
      agentId: started.agentId,
      approvals: new Map(),
      applying: false,
      superseded: false,
      hasProse: false,
      inFlightCount: 0,
      pendingSteers: [],
      steerRequests: new Map(),
      liveOutputTails: new Map(),
      latestActivity: initialActivity,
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
    this.options.onActivityChange?.(started.run.conversationId, initialActivity)
    return started.run
  }

  private syncActivity(task: ActiveRun, next: ConversationActivity): void {
    if (sameConversationActivity(task.latestActivity, next)) return
    task.latestActivity = next
    this.options.onActivityChange?.(task.run.conversationId, next)
  }

  activeActivity(conversationId: string): ConversationActivity | undefined {
    for (const task of this.active.values()) {
      if (task.run.conversationId === conversationId) return task.latestActivity
    }
    return undefined
  }

  overlayConversation(conversation: Conversation): Conversation {
    const live = this.activeActivity(conversation.id)
    return live ? { ...conversation, activity: live } : conversation
  }

  overlayConversations(conversations: Conversation[]): Conversation[] {
    if (!this.active.size) return conversations
    return conversations.map((conversation) => this.overlayConversation(conversation))
  }

  requestCancel(run: Run, superseded = false): Run {
    const task = this.active.get(run.id)
    if (!isActiveRun(run) || !task) return run
    if (superseded && run.status !== 'cancelling') task.superseded = true
    try {
      if (run.status === 'cancelling') return run
      const result = this.store.setRunStatus(run.id, 'cancelling')
      task.run = result.run
      this.syncActivity(task, {
        status: 'cancelling',
        runId: result.run.id,
        updatedAt: result.run.updatedAt,
      })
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

  decideApproval(run: Run, request: ApprovalRequest): void {
    const task = this.active.get(run.id)
    const approval = task?.approvals.get(request.approvalId)
    if (run.status !== 'running' || task?.controller.signal.aborted || !approval)
      throw new ChatError('approval_unavailable', '审批已失效，请查看当前任务')
    if (!approval.decide(request)) throw new ChatError('storage_unavailable', '审批决定保存失败')
  }

  overlayActiveSnapshot(snapshot: ConversationSnapshot): ConversationSnapshot {
    const activeRunId = snapshot.run?.id
    const task = activeRunId ? this.active.get(activeRunId) : undefined
    if (!task) return snapshot
    let messages = snapshot.messages
    if (task.liveOutputTails.size > 0 && messages.length > 0) {
      const last = messages.at(-1)
      if (last?.id === task.assistantId && last.toolSteps?.length) {
        let changed = false
        const overlaidSteps = last.toolSteps.map((step, index) => {
          const tail = task.liveOutputTails.get(index)
          if (tail && step.status === 'applying') {
            changed = true
            return { ...step, output: tail }
          }
          return step
        })
        if (changed) {
          messages = [...messages.slice(0, -1), { ...last, toolSteps: overlaidSteps }]
        }
      }
    }
    return {
      ...snapshot,
      conversation: { ...snapshot.conversation, activity: task.latestActivity },
      messages,
      ...(task.pendingSteers.length ? { pendingSteers: [...task.pendingSteers] } : {}),
    }
  }

  private publishSteersUpdated(task: ActiveRun): void {
    if (this.closed || task.controller.signal.aborted) return
    const sequence = this.store.bumpSequence(task.run.conversationId)
    this.subscriptions.publish({
      ...eventBase(task.run, sequence),
      type: 'run.steers_updated',
      pendingSteers: [...task.pendingSteers],
    })
  }

  private recordProcessSteer(
    task: ActiveRun,
    text: string,
    delivery: NonNullable<ProcessSteerEntry['delivery']>,
    id: string = randomUUID(),
    createdAt: string = new Date().toISOString(),
  ): ProcessSteerEntry {
    const entry: ProcessSteerEntry = {
      kind: 'steer',
      id,
      text,
      createdAt,
      delivery,
    }
    const sequence = this.store.appendProcessSteer(task.run.id, entry)
    this.subscriptions.publish({
      ...eventBase(task.run, sequence),
      type: 'message.process_steer',
      messageId: task.assistantId,
      entry,
    })
    return entry
  }

  private drainQueuedSteersAtBoundary(task: ActiveRun): void {
    if (!task.pendingSteers.length || this.closed || task.controller.signal.aborted) return
    const drained = task.pendingSteers.splice(0)
    try {
      for (const item of drained) {
        this.recordProcessSteer(task, item.text, 'queued', item.id, item.createdAt)
      }
      this.publishSteersUpdated(task)
    } catch {
      // Restore queue on transient storage failure so user steers are never silently dropped.
      task.pendingSteers.unshift(...drained)
      return
    }
    const merged = drained.map((item) => item.text).join('\n\n')
    void task.control?.steer(merged).catch(() => {})
  }

  private requireSteerTask(
    run: Run,
    code: 'run_not_active' | 'steer_already_committed',
    message: string,
  ): ActiveRun {
    const task = this.active.get(run.id)
    if (run.status !== 'running' || !task || task.controller.signal.aborted) {
      throw new ChatError(code, message)
    }
    return task
  }

  private finishSteer(
    task: ActiveRun,
    requestId: string,
    response: Omit<CreateRunSteerResponse, 'pendingSteers'>,
  ): CreateRunSteerResponse {
    const full: CreateRunSteerResponse = { ...response, pendingSteers: [...task.pendingSteers] }
    task.steerRequests.set(requestId, full)
    return full
  }

  async createSteer(run: Run, request: CreateRunSteerRequest): Promise<CreateRunSteerResponse> {
    const task = this.requireSteerTask(run, 'run_not_active', '当前任务已结束，请直接发送新消息')
    if (!task.control) {
      throw new ChatError('invalid_request', '当前执行代理不支持同轮插话')
    }
    const cached = task.steerRequests.get(request.requestId)
    if (cached) return cached
    const text = request.text.trim()
    if (!text) throw new ChatError('invalid_request', '插话内容不能为空')
    if (task.hasProse) {
      throw new ChatError('prose_already_streaming', '助手已开始输出回复，将改用平滑补充转向')
    }

    // Branch A: Waiting approval -> supersede pending approvals without writing to disk and pivot in-turn.
    if (task.approvals.size > 0) {
      const entry = this.recordProcessSteer(task, text, 'approval_override')
      for (const pending of [...task.approvals.values()]) pending.supersede()
      await task.control?.steer(text)
      return this.finishSteer(task, request.requestId, { delivery: 'approval_override', entry })
    }

    // Branch B: Applying step in auto mode -> enqueue into editable pending steer queue.
    if (task.applying && request.mode !== 'immediate') {
      if (task.pendingSteers.length >= MAX_PENDING_STEERS) {
        throw new ChatError('steer_queue_full', `待切入插话队列最多保留 ${MAX_PENDING_STEERS} 条`)
      }
      const steer: PendingSteer = { id: randomUUID(), text, createdAt: new Date().toISOString() }
      task.pendingSteers.push(steer)
      this.publishSteersUpdated(task)
      return this.finishSteer(task, request.requestId, { delivery: 'queued', steer })
    }

    // Branch C/D: Immediate cut-in (stop active command during applying, or interrupt thinking/steer directly).
    const entry = this.recordProcessSteer(task, text, 'immediate')
    if (task.applying) {
      await task.control?.steer(text)
      task.control?.abortActiveCommand?.()
    } else if (task.inFlightCount === 0 && task.control?.interruptAndSteer) {
      const interrupted = await task.control.interruptAndSteer(text)
      if (!interrupted) await task.control.steer(text)
    } else {
      await task.control?.steer(text)
    }
    return this.finishSteer(task, request.requestId, { delivery: 'immediate', entry })
  }

  updateSteer(run: Run, steerId: string, request: UpdateRunSteerRequest): PendingSteer {
    const task = this.requireSteerTask(run, 'steer_already_committed', '任务已结束或插话已切入')
    const target = task.pendingSteers.find((item) => item.id === steerId)
    if (!target) throw new ChatError('steer_already_committed', '该插话已切入执行或不存在')
    target.text = request.text.trim()
    this.publishSteersUpdated(task)
    return { ...target }
  }

  deleteSteer(run: Run, steerId: string): void {
    const task = this.requireSteerTask(run, 'steer_already_committed', '任务已结束或插话已切入')
    const index = task.pendingSteers.findIndex((item) => item.id === steerId)
    if (index < 0) throw new ChatError('steer_already_committed', '该插话已切入执行或不存在')
    task.pendingSteers.splice(index, 1)
    this.publishSteersUpdated(task)
  }

  async commitSteers(run: Run, request?: CommitRunSteersRequest): Promise<CreateRunSteerResponse> {
    const task = this.requireSteerTask(
      run,
      'steer_already_committed',
      '任务已结束或没有待切入的插话',
    )
    const index = request?.steerId
      ? task.pendingSteers.findIndex((item) => item.id === request.steerId)
      : -1
    if (request?.steerId ? index < 0 : !task.pendingSteers.length) {
      throw new ChatError('steer_already_committed', '该插话已切入执行或不存在')
    }
    const selected = request?.steerId
      ? task.pendingSteers.splice(index, 1)
      : task.pendingSteers.splice(0)

    let entry: ProcessSteerEntry | undefined
    for (const item of selected) {
      entry = this.recordProcessSteer(task, item.text, 'immediate', item.id, item.createdAt)
    }
    this.publishSteersUpdated(task)
    await task.control?.steer(selected.map((item) => item.text).join('\n\n'))
    if (task.applying) task.control?.abortActiveCommand?.()
    return {
      delivery: 'immediate',
      ...(entry ? { entry } : {}),
      pendingSteers: [...task.pendingSteers],
    }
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
    updateCurrentStep: (step: ToolStep) => boolean,
  ): Promise<ToolApprovalResult> {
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
        : approval.tool === 'acp_tool'
          ? (task.executionMode ?? DEFAULT_EXECUTION_MODE) !== 'full_auto'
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
    updateCurrentStep: (step: ToolStep) => boolean,
  ): Promise<ToolApprovalResult> {
    signal.throwIfAborted()
    if (approval.callId !== undefined) {
      for (const pending of task.approvals.values()) {
        if (pending.callId === approval.callId) {
          return Promise.reject(new Error('该工具步骤已有待处理的审批'))
        }
      }
    }
    const { base, command, mcp, acp, acpOptions, acpDiff } = toolStepFromApproval(approval)
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      const clear = () => {
        task.approvals.delete(id)
        signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        clear()
        reject(new Error('审批已中断', { cause: signal.reason }))
      }
      task.approvals.set(id, {
        id,
        ...(approval.callId !== undefined ? { callId: approval.callId } : {}),
        decide({ decision, optionId }) {
          let approved = decision === 'approve'
          let result: ToolApprovalResult = approved
          if (optionId !== undefined) {
            if (approval.tool !== 'acp_tool') {
              throw new ChatError('invalid_request', '当前审批不支持指定审批选项')
            }
            const matched = acpOptions?.find((option) => option.optionId === optionId)
            if (!matched) {
              throw new ChatError('invalid_request', '所选审批选项不存在或已失效')
            }
            approved = matched.kind?.startsWith('reject') ? false : approved
            result = { approved, optionId: matched.optionId }
          }
          clear()
          const saved = updateCurrentStep({
            ...base,
            ...(command ? { command } : {}),
            status: approved ? 'applying' : 'rejected',
          })
          if (saved) resolve(result)
          else reject(new ChatError('storage_unavailable', '审批决定保存失败'))
          return saved
        },
        supersede() {
          clear()
          const saved = updateCurrentStep({
            ...base,
            ...(command ? { command } : {}),
            status: 'superseded',
          })
          if (saved) resolve('superseded')
          else reject(new ChatError('storage_unavailable', '审批取代状态保存失败'))
          return saved
        },
      })
      signal.addEventListener('abort', abort, { once: true })
      const approvalPayload = acp
        ? {
            id,
            acp,
            ...(acpOptions?.length ? { options: acpOptions } : {}),
            ...(acpDiff ? { diff: acpDiff } : {}),
          }
        : mcp
          ? { id, mcp }
          : command
            ? { id, ...command }
            : {
                id,
                diff: (approval as Extract<ToolApproval, { preview: { diff: string } }>).preview
                  .diff,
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
    this.options.onActivityChange?.(conversationId, terminalConversationActivity(finished.run))
  }

  private async execute(
    {
      run,
      assistantId,
      engineKind,
      acp,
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
    let failure: ModelError | AcpRuntimeError | undefined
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
    const saveStep = (step: ToolStep, targetIndex?: number): boolean => {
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
        const sequence = this.store.saveToolSteps(run.id, next)
        toolSteps = next
        task.applying = next.some((item) => item.status === 'applying')
        this.subscriptions.publish({
          ...eventBase(run, sequence),
          type: 'message.tools_updated',
          messageId: assistantId,
          toolSteps,
        })
        this.syncActivity(task, activityFromToolSteps(task.run, toolSteps))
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
      task.inFlightCount = inFlight.size
      if (!watchdog) return
      if (inFlight.size > 0 || task.approvals.size > 0) watchdog.pause()
      else if (!controller.signal.aborted) watchdog.resume()
    }
    const updateApprovalStep = (rawCallId: string | undefined, step: ToolStep): boolean => {
      const callId = resolveCallId(rawCallId)
      const stepIndex = callId !== undefined ? stepIndexByCallId.get(callId) : undefined
      if (callId === undefined || stepIndex === undefined) return false
      const previous = toolSteps[stepIndex]
      const stopwatch = inFlight.get(callId)
      let durationMs = step.durationMs
      if (step.status === 'waiting_approval') stopwatch?.pause()
      else if (step.status === 'applying') stopwatch?.resume()
      else if (step.status === 'rejected' || step.status === 'superseded')
        durationMs = stopwatch?.finish()
      const saved = saveStep(
        {
          ...step,
          ...(previous?.startedAt ? { startedAt: previous.startedAt } : {}),
          ...(previous?.input ? { input: previous.input } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        },
        stepIndex,
      )
      if (saved) {
        if (step.status === 'rejected' || step.status === 'superseded') inFlight.delete(callId)
        syncWatchdog()
      }
      return saved
    }
    const handleToolEvent = (event: ToolEvent): void => {
      if (event.type === 'output') {
        if (this.closed || controller.signal.aborted) return
        const callId = resolveCallId(event.callId)
        const stepIndex = callId !== undefined ? stepIndexByCallId.get(callId) : undefined
        if (callId === undefined || stepIndex === undefined) return
        watchdog?.touch()
        const outputTail =
          event.outputTail.length > MAX_LIVE_OUTPUT_TAIL_CHARS
            ? event.outputTail.slice(-MAX_LIVE_OUTPUT_TAIL_CHARS)
            : event.outputTail
        if (!outputTail) return
        task.liveOutputTails.set(stepIndex, outputTail)
        try {
          const sequence = this.store.bumpSequence(run.conversationId)
          this.subscriptions.publish({
            ...eventBase(run, sequence),
            type: 'message.tool_output_delta',
            messageId: assistantId,
            stepIndex,
            outputTail,
          })
        } catch {
          // Ephemeral output streaming must never fail the underlying tool execution.
        }
        return
      }
      const base = {
        tool: event.tool,
        ...(event.path !== undefined ? { path: event.path } : {}),
        ...(event.mcp ? { mcp: event.mcp } : {}),
        ...(event.acp ? { acp: event.acp } : {}),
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
      task.liveOutputTails.delete(stepIndex)
      const wasApplying = task.applying
      const durationMs = stopwatch?.finish()
      const startedAt = previous?.startedAt
      const input = event.input ?? previous?.input
      const mcp = event.mcp ?? previous?.mcp
      const acpMeta = event.acp ?? previous?.acp
      const command = event.command ?? previous?.command
      const diffTruncated = event.diffTruncated ?? previous?.diffTruncated
      const createDirs = event.createDirs ?? previous?.createDirs
      const output = event.output ? trimToolOutput(event.output) : undefined
      saveStep(
        {
          ...base,
          ...(startedAt ? { startedAt } : {}),
          ...(mcp ? { mcp } : {}),
          ...(acpMeta ? { acp: acpMeta } : {}),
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
      if (wasApplying && !task.applying && task.pendingSteers.length > 0) {
        this.drainQueuedSteersAtBoundary(task)
      }
    }
    try {
      const resolvedMcp =
        engineKind !== 'acp' && mcpServerIds.length && this.options.mcp
          ? await this.options.mcp.resolveForRun(mcpServerIds, controller.signal)
          : undefined
      const acpMcpSpecs =
        engineKind === 'acp' && mcpServerIds.length && this.options.mcp
          ? this.options.mcp.resolveAcpMcpSpecs(mcpServerIds)
          : undefined
      const hasMcpTools = Boolean(resolvedMcp?.tools.length)
      const hasMcpContext = Boolean(
        resolvedMcp && (resolvedMcp.tools.length > 0 || resolvedMcp.unavailable.length > 0),
      )
      const engine = engineKind === 'acp' ? this.engines.get('acp') : this.engines.defaultEngine()
      if (!engine) {
        throw new AcpRuntimeError('acp_profile_unavailable', '当前运行模式未启用本地 ACP 代理')
      }
      const hasToolBudget = Boolean(workspaceRoot || hasMcpTools || acp)
      if (hasToolBudget) {
        watchdog = createIdleWatchdog(this.options.agentIdleTimeoutMs ?? MAX_AGENT_IDLE_MS, () =>
          failAgent('agent_limit_exceeded', '已连续 5 分钟无响应，任务已中止'),
        )
        watchdog.start()
      }
      const result = await engine.run({
        conversationId: run.conversationId,
        message: promptText,
        ...(expectExistingContext ? { expectExistingContext } : {}),
        ...(attachments.length ? { attachments } : {}),
        ...(!workspaceRoot && !acp ? { turn: { runId: run.id, replyId: assistantId } } : {}),
        ...(rewind ? { rewind } : {}),
        ...(target ? { target } : {}),
        ...(run.thinkingLevel ? { thinkingLevel: run.thinkingLevel } : {}),
        ...(acp
          ? {
              acp: {
                profileId: acp.profileId,
                ...(acp.externalSessionId ? { externalSessionId: acp.externalSessionId } : {}),
                ...(acp.sessionOptions ? { sessionOptions: acp.sessionOptions } : {}),
                ...(acpMcpSpecs?.length ? { mcpServers: acpMcpSpecs } : {}),
                onSessionBound: (sessionId: string) => {
                  this.store.bindExternalSession(run.conversationId, sessionId)
                },
              },
            }
          : {}),
        ...(workspaceRoot || hasMcpContext || acp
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
                  this.handleToolApproval(task, approval, signal, (step) =>
                    updateApprovalStep(approval.callId, step),
                  ),
              },
            }
          : {}),
        signal: controller.signal,
        onSessionControl: (control) => {
          task.control = control
        },
        onActivity: () => {
          if (this.closed || controller.signal.aborted) return
          watchdog?.touch()
        },
        onDelta: (delta) => {
          if (this.closed || controller.signal.aborted) return
          watchdog?.touch()
          if (delta.length > 0) task.hasProse = true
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
      if (error instanceof ModelError || error instanceof AcpRuntimeError) failure = error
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
