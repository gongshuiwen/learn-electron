import type {
  AgentId,
  ApprovalRequest,
  Conversation,
  ConversationActivity,
  ConversationActivityEvent,
  ConversationSnapshot,
  CreateConversationRequest,
  CreateRunSteerRequest,
  ExecutionMode,
  Message,
  ModelRef,
  MovePinnedConversationRequest,
  ProcessNoteEntry,
  ProcessSteerEntry,
  RegenerateRunRequest,
  Run,
  RunEvent,
  SessionView,
  SetConversationOptionRequest,
  StartConversationRunRequest,
  StartRunRequest,
  UpdateConversationRequest,
} from '@/api'
import { acpProfileIdFromAgentId, BUILTIN_PI_AGENT_ID, isAcpAgentId, toAcpAgentId } from '@/lib'
import {
  DEMO_RUNNING_CHAT_CONVERSATION_ID,
  DEMO_RUNNING_CONVERSATION_ID,
  createDemoDataset,
  generateBatchConversations,
  type DemoDataset,
} from './demo-fixtures'
import { handleDemoWorkspaceRoute } from './demo-workspace'
import { getDevToolsState, type DemoScenarioId } from './state'

type StreamListener = { push: (event: RunEvent) => void; close: () => void }
type ActivityStreamListener = {
  push: (event: ConversationActivityEvent) => void
  close: () => void
}
type RunEventBody =
  | { type: 'snapshot'; snapshot: ConversationSnapshot }
  | { type: 'message.delta'; messageId: string; delta: string }
  | {
      type: 'message.thinking_delta'
      messageId: string
      delta: string
      entryId?: string
      startedAt?: string
    }
  | {
      type: 'message.tools_updated'
      messageId: string
      toolSteps: NonNullable<Message['toolSteps']>
    }
  | {
      type: 'message.tool_output_delta'
      messageId: string
      stepIndex: number
      outputTail: string
    }
  | { type: 'message.process_note'; messageId: string; entry: ProcessNoteEntry }
  | {
      type: 'message.process_note_delta'
      messageId: string
      entryId: string
      delta: string
      startedAt?: string
    }
  | { type: 'message.process_steer'; messageId: string; entry: ProcessSteerEntry }
  | { type: 'message.completed'; message: Message }
  | { type: 'run.updated'; run: Run }

const DEMO_LIVE_CMD_LOG_LINES = [
  '✔ SQLite v19 upgrades to v20 cleanly (36ms)',
  '▶ running test/http/chat.test.mjs (11/14)…',
  '✔ HTTP steer aborts running command and starts next round (88ms)',
  '✔ SSE stream preserves monotonic sequence across reconnects (112ms)',
  '▶ running test/component/chat/chat-service.test.mjs (12/14)…',
  '✔ idle watchdog pauses during approval and applying tools (145ms)',
  '✔ crash recovery interrupts unfinished runs without replay (214ms)',
  '▶ running test/component/contracts/validation.test.mjs (13/14)…',
  '✔ generated validators reject invalid steer payloads (19ms)',
  'ℹ 134 passed · 0 failed · waiting for final integration group…',
] as const

const READ_ONLY_MSG = '演示模式仅支持只读预览配置，请关闭演示数据后再修改。'
const encoder = new TextEncoder()

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })

const fail = (status: number, code: string, message: string) =>
  json({ error: { code, message } }, status)

const isActive = (run: Run | null | undefined) =>
  run?.status === 'running' || run?.status === 'cancelling'

function parseBody<T>(init?: RequestInit): T | null {
  if (typeof init?.body !== 'string' || !init.body) return null
  try {
    return JSON.parse(init.body) as T
  } catch {
    return null
  }
}

type ToolStep = NonNullable<Message['toolSteps']>[number]

function resolveApprovalOutcome(
  step: ToolStep,
  approved: boolean,
): { step: ToolStep; content: string } {
  const { approval, ...rest } = step
  if (!approved) {
    const summary =
      approval && 'program' in approval
        ? '已拒绝执行命令'
        : approval && 'mcp' in approval
          ? '已拒绝调用 MCP 工具'
          : approval && 'acp' in approval
            ? '已拒绝 ACP 代理操作'
            : '已拒绝本次文件写入'
    return {
      step: { ...rest, status: 'rejected', summary },
      content: '已收到拒绝决定，演示任务安全结束，工作区未发生任何变更。',
    }
  }
  if (approval && 'program' in approval) {
    return {
      step: {
        ...rest,
        status: 'completed',
        summary: '命令已退出 (0)',
        durationMs: 42,
        command: {
          program: approval.program,
          args: approval.args,
          ...(approval.via ? { via: approval.via } : {}),
        },
        output: '✔ 5 tests passed · 0 failed (42ms)\n演示命令已完成（未启动真实本机进程）。',
      },
      content:
        '已按你的批准完成演示命令执行（仅内存模拟，未启动本机进程），可在随行审阅台查看命令输出。',
    }
  }
  if (approval && 'mcp' in approval) {
    return {
      step: {
        ...rest,
        status: 'completed',
        summary: `已调用 ${approval.mcp.toolName}`,
        durationMs: 128,
        mcp: approval.mcp,
        output:
          '{"devLeakMatches":0,"chunks":14,"maxChunkKiB":318,"note":"演示结果（未实际调用外部 MCP）"}',
      },
      content:
        '已按你的批准完成演示 MCP 工具调用（仅内存模拟，未发出网络/子进程请求），可在随行审阅台查看输出。',
    }
  }
  if (approval && 'acp' in approval) {
    return {
      step: {
        ...rest,
        status: 'completed',
        summary: '执行完成',
        durationMs: 112,
        acp: approval.acp,
        ...(approval.diff ? { appliedDiff: approval.diff } : {}),
      },
      content: '已按你的批准完成演示 ACP 代理操作（仅内存模拟，未改动本地文件）。',
    }
  }
  return {
    step: {
      ...rest,
      status: 'completed',
      summary: '已批准并写入演示改动',
      durationMs: 95,
      ...(approval && 'diff' in approval ? { appliedDiff: approval.diff } : {}),
    },
    content:
      '已按你的批准完成演示写入（仅内存更新，未改动本地文件），可在随行审阅台查看留存的 Diff。',
  }
}

export class DemoRouter {
  private scenario: DemoScenarioId
  private dataset: DemoDataset
  private seq = 0
  private batchCount = 0
  private readonly streams = new Map<string, Set<StreamListener>>()
  private readonly activityStreams = new Set<ActivityStreamListener>()
  private readonly pending = new Map<
    string,
    { conversationId: string; messageId: string; prompt: string }
  >()
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>()

  constructor(scenario: DemoScenarioId) {
    this.scenario = scenario
    this.dataset = createDemoDataset(scenario)
  }

  ensureScenario(scenario: DemoScenarioId): void {
    if (this.scenario !== scenario) this.reset(scenario)
  }

  reset(scenario: DemoScenarioId = this.scenario): void {
    this.closeAllStreams()
    this.scenario = scenario
    this.batchCount = 0
    this.dataset = createDemoDataset(scenario)
  }

  seedBatchConversations(count = 30): number {
    this.batchCount += 1
    const generated = generateBatchConversations(
      this.dataset.projects,
      this.dataset.meta,
      count,
      this.batchCount,
    )
    this.dataset.conversations = [...this.dataset.conversations, ...generated.conversations]
    for (const [id, snapshot] of generated.snapshots) {
      this.dataset.snapshots.set(id, snapshot)
    }
    return generated.conversations.length
  }

  closeAllStreams(): void {
    for (const timer of this.timers.values()) clearInterval(timer)
    this.timers.clear()
    this.pending.clear()
    for (const set of this.streams.values()) for (const listener of set) listener.close()
    this.streams.clear()
    for (const listener of [...this.activityStreams]) listener.close()
    this.activityStreams.clear()
  }

  private id(prefix: string): string {
    return `${prefix}-${Date.now().toString(36)}-${++this.seq}`
  }

  private projectActivity(snapshot: ConversationSnapshot | undefined): ConversationActivity | null {
    const run = snapshot?.run
    if (!run || run.status === 'cancelled') return null
    if (run.status === 'running') {
      const steps = snapshot.messages.at(-1)?.toolSteps ?? []
      const waiting = steps.find((step) => step.status === 'waiting_approval')
      if (waiting) {
        const waitingSummary = waiting.path?.split(/[/\\]/u).filter(Boolean).at(-1)
        return {
          status: 'waiting_approval',
          runId: run.id,
          updatedAt: run.updatedAt,
          tool: waiting.tool,
          ...(waitingSummary ? { summary: waitingSummary } : {}),
        }
      }
      const activeStep = [...steps]
        .reverse()
        .find((step) => step.status === 'running' || step.status === 'applying')
      const activeSummary = activeStep?.path?.split(/[/\\]/u).filter(Boolean).at(-1)
      return {
        status: 'running',
        runId: run.id,
        updatedAt: run.updatedAt,
        ...(activeStep ? { tool: activeStep.tool } : {}),
        ...(activeSummary ? { summary: activeSummary } : {}),
      }
    }
    return {
      status: run.status,
      runId: run.id,
      updatedAt: run.updatedAt,
    }
  }

  private withActivity(conversation: Conversation): Conversation {
    const activity = this.projectActivity(this.dataset.snapshots.get(conversation.id))
    const { activity: _existing, ...rest } = conversation
    return activity ? { ...rest, activity } : rest
  }

  private emitActivity(conversationId: string, activity: ConversationActivity | null): void {
    if (!this.activityStreams.size) return
    const event: ConversationActivityEvent = {
      apiVersion: 1,
      type: 'activity.updated',
      conversationId,
      activity,
    }
    for (const listener of [...this.activityStreams]) listener.push(event)
  }

  private listConversations(): Conversation[] {
    const pinned = this.dataset.conversations.filter((c) => c.pinned)
    const rest = this.dataset.conversations
      .filter((c) => !c.pinned)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return [...pinned, ...rest].map((conversation) => this.withActivity(conversation))
  }

  private createConv(opts: {
    title?: string
    projectId?: string | undefined
    selection?: ModelRef | undefined
    executionMode?: ExecutionMode | undefined
    mcpServerIds?: string[] | undefined
    agentId?: AgentId | undefined
    sessionOptions?: Record<string, string> | undefined
  }): ConversationSnapshot {
    const project = opts.projectId
      ? this.dataset.projects.find((p) => p.id === opts.projectId)
      : undefined
    const acpProfileId = acpProfileIdFromAgentId(opts.agentId)
    const acpProfile = acpProfileId
      ? this.dataset.acpAgents.profiles.find((p) => p.id === acpProfileId)
      : undefined
    const resolvedOptions = acpProfile?.configOptions?.map((option) => {
      const override = opts.sessionOptions?.[option.id]
      return override && option.options.some((choice) => choice.value === override)
        ? { ...option, currentValue: override }
        : { ...option, options: [...option.options] }
    })
    const now = new Date().toISOString()
    const selection = acpProfile
      ? undefined
      : (opts.selection ?? this.dataset.meta.selection ?? undefined)
    const conversation: Conversation = {
      id: this.id('demo-conv'),
      title: opts.title ?? project?.name ?? '新演示对话',
      createdAt: now,
      updatedAt: now,
      pinned: false,
      ...(selection ? { selection } : {}),
      ...(project
        ? {
            agent: {
              projectId: project.id,
              workspaceName: project.workspaceName,
              executionMode: opts.executionMode ?? project.executionMode ?? 'auto_edit',
            },
          }
        : {}),
      ...(opts.mcpServerIds ? { mcpServerIds: opts.mcpServerIds } : {}),
      ...(acpProfile
        ? {
            agentId: toAcpAgentId(acpProfile.id),
            ...(opts.sessionOptions && Object.keys(opts.sessionOptions).length
              ? { sessionOptions: { ...opts.sessionOptions } }
              : {}),
          }
        : {}),
    }
    const mcpEnabled = Boolean(this.dataset.mcpServers.enabled)
    const supportsAcpMcpHttp = Boolean(mcpEnabled && acpProfile?.supportsMcpHttp)
    const session: SessionView = acpProfile
      ? {
          agent: {
            id: toAcpAgentId(acpProfile.id),
            kind: 'acp',
            label: acpProfile.name,
            preset: acpProfile.preset,
          },
          ready: acpProfile.enabled,
          ...(acpProfile.enabled
            ? {}
            : { unavailableReason: 'acp_profile_unavailable', recoveryTarget: 'acp' }),
          capabilities: {
            approvalModel: 'approval_gate',
            supportsImages: Boolean(acpProfile.supportsImages),
            supportsMcp: Boolean(
              mcpEnabled && (this.dataset.mcpServers.stdioEnabled || acpProfile.supportsMcpHttp),
            ),
            supportsMcpHttp: supportsAcpMcpHttp,
            supportsRegenerate: false,
          },
          ...(resolvedOptions?.length ? { options: resolvedOptions } : {}),
        }
      : {
          agent: {
            id: BUILTIN_PI_AGENT_ID,
            kind: 'pi',
            label: '内置 Pi',
          },
          ready: this.dataset.meta.configured,
          ...(this.dataset.meta.configured
            ? {}
            : {
                ...(this.dataset.meta.reason
                  ? { unavailableReason: this.dataset.meta.reason }
                  : {}),
                recoveryTarget: 'models',
              }),
          capabilities: {
            approvalModel: 'workspace_tiers',
            supportsImages: Boolean(this.dataset.meta.supportsImages),
            supportsMcp: mcpEnabled,
            supportsMcpHttp: mcpEnabled,
            supportsRegenerate: !project,
          },
        }
    const snapshot: ConversationSnapshot = {
      conversation,
      messages: [],
      run: null,
      sequence: 0,
      session,
      ...(!acpProfile ? { model: this.dataset.meta } : {}),
    }
    this.dataset.conversations.unshift(conversation)
    this.dataset.snapshots.set(conversation.id, snapshot)
    return snapshot
  }

  private emit(snapshot: ConversationSnapshot, runId: string, body: RunEventBody): void {
    snapshot.sequence += 1
    const event = {
      apiVersion: 1,
      conversationId: snapshot.conversation.id,
      runId,
      sequence: snapshot.sequence,
      ...body,
    } as RunEvent
    for (const listener of this.streams.get(runId) ?? []) listener.push(event)
  }

  private finishRun(
    snapshot: ConversationSnapshot,
    status: 'completed' | 'cancelled' | 'failed',
    message?: Message,
    errorMessage?: string,
  ): Run | null {
    if (!snapshot.run) return null
    const run: Run = {
      ...snapshot.run,
      status,
      updatedAt: new Date().toISOString(),
      ...(status === 'failed' && errorMessage ? { error: errorMessage } : {}),
    }
    snapshot.run = run
    if (message) {
      message.status = status === 'completed' ? 'complete' : 'interrupted'
      if (status === 'cancelled') message.finishReason = message.finishReason ?? 'cancelled'
      else if (status === 'failed') message.finishReason = 'failed'
      if (message.process?.length) {
        message.process = message.process.map((entry) => {
          if (entry.kind !== 'thinking' || !entry.active) return entry
          const { active: _active, ...rest } = entry
          const started = rest.startedAt ? Date.parse(rest.startedAt) : NaN
          const durationMs =
            rest.durationMs ?? (Number.isFinite(started) ? Math.max(0, Date.now() - started) : 320)
          return { ...rest, durationMs }
        })
      }
      this.emit(snapshot, run.id, { type: 'message.completed', message: structuredClone(message) })
    }
    this.emit(snapshot, run.id, { type: 'run.updated', run })
    this.emitActivity(snapshot.conversation.id, this.projectActivity(snapshot))
    const timer = this.timers.get(run.id)
    if (timer) clearInterval(timer)
    this.timers.delete(run.id)
    this.pending.delete(run.id)
    const set = this.streams.get(run.id)
    this.streams.delete(run.id)
    for (const listener of set ?? []) listener.close()
    return run
  }

  private startReply(
    snapshot: ConversationSnapshot,
    prompt: string,
    requestId?: string,
    reuseLastUser = false,
  ): Run {
    const now = new Date().toISOString()
    const runId = this.id('demo-run')
    const assistant: Message = {
      id: this.id('demo-msg-a'),
      role: 'assistant',
      content: '',
      createdAt: now,
      status: 'streaming',
    }
    const run: Run = {
      id: runId,
      conversationId: snapshot.conversation.id,
      status: 'running',
      createdAt: now,
      updatedAt: now,
      ...(snapshot.conversation.agentId ? { agentId: snapshot.conversation.agentId } : {}),
      ...(snapshot.model?.target ? { target: snapshot.model.target } : {}),
      ...(requestId ? { requestId } : {}),
    }
    snapshot.messages = reuseLastUser
      ? [...snapshot.messages, assistant]
      : [
          ...snapshot.messages,
          {
            id: this.id('demo-msg-u'),
            role: 'user',
            content: prompt,
            createdAt: now,
            status: 'complete',
          },
          assistant,
        ]
    snapshot.run = run
    snapshot.sequence += 1
    snapshot.conversation = { ...snapshot.conversation, updatedAt: now }
    this.dataset.conversations = this.dataset.conversations.map((c) =>
      c.id === snapshot.conversation.id ? snapshot.conversation : c,
    )
    this.pending.set(runId, {
      conversationId: snapshot.conversation.id,
      messageId: assistant.id,
      prompt,
    })
    this.emitActivity(snapshot.conversation.id, this.projectActivity(snapshot))
    return run
  }

  triggerSimulatedStream(targetConversationId?: string | null): string {
    const firstId = this.listConversations()[0]?.id
    const snapshot =
      (targetConversationId ? this.dataset.snapshots.get(targetConversationId) : undefined) ??
      (firstId ? this.dataset.snapshots.get(firstId) : undefined) ??
      this.createConv({ title: '演示流式输出调试' })
    if (isActive(snapshot.run)) this.cancelRun(snapshot)
    this.startReply(snapshot, '演示触发：模拟一段包含思考过程与 Markdown 的流式回复。')
    return snapshot.conversation.id
  }

  triggerBackgroundStatusPulse(selectedConversationId?: string | null): number {
    const preferredIds = [DEMO_RUNNING_CHAT_CONVERSATION_ID, DEMO_RUNNING_CONVERSATION_ID]
    const candidates = [
      ...preferredIds
        .map((id) => this.dataset.snapshots.get(id))
        .filter((item): item is ConversationSnapshot => Boolean(item)),
      ...[...this.dataset.snapshots.values()].filter(
        (item) => !preferredIds.includes(item.conversation.id),
      ),
    ].filter((item) => item.conversation.id !== selectedConversationId)

    let changed = 0
    const runningCandidate = candidates.find((item) => {
      if (!isActive(item.run)) return false
      const steps = item.messages.at(-1)?.toolSteps ?? []
      return !steps.some((step) => step.status === 'waiting_approval')
    })
    if (runningCandidate) {
      const last = runningCandidate.messages.at(-1)
      if (last?.role === 'assistant') {
        last.content =
          last.content || '后台演示任务已完成，点击该会话即可清除侧栏的未读完成绿点并查看完整结果。'
        if (last.toolSteps) {
          last.toolSteps = last.toolSteps.map((step) =>
            step.status === 'running' || step.status === 'applying'
              ? {
                  ...step,
                  status: 'completed',
                  summary: step.tool === 'run_command' ? '命令已退出 (0)' : '已完成写入（演示）',
                  durationMs: 320,
                }
              : step,
          )
        }
      }
      this.finishRun(runningCandidate, 'completed', last?.role === 'assistant' ? last : undefined)
      changed += 1
    }

    const secondary = candidates.find((item) => item !== runningCandidate && !isActive(item.run))
    if (secondary) {
      const now = new Date().toISOString()
      if (secondary.run?.status === 'failed') {
        this.startReply(secondary, '后台演示：重新发起状态同步检查。')
      } else {
        const failedRun: Run = {
          id: this.id('demo-bg-fail'),
          conversationId: secondary.conversation.id,
          status: 'failed',
          createdAt: now,
          updatedAt: now,
          error: '后台演示任务模拟失败（点击查看后红点自动清除）。',
          errorCode: 'tool_execution_failed',
        }
        secondary.run = failedRun
        secondary.sequence += 1
        this.emitActivity(secondary.conversation.id, this.projectActivity(secondary))
      }
      changed += 1
    } else if (!changed) {
      const created = this.createConv({ title: '后台演示任务 · 状态流推送' })
      this.startReply(created, '后台演示：模拟一条新启动的运行中任务。')
      changed += 1
    }
    return changed
  }

  private cancelRun(snapshot: ConversationSnapshot): Run | null {
    const last = snapshot.messages.at(-1)
    const activeMsg = last?.role === 'assistant' && last.status === 'streaming' ? last : undefined
    if (activeMsg?.toolSteps) {
      activeMsg.toolSteps = activeMsg.toolSteps.map((step) => {
        if (
          step.status !== 'waiting_approval' &&
          step.status !== 'running' &&
          step.status !== 'applying'
        ) {
          return step
        }
        const { approval: _approval, ...rest } = step
        return { ...rest, status: 'interrupted' }
      })
    }
    return this.finishRun(snapshot, 'cancelled', activeMsg)
  }

  private steerRun(
    snapshot: ConversationSnapshot,
    runId: string,
    body: CreateRunSteerRequest,
  ): Response {
    const text = body.text.trim()
    if (!text) return fail(400, 'invalid_request', '插话内容不能为空。')
    if (snapshot.run?.id !== runId || !isActive(snapshot.run)) {
      return fail(409, 'run_not_active', '当前任务已结束，无法同轮插话。')
    }
    const message = snapshot.messages.at(-1)
    if (!message || message.role !== 'assistant') {
      return fail(409, 'run_not_active', '当前任务无可插话的助手消息。')
    }
    if (message.content.trim().length > 0) {
      return fail(409, 'prose_already_streaming', '正文已开始输出，请改用新追问转向。')
    }

    const timer = this.timers.get(runId)
    if (timer) {
      clearInterval(timer)
      this.timers.delete(runId)
    }

    const now = new Date().toISOString()
    let delivery: ProcessSteerEntry['delivery'] = 'immediate'
    let toolsChanged = false
    if (message.toolSteps?.length) {
      message.toolSteps = message.toolSteps.map((step) => {
        if (step.status === 'waiting_approval') {
          delivery = 'approval_override'
          toolsChanged = true
          const { approval: _approval, ...rest } = step
          return { ...rest, status: 'superseded', summary: '已被插话取代' }
        }
        if (step.status === 'applying' || step.status === 'running') {
          toolsChanged = true
          const started = step.startedAt ? Date.parse(step.startedAt) : NaN
          const elapsed = Number.isFinite(started) ? Math.max(0, Date.now() - started) : 1200
          return {
            ...step,
            status: 'interrupted',
            durationMs: step.durationMs ?? elapsed,
            summary: '已按插话中止',
          }
        }
        return step
      })
    }
    if (toolsChanged && message.toolSteps) {
      this.emit(snapshot, runId, {
        type: 'message.tools_updated',
        messageId: message.id,
        toolSteps: structuredClone(message.toolSteps),
      })
    }

    const entry: ProcessSteerEntry = {
      kind: 'steer',
      id: this.id('demo-steer'),
      text,
      createdAt: now,
      delivery,
    }
    const process = [...(message.process ?? []), entry]
    message.process = process
    this.emit(snapshot, runId, {
      type: 'message.process_steer',
      messageId: message.id,
      entry,
    })

    const nextNote: ProcessNoteEntry = {
      kind: 'note',
      id: this.id('demo-note'),
      text: `已收到插话，按新要求调整：${text.slice(0, 36)}`,
    }
    message.process = [...message.process, nextNote]
    this.emit(snapshot, runId, {
      type: 'message.process_note',
      messageId: message.id,
      entry: nextNote,
    })

    const nextThinkId = this.id('demo-think')
    const nextThinkDelta = `已中止上一轮在途操作，正按新要求「${text.slice(0, 48)}」重新规划执行步骤……`
    message.thinking = message.thinking
      ? `${message.thinking}\n\n${nextThinkDelta}`
      : nextThinkDelta
    message.process = [
      ...message.process,
      { kind: 'thinking', id: nextThinkId, text: nextThinkDelta, startedAt: now, active: true },
    ]
    this.emit(snapshot, runId, {
      type: 'message.thinking_delta',
      messageId: message.id,
      delta: nextThinkDelta,
      entryId: nextThinkId,
      startedAt: now,
    })
    this.emitActivity(snapshot.conversation.id, this.projectActivity(snapshot))
    return json({ delivery, entry })
  }

  private startLiveCommandTimer(runId: string): void {
    if (this.timers.has(runId)) return
    const snapshot = [...this.dataset.snapshots.values()].find((s) => s.run?.id === runId)
    const message = snapshot?.messages.at(-1)
    if (!snapshot || !message || message.role !== 'assistant' || !message.toolSteps) return
    const stepIndex = message.toolSteps.findIndex(
      (step) => step.tool === 'run_command' && step.status === 'applying',
    )
    if (stepIndex < 0) return

    let cursor = 0
    this.timers.set(
      runId,
      setInterval(() => {
        const current = this.dataset.snapshots.get(snapshot.conversation.id)
        const activeMsg = current?.messages.find((m) => m.id === message.id)
        const step = activeMsg?.toolSteps?.[stepIndex]
        const hasListeners = (this.streams.get(runId)?.size ?? 0) > 0
        if (
          !current ||
          !activeMsg ||
          !step ||
          !hasListeners ||
          current.run?.id !== runId ||
          current.run.status !== 'running' ||
          step.status !== 'applying'
        ) {
          clearInterval(this.timers.get(runId))
          this.timers.delete(runId)
          return
        }
        const nextLine = DEMO_LIVE_CMD_LOG_LINES[cursor % DEMO_LIVE_CMD_LOG_LINES.length]!
        cursor += 1
        const existingLines = (step.output ?? '').split('\n').filter(Boolean)
        const nextOutput = [...existingLines, nextLine].slice(-40).join('\n')
        step.output = nextOutput
        this.emit(current, runId, {
          type: 'message.tool_output_delta',
          messageId: activeMsg.id,
          stepIndex,
          outputTail: nextOutput,
        })
      }, 1400),
    )
  }

  private startStreamTimer(runId: string): void {
    const job = this.pending.get(runId)
    if (!job || this.timers.has(runId)) return
    const thinkChunks = [
      '正在通过前端内存演示路由器生成 SSE 事件流，',
      '不会访问真实模型接口或写入本地 SQLite。',
    ]
    const reply = `已收到演示消息：「${job.prompt.slice(0, 60)}」\n\n这是一段由 \`features/dev\` 内存路由器推送的 **实时 SSE 流式回复**，可用于验证思考折叠、滚动锚定与停止生成。`
    const contentChunks = reply.match(/.{1,12}/gs) ?? [reply]
    const entryId = `think-${runId}`
    const startedAt = new Date().toISOString()
    let ti = 0
    let ci = 0

    this.timers.set(
      runId,
      setInterval(() => {
        const snapshot = this.dataset.snapshots.get(job.conversationId)
        const message = snapshot?.messages.find((m) => m.id === job.messageId)
        if (
          !snapshot ||
          !message ||
          snapshot.run?.id !== runId ||
          snapshot.run.status !== 'running'
        ) {
          this.pending.delete(runId)
          clearInterval(this.timers.get(runId))
          this.timers.delete(runId)
          return
        }
        if (ti < thinkChunks.length) {
          const delta = thinkChunks[ti++]!
          message.thinking = (message.thinking ?? '') + delta
          this.emit(snapshot, runId, {
            type: 'message.thinking_delta',
            messageId: job.messageId,
            delta,
            entryId,
            startedAt,
          })
        } else if (ci < contentChunks.length) {
          const delta = contentChunks[ci++]!
          message.content += delta
          this.emit(snapshot, runId, { type: 'message.delta', messageId: job.messageId, delta })
        } else {
          this.finishRun(snapshot, 'completed', message)
        }
      }, 35),
    )
  }

  private resolveApproval(
    snapshot: ConversationSnapshot,
    runId: string,
    body: ApprovalRequest,
  ): Response {
    const message = snapshot.messages.at(-1)
    const idx = message?.toolSteps?.findIndex(
      (s) => s.status === 'waiting_approval' && s.approval?.id === body.approvalId,
    )
    if (
      snapshot.run?.id !== runId ||
      snapshot.run.status !== 'running' ||
      !message?.toolSteps ||
      idx === undefined ||
      idx < 0
    ) {
      return fail(409, 'approval_unavailable', '当前审批已结束或失效。')
    }
    const outcome = resolveApprovalOutcome(message.toolSteps[idx]!, body.decision === 'approve')
    message.toolSteps = message.toolSteps.map((s, i) => (i === idx ? outcome.step : s))
    this.emit(snapshot, runId, {
      type: 'message.tools_updated',
      messageId: message.id,
      toolSteps: structuredClone(message.toolSteps),
    })
    message.content = outcome.content
    this.emit(snapshot, runId, {
      type: 'message.delta',
      messageId: message.id,
      delta: message.content,
    })
    this.finishRun(snapshot, 'completed', message)
    return new Response(null, { status: 204 })
  }

  private openActivitySse(signal?: AbortSignal | null): Response {
    let detach = () => {}
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        let closed = false
        const close = () => {
          if (closed) return
          closed = true
          detach()
          try {
            controller.close()
          } catch {
            /* already closed */
          }
        }
        const push = (event: ConversationActivityEvent) => {
          if (closed) return
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
          } catch {
            close()
          }
        }
        const items: { conversationId: string; activity: ConversationActivity }[] = []
        for (const snapshot of this.dataset.snapshots.values()) {
          if (!isActive(snapshot.run)) continue
          const activity = this.projectActivity(snapshot)
          if (activity) items.push({ conversationId: snapshot.conversation.id, activity })
        }
        push({ apiVersion: 1, type: 'activity.snapshot', items })
        if (signal?.aborted) return close()

        const listener: ActivityStreamListener = { push, close }
        this.activityStreams.add(listener)
        detach = () => {
          this.activityStreams.delete(listener)
        }
        signal?.addEventListener('abort', close, { once: true })
      },
      cancel: () => detach(),
    })

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
  }

  private openSse(runId: string, signal?: AbortSignal | null): Response {
    const snapshot = [...this.dataset.snapshots.values()].find((s) => s.run?.id === runId)
    if (!snapshot) return fail(404, 'run_not_found', '未找到对应的演示任务。')

    let detach = () => {}
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        let closed = false
        const close = () => {
          if (closed) return
          closed = true
          detach()
          try {
            controller.close()
          } catch {
            /* already closed */
          }
        }
        const push = (event: RunEvent) => {
          if (closed) return
          try {
            controller.enqueue(
              encoder.encode(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`),
            )
          } catch {
            close()
          }
        }
        push({
          apiVersion: 1,
          conversationId: snapshot.conversation.id,
          runId,
          sequence: snapshot.sequence,
          type: 'snapshot',
          snapshot: structuredClone(snapshot),
        })
        if (!isActive(snapshot.run) || snapshot.run?.id !== runId || signal?.aborted) return close()

        const listener: StreamListener = { push, close }
        const set = this.streams.get(runId) ?? new Set<StreamListener>()
        set.add(listener)
        this.streams.set(runId, set)
        detach = () => {
          set.delete(listener)
          if (set.size === 0) {
            this.streams.delete(runId)
            if (!this.pending.has(runId)) {
              const timer = this.timers.get(runId)
              if (timer) {
                clearInterval(timer)
                this.timers.delete(runId)
              }
            }
          }
        }
        signal?.addEventListener('abort', close, { once: true })
        if (this.pending.has(runId)) this.startStreamTimer(runId)
        else this.startLiveCommandTimer(runId)
      },
      cancel: () => detach(),
    })

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
  }

  private handleRunAction(
    snapshot: ConversationSnapshot,
    runId: string,
    action: string,
    init?: RequestInit,
  ): Response {
    if (action === 'cancel') {
      return snapshot.run
        ? json(this.cancelRun(snapshot) ?? snapshot.run)
        : fail(404, 'run_not_found', '演示任务不存在。')
    }
    if (action === 'regenerate') {
      if (isActive(snapshot.run)) return fail(409, 'run_active', '生成期间无法重新生成。')
      const body = parseBody<RegenerateRunRequest>(init)
      const lastUser = [...snapshot.messages].reverse().find((m) => m.role === 'user')
      if (!body || !lastUser) return fail(400, 'invalid_request', '无法重新生成。')
      if (snapshot.messages.at(-1)?.role === 'assistant') {
        snapshot.messages = snapshot.messages.slice(0, -1)
      }
      return json(this.startReply(snapshot, lastUser.content, body.requestId, true), 202)
    }
    if (action === 'steers') {
      const body = parseBody<CreateRunSteerRequest>(init)
      return body
        ? this.steerRun(snapshot, runId, body)
        : fail(400, 'invalid_request', '插话参数无效。')
    }
    const body = parseBody<ApprovalRequest>(init)
    return body
      ? this.resolveApproval(snapshot, runId, body)
      : fail(400, 'invalid_request', '审批参数无效。')
  }

  handle(rawPath: string, init?: RequestInit): Response {
    const method = (init?.method ?? 'GET').toUpperCase()
    const { pathname, searchParams } = new URL(rawPath, 'http://demo.local')

    if (method === 'GET') {
      if (pathname === '/meta') return json(this.dataset.meta)
      if (pathname === '/model') {
        const inst = this.dataset.providers.instances.find(
          (item) => item.id === searchParams.get('instanceId'),
        )
        const broken =
          inst && (inst.kind === 'endpoint' ? !inst.hasCredential : inst.status !== 'connected')
        if (broken) {
          const modelId = searchParams.get('modelId') ?? this.dataset.meta.model.id
          const ref = { instanceId: inst.id, modelId }
          return json({
            selection: ref,
            target: ref,
            model: { provider: 'demo', id: modelId },
            configured: false,
            reason: 'auth_required',
            ...(inst.kind === 'chatgpt' ? { authMode: 'chatgpt' } : {}),
          })
        }
        return json(this.dataset.meta)
      }
      if (pathname === '/projects') return json(this.dataset.projects)
      if (pathname === '/conversations/events') return this.openActivitySse(init?.signal)
      if (pathname === '/conversations') return json(this.listConversations())
      if (pathname === '/model-adapters') return json(this.dataset.adapters)
      if (pathname === '/model-providers') return json(this.dataset.providers)
      if (pathname === '/mcp-servers') return json(this.dataset.mcpServers)
      if (pathname === '/acp-agents') return json(this.dataset.acpAgents)
      const models = /^\/model-providers\/([^/]+)\/models$/.exec(pathname)
      if (models?.[1])
        return json(this.dataset.providerModels.get(decodeURIComponent(models[1])) ?? [])
      const workspace =
        /^\/projects\/([^/]+)\/workspace\/(tree|file|search|git\/status|git\/diff)$/.exec(pathname)
      if (workspace?.[1] && workspace[2]) {
        return handleDemoWorkspaceRoute(
          decodeURIComponent(workspace[1]),
          workspace[2],
          searchParams,
          this.dataset.projects,
        )
      }
      const events = /^\/runs\/([^/]+)\/events$/.exec(pathname)
      if (events?.[1]) return this.openSse(decodeURIComponent(events[1]), init?.signal)
    }

    if (method === 'POST' && pathname === '/conversations') {
      return json(
        this.createConv(parseBody<CreateConversationRequest>(init) ?? {}).conversation,
        201,
      )
    }
    if (method === 'POST' && pathname === '/runs') {
      const body = parseBody<StartConversationRunRequest>(init)
      if (!body) return fail(400, 'invalid_request', '请求体无效。')
      const cleaned = body.message.trim().replace(/\s+/g, ' ')
      const title = !cleaned
        ? '演示对话'
        : cleaned.length > 28
          ? `${cleaned.slice(0, 28)}…`
          : cleaned
      return json(
        this.startReply(this.createConv({ ...body, title }), body.message, body.requestId),
        202,
      )
    }

    const runAction = /^\/runs\/([^/]+)\/(cancel|approval|regenerate|steers)$/.exec(pathname)
    if (method === 'POST' && runAction?.[1] && runAction[2]) {
      const runId = decodeURIComponent(runAction[1])
      const snapshot = [...this.dataset.snapshots.values()].find((s) => s.run?.id === runId)
      return snapshot
        ? this.handleRunAction(snapshot, runId, runAction[2], init)
        : fail(404, 'run_not_found', '演示任务不存在。')
    }

    const match = /^\/conversations\/([^/]+)(?:\/(.+))?$/.exec(pathname)
    if (match?.[1]) {
      const id = decodeURIComponent(match[1])
      const sub = match[2]
      const snapshot = this.dataset.snapshots.get(id)
      if (!snapshot) return fail(404, 'conversation_not_found', '演示会话不存在。')

      if (!sub && method === 'GET') return json(snapshot)
      if (!sub && method === 'PATCH') {
        const body = parseBody<UpdateConversationRequest>(init)
        if (!body) return fail(400, 'invalid_request', '更新参数无效。')
        const title = body.title?.trim()
        const updated: Conversation = {
          ...snapshot.conversation,
          ...(title ? { title, updatedAt: new Date().toISOString() } : {}),
          ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
          ...(body.executionMode && snapshot.conversation.agent
            ? { agent: { ...snapshot.conversation.agent, executionMode: body.executionMode } }
            : {}),
          ...(body.mcpServerIds ? { mcpServerIds: body.mcpServerIds } : {}),
        }
        snapshot.conversation = updated
        this.dataset.conversations =
          body.pinned === true
            ? [updated, ...this.dataset.conversations.filter((c) => c.id !== id)]
            : this.dataset.conversations.map((c) => (c.id === id ? updated : c))
        return json(updated)
      }
      if (!sub && method === 'DELETE') {
        if (isActive(snapshot.run)) return fail(409, 'run_active', '生成期间无法删除会话。')
        this.dataset.snapshots.delete(id)
        this.dataset.conversations = this.dataset.conversations.filter((c) => c.id !== id)
        this.emitActivity(id, null)
        return new Response(null, { status: 204 })
      }
      if (sub === 'pin-order' && method === 'PUT') {
        const body = parseBody<MovePinnedConversationRequest>(init)
        const pinned = this.dataset.conversations.filter((c) => c.pinned)
        const source = pinned.find((c) => c.id === id)
        if (!body || !source || !pinned.some((c) => c.id === body.targetId))
          return fail(409, 'pin_order_conflict', '置顶会话顺序已变化。')
        const next = pinned.filter((c) => c.id !== id)
        const targetIdx = next.findIndex((c) => c.id === body.targetId)
        next.splice(body.position === 'before' ? targetIdx : targetIdx + 1, 0, source)
        this.dataset.conversations = [
          ...next,
          ...this.dataset.conversations.filter((c) => !c.pinned),
        ]
        return json(this.listConversations())
      }
      if (sub === 'options' && method === 'PUT') {
        if (!isAcpAgentId(snapshot.conversation.agentId)) {
          return fail(409, 'engine_disabled', '当前代理会话不支持调整会话配置。')
        }
        if (isActive(snapshot.run)) {
          return fail(409, 'conversation_busy', '任务运行期间不可更改 ACP 会话配置。')
        }
        const body = parseBody<SetConversationOptionRequest>(init)
        if (!body?.optionId || !body.value) {
          return fail(400, 'invalid_request', '会话配置参数无效。')
        }
        const nextOptions = {
          ...(snapshot.conversation.sessionOptions ?? {}),
          [body.optionId]: body.value,
        }
        const updatedConversation: Conversation = {
          ...snapshot.conversation,
          sessionOptions: nextOptions,
        }
        snapshot.conversation = updatedConversation
        if (snapshot.session?.options) {
          snapshot.session = {
            ...snapshot.session,
            options: snapshot.session.options.map((option) =>
              option.id === body.optionId &&
              option.options.some((choice) => choice.value === body.value)
                ? { ...option, currentValue: body.value }
                : option,
            ),
          }
        }
        this.dataset.conversations = this.dataset.conversations.map((c) =>
          c.id === id ? updatedConversation : c,
        )
        return json(snapshot)
      }
      if (sub === 'runs' && method === 'POST') {
        const body = parseBody<StartRunRequest>(init)
        if (!body) return fail(400, 'invalid_request', '消息参数无效。')
        if (isActive(snapshot.run)) {
          if (!body.supersedeRunId || body.supersedeRunId !== snapshot.run?.id) {
            return fail(409, 'conversation_busy', '当前会话有正在执行的任务。')
          }
          const last = snapshot.messages.at(-1)
          const activeMsg =
            last?.role === 'assistant' && last.status === 'streaming' ? last : undefined
          if (activeMsg) {
            activeMsg.finishReason = 'steered'
            if (activeMsg.toolSteps) {
              activeMsg.toolSteps = activeMsg.toolSteps.map((step) => {
                if (step.status === 'waiting_approval') {
                  const { approval: _approval, ...rest } = step
                  return { ...rest, status: 'superseded', summary: '已被新追问取代' }
                }
                if (step.status === 'running' || step.status === 'applying') {
                  return { ...step, status: 'interrupted' }
                }
                return step
              })
            }
          }
          this.finishRun(snapshot, 'cancelled', activeMsg)
        }
        return json(this.startReply(snapshot, body.message, body.requestId), 202)
      }
      const action = /^runs\/([^/]+)\/(cancel|approval|regenerate)$/.exec(sub ?? '')
      if (method === 'POST' && action?.[1] && action[2]) {
        return this.handleRunAction(snapshot, decodeURIComponent(action[1]), action[2], init)
      }
    }

    return method !== 'GET' && method !== 'HEAD'
      ? fail(400, 'demo_read_only', READ_ONLY_MSG)
      : fail(404, 'demo_not_found', `演示模式暂未提供接口 ${method} ${pathname}。`)
  }
}

let sharedRouter: DemoRouter | null = null

export function getDemoRouter(): DemoRouter {
  const { scenario } = getDevToolsState()
  if (!sharedRouter) sharedRouter = new DemoRouter(scenario)
  else sharedRouter.ensureScenario(scenario)
  return sharedRouter
}

export function resetDemoRouter(scenario?: DemoScenarioId): void {
  const target = scenario ?? getDevToolsState().scenario
  if (!sharedRouter) sharedRouter = new DemoRouter(target)
  else sharedRouter.reset(target)
}

export function closeDemoRouterStreams(): void {
  sharedRouter?.closeAllStreams()
}
