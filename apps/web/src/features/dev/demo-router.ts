import type {
  ApprovalRequest,
  Conversation,
  ConversationSnapshot,
  CreateConversationRequest,
  ExecutionMode,
  Message,
  ModelRef,
  MovePinnedConversationRequest,
  RegenerateRunRequest,
  Run,
  RunEvent,
  StartConversationRunRequest,
  StartRunRequest,
  UpdateConversationRequest,
} from '@/api'
import { createDemoDataset, generateBatchConversations, type DemoDataset } from './demo-fixtures'
import { getDevToolsState, type DemoScenarioId } from './state'

type StreamListener = { push: (event: RunEvent) => void; close: () => void }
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
  | { type: 'message.completed'; message: Message }
  | { type: 'run.updated'; run: Run }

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
  }

  private id(prefix: string): string {
    return `${prefix}-${Date.now().toString(36)}-${++this.seq}`
  }

  private listConversations(): Conversation[] {
    const pinned = this.dataset.conversations.filter((c) => c.pinned)
    const rest = this.dataset.conversations
      .filter((c) => !c.pinned)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return [...pinned, ...rest]
  }

  private createConv(opts: {
    title?: string
    projectId?: string | undefined
    selection?: ModelRef | undefined
    executionMode?: ExecutionMode | undefined
    mcpServerIds?: string[] | undefined
  }): ConversationSnapshot {
    const project = opts.projectId
      ? this.dataset.projects.find((p) => p.id === opts.projectId)
      : undefined
    const now = new Date().toISOString()
    const selection = opts.selection ?? this.dataset.meta.selection ?? undefined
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
    }
    const snapshot: ConversationSnapshot = {
      conversation,
      messages: [],
      run: null,
      sequence: 0,
      model: this.dataset.meta,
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
    status: 'completed' | 'cancelled',
    message?: Message,
  ): Run | null {
    if (!snapshot.run) return null
    const run: Run = { ...snapshot.run, status, updatedAt: new Date().toISOString() }
    snapshot.run = run
    if (message) {
      message.status = status === 'completed' ? 'complete' : 'interrupted'
      if (status === 'cancelled') message.finishReason = 'cancelled'
      this.emit(snapshot, run.id, { type: 'message.completed', message: structuredClone(message) })
    }
    this.emit(snapshot, run.id, { type: 'run.updated', run })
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

  private cancelRun(snapshot: ConversationSnapshot): Run | null {
    const last = snapshot.messages.at(-1)
    const activeMsg = last?.role === 'assistant' && last.status === 'streaming' ? last : undefined
    if (activeMsg?.toolSteps) {
      activeMsg.toolSteps = activeMsg.toolSteps.map((step) => {
        if (step.status !== 'waiting_approval' && step.status !== 'running') return step
        const { approval: _approval, ...rest } = step
        return { ...rest, status: 'interrupted' }
      })
    }
    return this.finishRun(snapshot, 'cancelled', activeMsg)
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
          if (set.size === 0) this.streams.delete(runId)
        }
        signal?.addEventListener('abort', close, { once: true })
        this.startStreamTimer(runId)
      },
      cancel: () => detach(),
    })

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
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
      if (pathname === '/conversations') return json(this.listConversations())
      if (pathname === '/model-adapters') return json(this.dataset.adapters)
      if (pathname === '/model-providers') return json(this.dataset.providers)
      if (pathname === '/mcp-servers') return json(this.dataset.mcpServers)
      const models = /^\/model-providers\/([^/]+)\/models$/.exec(pathname)
      if (models?.[1])
        return json(this.dataset.providerModels.get(decodeURIComponent(models[1])) ?? [])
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
      if (sub === 'runs' && method === 'POST') {
        const body = parseBody<StartRunRequest>(init)
        return body
          ? json(this.startReply(snapshot, body.message, body.requestId), 202)
          : fail(400, 'invalid_request', '消息参数无效。')
      }
      const action = /^runs\/([^/]+)\/(cancel|approval|regenerate)$/.exec(sub ?? '')
      if (method === 'POST' && action?.[1]) {
        if (action[2] === 'cancel')
          return snapshot.run
            ? json(this.cancelRun(snapshot) ?? snapshot.run)
            : fail(404, 'run_not_found', '演示任务不存在。')
        if (action[2] === 'regenerate') {
          if (isActive(snapshot.run)) return fail(409, 'run_active', '生成期间无法重新生成。')
          const body = parseBody<RegenerateRunRequest>(init)
          const lastUser = [...snapshot.messages].reverse().find((m) => m.role === 'user')
          if (!body || !lastUser) return fail(400, 'invalid_request', '无法重新生成。')
          if (snapshot.messages.at(-1)?.role === 'assistant') {
            snapshot.messages = snapshot.messages.slice(0, -1)
          }
          return json(this.startReply(snapshot, lastUser.content, body.requestId, true), 202)
        }
        const body = parseBody<ApprovalRequest>(init)
        return body
          ? this.resolveApproval(snapshot, decodeURIComponent(action[1]), body)
          : fail(400, 'invalid_request', '审批参数无效。')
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
