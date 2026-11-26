import { randomUUID } from 'node:crypto'
import { modelRef, type ModelRef, type ModelService } from '../models/index.ts'
import {
  API_VERSION,
  type ModelStatus,
  type Run,
  type Conversation,
  type CreateConversationRequest,
  type ApprovalRequest,
  type MovePinnedConversationRequest,
  type RegenerateRunRequest,
  type RunEvent,
  type ServiceMeta,
  type UpdateConversationRequest,
} from '../contracts/index.ts'
import {
  authorizeWorkspace,
  ModelError,
  type AgentEngine,
  type ModelTarget,
  type ToolApproval,
  type ToolStep,
} from '@learn-electron/agent-runtime'
import { waitWithin } from '../shared/index.ts'
import { ChatError } from './errors.ts'
import type { RunSubmission, StartConversationRunInput, StartRunInput, Store } from './store.ts'

type StartedRun = Extract<ReturnType<Store['start']>, { created: true }>

interface ActiveRun {
  controller: AbortController
  promise: Promise<void>
  instanceId?: string
  approval?: { id: string; decide(decision: ApprovalRequest['decision']): boolean }
}

interface RunObserver {
  event(event: RunEvent): void
  close(error?: Error): void
}

interface PendingFinalization {
  runId: string
  text: string | undefined
  status: Exclude<Run['status'], 'running' | 'cancelling'>
  error: string | undefined
  errorCode: string | undefined
  toolSteps: ToolStep[] | undefined
}

const MAX_RESPONSE_CHARACTERS = 1_000_000
const MAX_AGENT_TOOLS = 20
const MAX_AGENT_MS = 5 * 60_000

function isActiveRun(run: Run | null | undefined): boolean {
  return run?.status === 'running' || run?.status === 'cancelling'
}

function eventBase(run: Run, sequence: number) {
  return { apiVersion: API_VERSION, conversationId: run.conversationId, runId: run.id, sequence }
}

function storeTarget(target?: ModelTarget) {
  return target && { ...modelRef(target), supportsImages: Boolean(target.model.supportsImages) }
}

export class ChatService {
  private readonly active = new Map<string, ActiveRun>()
  private readonly deleting = new Map<string, Promise<void>>()
  private readonly subscribers = new Map<string, Set<RunObserver>>()
  private readonly pendingFinalizations = new Map<string, PendingFinalization>()
  private closing = false
  private closed = false
  private closePromise: Promise<void> | undefined

  constructor(
    private readonly store: Store,
    private readonly engine: AgentEngine,
    private readonly models?: ModelService,
    private readonly workspaceProfile?: string,
  ) {}

  private assertOpen(): void {
    if (this.closing) throw new ChatError('shutting_down', '服务正在停止')
  }

  private get canApproveTools(): boolean {
    return Boolean(this.workspaceProfile && process.platform === 'win32')
  }

  private retryFinalization(conversationId: string): void {
    const result = this.pendingFinalizations.get(conversationId)
    if (!result) return
    try {
      this.commitFinalization(conversationId, result)
    } catch {
      throw new ChatError('storage_unavailable', '任务结果暂未保存，请稍后重试')
    }
  }

  async meta(): Promise<ServiceMeta> {
    this.assertOpen()
    const info = await this.engine.meta()
    const status = this.models
      ? this.models.statusFor(this.models.defaultSelection())
      : { model: info.model, configured: info.configured, selection: null, target: null }
    return {
      ...status,
      engine: info.engine,
      capabilities: {
        tools: Boolean(this.workspaceProfile && info.capabilities.tools),
        ...(this.canApproveTools && info.capabilities.tools
          ? { editFiles: true, runCommands: true }
          : {}),
      },
      apiVersion: API_VERSION,
    }
  }

  private async conversationStatus(conversation: Conversation): Promise<ModelStatus> {
    if (!this.models) {
      const info = await this.engine.meta()
      return { model: info.model, configured: info.configured, selection: null, target: null }
    }
    const selection = conversation.selection ?? this.models.defaultSelection()
    if (!conversation.binding) return this.models.statusFor(selection)
    const binding = conversation.binding
    const unavailable = (reason: string): ModelStatus => ({
      selection,
      target: null,
      model: { provider: 'unavailable', id: binding.modelId ?? 'unknown' },
      configured: false,
      reason,
    })
    if (binding.instanceId === 'env' || !binding.modelId) return unavailable('context_unavailable')
    const target = { instanceId: binding.instanceId, modelId: binding.modelId }
    return this.models.statusFor(conversation.selection ?? target, target)
  }

  listConversations() {
    this.assertOpen()
    return this.store.list()
  }

  listProjects() {
    this.assertOpen()
    return this.workspaceProfile ? this.store.listProjects() : []
  }

  async createConversation({ selection, projectId }: CreateConversationRequest = {}) {
    if (projectId !== undefined) await this.authorizedWorkspace({ projectId })
    this.assertOpen()
    return this.store.create(selection ?? this.models?.defaultSelection() ?? null, projectId)
  }

  async createProject(path: string): Promise<string> {
    const root = await this.authorizedWorkspace(path)
    this.assertOpen()
    return this.store.createProject(root)
  }

  private authorizedWorkspace(source: string | { projectId: string }): Promise<string> {
    this.assertOpen()
    if (!this.workspaceProfile)
      throw new ChatError('engine_not_configured', '当前运行模式不支持项目会话')
    const path = typeof source === 'string' ? source : this.store.projectRoot(source.projectId)
    return authorizeWorkspace(path, this.workspaceProfile).catch(() => {
      throw new ChatError('workspace_unavailable', '项目目录不可用，请检查本机目录')
    })
  }

  async getConversation(id: string) {
    this.assertOpen()
    this.retryFinalization(id)
    const snapshot = this.store.snapshot(id)
    const model = await this.conversationStatus(snapshot.conversation)
    return { ...snapshot, model }
  }

  updateConversation(id: string, request: UpdateConversationRequest) {
    this.assertOpen()
    return this.store.update(id, request)
  }

  movePinnedConversation(id: string, request: MovePinnedConversationRequest) {
    this.assertOpen()
    return this.store.movePinned(id, request)
  }

  selectConversationModel(id: string, selection: ModelRef) {
    this.assertOpen()
    if (!this.models) throw new ChatError('engine_not_configured', '当前引擎不支持模型选择')
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    this.models.resolve(selection)
    this.store.selectModel(id, selection)
    return this.getConversation(id)
  }

  async deleteConversation(id: string): Promise<void> {
    this.assertOpen()
    this.retryFinalization(id)
    if (isActiveRun(this.store.snapshot(id).run) || this.deleting.has(id)) {
      throw new ChatError('conversation_busy', '请先停止当前任务，再删除会话')
    }
    const deletion = Promise.resolve()
      .then(() => this.engine.deleteConversation?.(id))
      .then(() => this.store.delete(id))
    this.deleting.set(id, deletion)
    try {
      await deletion
    } finally {
      this.deleting.delete(id)
    }
  }

  startRun(id: string, request: StartRunInput): Promise<Run> {
    return this.submitRun(id, request)
  }

  getDraftRun(draftId: string): Run {
    this.assertOpen()
    return this.store.getDraftRun(draftId)
  }

  getSubmittedRun(id: string, requestId: string): Run {
    this.assertOpen()
    return this.store.getSubmittedRun(id, requestId)
  }

  async startConversationRun(request: StartConversationRunInput): Promise<Run> {
    this.assertOpen()
    const existing = this.store.findFirstRequest(request)
    if (existing) return existing
    const workspaceRoot = request.projectId
      ? await this.authorizedWorkspace({ projectId: request.projectId })
      : undefined
    const status = this.models
      ? this.models.statusFor(request.expectedTarget ?? this.models.defaultSelection())
      : await this.meta()
    const target = this.resolveRunTarget(status)
    this.assertOpen()
    return this.launchRun(
      this.store.startFirst(request, storeTarget(target)),
      target,
      workspaceRoot,
    )
  }

  async regenerateRun(id: string, request: RegenerateRunRequest): Promise<Run> {
    this.assertOpen()
    return this.submitRun(this.store.getRun(id).conversationId, { ...request, regenerateFrom: id })
  }

  private async submitRun(id: string, request: RunSubmission): Promise<Run> {
    this.assertOpen()
    this.retryFinalization(id)
    const existing = this.store.findRequest(id, request)
    if (existing) return existing
    const { conversation, workspaceRoot: path } = this.store.conversationForRun(id)
    if ('regenerateFrom' in request && conversation.agent)
      throw new ChatError('reply_not_regenerable', '只能重新生成普通对话的最新回复')
    const workspaceRoot = path === undefined ? undefined : await this.authorizedWorkspace(path)
    const target = this.resolveRunTarget(await this.conversationStatus(conversation))
    this.assertOpen()
    this.retryFinalization(id)
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    return this.launchRun(this.store.start(id, request, storeTarget(target)), target, workspaceRoot)
  }

  private resolveRunTarget(status: ModelStatus): ModelTarget | undefined {
    if (!status.configured) {
      if (status.reason === 'context_unavailable')
        throw new ChatError(
          'connection_changed',
          '此会话没有可用的模型绑定，请新建会话；历史仍可查看',
        )
      throw new ChatError('engine_not_configured', '会话模型不可用，请检查实例凭据和模型配置')
    }
    return status.target ? this.models?.resolve(status.target) : undefined
  }

  private launchRun(
    started: ReturnType<Store['start']>,
    target: ModelTarget | undefined,
    workspaceRoot: string | undefined,
  ): Run {
    if (!started.created) return started.run
    const runId = started.run.id
    const task: ActiveRun = {
      controller: new AbortController(),
      promise: Promise.resolve()
        .then(() => this.execute(started, task, target, workspaceRoot))
        .catch(() => {
          if (this.closed) return
          console.error('任务结束状态保存失败，等待重试', runId)
          this.closeSubscribers(runId, new Error('任务结束状态保存失败'))
        })
        .finally(() => this.active.delete(runId)),
      ...(target ? { instanceId: target.instanceId } : {}),
    }
    this.active.set(runId, task)
    return started.run
  }

  getRun(id: string): Run {
    this.assertOpen()
    const run = this.store.getRun(id)
    if (!this.pendingFinalizations.has(run.conversationId)) return run
    this.retryFinalization(run.conversationId)
    return this.store.getRun(id)
  }

  decideApproval(id: string, { approvalId, decision }: ApprovalRequest): void {
    const run = this.getRun(id)
    const task = this.active.get(id)
    const approval = task?.approval
    if (run.status !== 'running' || task?.controller.signal.aborted || approval?.id !== approvalId)
      throw new ChatError('approval_unavailable', '审批已失效，请查看当前任务')
    if (!approval.decide(decision)) throw new ChatError('storage_unavailable', '审批决定保存失败')
  }

  private waitForApproval(
    task: ActiveRun,
    { tool, path, preview }: ToolApproval,
    signal: AbortSignal,
    saveStep: (step: ToolStep) => boolean,
  ): Promise<boolean> {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      const step = { tool, path }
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
        decide(decision) {
          clear()
          const approved = decision === 'approve'
          const saved = saveStep({ ...step, status: approved ? 'applying' : 'rejected' })
          if (saved) resolve(approved)
          else reject(new ChatError('storage_unavailable', '审批决定保存失败'))
          return saved
        },
      }
      signal.addEventListener('abort', abort, { once: true })
      if (!saveStep({ ...step, status: 'waiting_approval', approval: { id, ...preview } })) {
        clear()
        reject(new ChatError('storage_unavailable', '审批预览保存失败'))
      }
    })
  }

  isBusy(instanceId?: string): boolean {
    return instanceId
      ? [...this.active.values()].some((task) => task.instanceId === instanceId)
      : this.active.size > 0 || this.deleting.size > 0
  }

  async cancelAll(instanceId?: string): Promise<void> {
    const tasks = [...this.active].filter(
      ([, task]) => !instanceId || task.instanceId === instanceId,
    )
    for (const [id, task] of tasks) {
      try {
        this.cancelRun(id)
      } finally {
        task.controller.abort()
      }
    }
    if (!(await waitWithin(Promise.allSettled(tasks.map(([, task]) => task.promise)), 3000)))
      throw new ChatError('conversation_busy', '任务仍在停止中，请稍后再退出登录')
  }

  cancelRun(id: string): Run {
    const task = this.active.get(id)
    try {
      const run = this.getRun(id)
      if (!isActiveRun(run) || !task) return run
      let cancelling = run
      if (run.status !== 'cancelling') {
        const result = this.store.setRunStatus(id, 'cancelling')
        cancelling = result.run
        this.publish({
          ...eventBase(cancelling, result.sequence),
          type: 'run.updated',
          run: cancelling,
        })
      }
      return cancelling
    } finally {
      // A storage outage must not prevent stopping a still-running model.
      task?.controller.abort()
    }
  }

  async subscribe(id: string, observer: RunObserver) {
    const initial = this.getRun(id)
    const conversation = this.store.getConversation(initial.conversationId)
    const model = await this.conversationStatus(conversation)
    // No await between the final snapshot and subscription: terminal events cannot be missed.
    const run = this.getRun(id)
    const snapshot = { ...this.store.snapshot(run.conversationId), model }
    const active = isActiveRun(run)
    const clients = this.subscribers.get(id) ?? new Set<RunObserver>()
    if (active) {
      clients.add(observer)
      this.subscribers.set(id, clients)
    }
    return {
      snapshot: { ...eventBase(run, snapshot.sequence), type: 'snapshot' as const, snapshot },
      active,
      unsubscribe: () => {
        clients.delete(observer)
        if (!clients.size && this.subscribers.get(id) === clients) this.subscribers.delete(id)
      },
    }
  }

  private closeSubscribers(id: string, error?: Error): void {
    const clients = this.subscribers.get(id)
    this.subscribers.delete(id)
    for (const observer of clients ?? []) this.closeObserver(observer, error)
  }

  private closeObserver(observer: RunObserver, error?: Error): void {
    try {
      observer.close(error)
    } catch {
      console.error('聊天订阅关闭失败')
    }
  }

  private publish(event: RunEvent): void {
    const clients = this.subscribers.get(event.runId)
    for (const observer of clients ?? []) {
      try {
        observer.event(event)
      } catch {
        clients?.delete(observer)
        this.closeObserver(observer, new Error('聊天订阅处理失败'))
      }
    }
    if (!clients?.size && this.subscribers.get(event.runId) === clients)
      this.subscribers.delete(event.runId)
    if (event.type === 'run.updated' && !isActiveRun(event.run)) this.closeSubscribers(event.runId)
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
    )
    this.pendingFinalizations.delete(conversationId)
    this.publish({
      ...eventBase(finished.run, finished.messageSequence),
      type: 'message.completed',
      message: finished.message,
    })
    this.publish({
      ...eventBase(finished.run, finished.runSequence),
      type: 'run.updated',
      run: finished.run,
    })
  }

  private async execute(
    { run, assistantId, history, rewind, promptText, attachments }: StartedRun,
    task: ActiveRun,
    target?: ModelTarget,
    workspaceRoot?: string,
  ): Promise<void> {
    const { controller } = task
    let receivedCharacters = 0
    let finalText: string | undefined
    let status: Run['status'] = 'completed'
    let failure: ModelError | undefined
    let agentFailure: { code: string; message: string } | undefined
    let toolSteps: ToolStep[] = []
    const failAgent = (code: string, message: string) => {
      if (controller.signal.aborted) return
      agentFailure = { code, message }
      controller.abort()
    }
    const saveStep = (step: ToolStep): boolean => {
      const current = toolSteps.at(-1)
      const settlingAction =
        current?.tool === step.tool &&
        current.status === 'applying' &&
        (step.status === 'completed' || step.status === 'failed' || step.status === 'interrupted')
      if (this.closed || (controller.signal.aborted && !settlingAction)) return false
      if (step.status === 'running' && toolSteps.length >= MAX_AGENT_TOOLS) {
        failAgent('agent_limit_exceeded', '已达到 20 次工具调用上限')
        return false
      }
      const next =
        step.status === 'running' ? [...toolSteps, step] : [...toolSteps.slice(0, -1), step]
      try {
        const sequence = this.store.saveToolSteps(run.id, next)
        toolSteps = next
        this.publish({
          ...eventBase(run, sequence),
          type: 'message.tools_updated',
          messageId: assistantId,
          toolSteps,
        })
        return true
      } catch {
        if (settlingAction) toolSteps = next
        failAgent('storage_unavailable', '工具步骤保存失败')
        return false
      }
    }
    const deadline = workspaceRoot
      ? setTimeout(
          () => failAgent('agent_limit_exceeded', '已达到 5 分钟运行上限'),
          MAX_AGENT_MS,
        ).unref()
      : undefined
    try {
      const result = await this.engine.run({
        conversationId: run.conversationId,
        message: promptText,
        history,
        ...(attachments.length ? { attachments } : {}),
        ...(!workspaceRoot ? { turn: { runId: run.id, replyId: assistantId } } : {}),
        ...(rewind ? { rewind } : {}),
        ...(target ? { target } : {}),
        ...(workspaceRoot
          ? {
              agent: {
                workspaceRoot,
                onToolStep: saveStep,
                ...(this.canApproveTools
                  ? {
                      requestApproval: (approval, signal) =>
                        this.waitForApproval(task, approval, signal, saveStep),
                    }
                  : {}),
              },
            }
          : {}),
        signal: controller.signal,
        onDelta: (delta) => {
          if (this.closed || controller.signal.aborted) return
          receivedCharacters += delta.length
          if (receivedCharacters > MAX_RESPONSE_CHARACTERS) {
            controller.abort(new Error('模型回复超过长度限制'))
            return
          }
          const sequence = this.store.append(run.id, delta)
          this.publish({
            ...eventBase(run, sequence),
            type: 'message.delta',
            messageId: assistantId,
            delta,
          })
        },
      })
      finalText = result.text.slice(0, MAX_RESPONSE_CHARACTERS)
      if (controller.signal.aborted) status = this.closing ? 'interrupted' : 'cancelled'
    } catch (error) {
      if (error instanceof ModelError) failure = error
      status = controller.signal.aborted ? (this.closing ? 'interrupted' : 'cancelled') : 'failed'
    } finally {
      clearTimeout(deadline)
    }
    if (this.closed) return
    if (agentFailure) status = 'failed'
    this.finishRun(run.conversationId, {
      runId: run.id,
      text: status === 'completed' ? finalText : undefined,
      status,
      error:
        status === 'failed'
          ? (agentFailure?.message ?? failure?.message ?? '模型请求失败，请检查模型连接或稍后重试')
          : status === 'interrupted'
            ? '服务已停止，任务没有自动重放'
            : undefined,
      errorCode: status === 'failed' ? (agentFailure?.code ?? failure?.code) : undefined,
      toolSteps: toolSteps.length ? toolSteps : undefined,
    })
  }

  close(): Promise<void> {
    this.closePromise ??= (async () => {
      this.closing = true
      for (const task of this.active.values()) task.controller.abort()
      try {
        await waitWithin(
          Promise.allSettled([...this.active.values()].map((task) => task.promise)),
          3000,
        )
        // Native deletion cannot be cancelled; keep the store and lease alive
        // until it finishes, even when the client has already disconnected.
        await Promise.allSettled(this.deleting.values())
        for (const id of this.pendingFinalizations.keys()) {
          try {
            this.retryFinalization(id)
          } catch {
            // A failure in one conversation must not discard other results.
          }
        }
        if (this.pendingFinalizations.size)
          throw new ChatError('storage_unavailable', '任务结果暂未保存，请稍后重试')
        this.store.interruptActive()
      } finally {
        this.closed = true
        for (const id of this.subscribers.keys()) this.closeSubscribers(id)
      }
    })()
    return this.closePromise
  }
}
