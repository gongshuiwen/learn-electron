import { basename } from 'node:path'
import { modelRef, type ModelRef, type ModelService } from '../models/index.ts'
import {
  API_VERSION,
  parseSchema,
  type ModelStatus,
  type Run,
  type Conversation,
  type CreateConversationRequest,
  type ApprovalRequest,
  type MovePinnedConversationRequest,
  type RegenerateRunRequest,
  type ServiceMeta,
  type UpdateConversationRequest,
  type UpdateProjectRequest,
} from '../contracts/index.ts'
import {
  authorizeWorkspace,
  clampThinkingLevel,
  DEFAULT_THINKING_LEVEL,
  type AgentEngine,
  type EngineInfo,
  type ModelTarget,
  type ThinkingLevel,
} from '@ashore/agent-runtime'
import { waitWithin } from '../infra/index.ts'
import { ChatError } from './errors.ts'
import { RunExecutor } from './run-executor.ts'
import type { RunSubmission, StartConversationRunInput, StartRunInput } from './run-input.ts'
import { eventBase, isActiveRun, RunSubscriptions, type RunObserver } from './run-subscriptions.ts'
import { validateRunSubmission, type Store } from './store/index.ts'

function storeTarget(target?: ModelTarget, requestedThinkingLevel?: ThinkingLevel) {
  if (!target) return undefined
  const thinkingLevel = target.model.thinkingLevels?.length
    ? clampThinkingLevel(
        target.model.thinkingLevels,
        requestedThinkingLevel ?? DEFAULT_THINKING_LEVEL,
      )
    : undefined
  return {
    ...modelRef(target),
    supportsImages: Boolean(target.model.supportsImages),
    ...(thinkingLevel ? { thinkingLevel } : {}),
  }
}

export class ChatService {
  private readonly deleting = new Map<string, Promise<void>>()
  private readonly subscriptions = new RunSubscriptions()
  private readonly executor: RunExecutor
  private closing = false
  private closePromise: Promise<void> | undefined

  constructor(
    private readonly store: Store,
    private readonly engine: AgentEngine,
    private readonly models?: ModelService,
    private readonly workspaceProfile?: string,
    options?: { agentTimeoutMs?: number },
  ) {
    this.executor = new RunExecutor(store, engine, this.subscriptions, {
      isClosing: () => this.closing,
      ...(options?.agentTimeoutMs !== undefined ? { agentTimeoutMs: options.agentTimeoutMs } : {}),
    })
  }

  private assertOpen(): void {
    if (this.closing) throw new ChatError('shutting_down', '服务正在停止')
  }

  private engineFallbackStatus(info: EngineInfo): ModelStatus {
    return info.model
      ? { model: info.model, configured: true, selection: null, target: null }
      : {
          model: { provider: 'unconfigured', id: 'unconfigured' },
          configured: false,
          selection: null,
          target: null,
        }
  }

  async meta(): Promise<ServiceMeta> {
    this.assertOpen()
    const info = await this.engine.meta()
    const status = this.models
      ? this.models.statusFor(this.models.defaultSelection())
      : this.engineFallbackStatus(info)
    const tools = Boolean(this.workspaceProfile && info.capabilities.tools)
    return {
      ...status,
      engine: info.engine,
      capabilities: {
        tools,
        ...(tools && info.capabilities.editFiles ? { editFiles: true } : {}),
        ...(tools && info.capabilities.runCommands ? { runCommands: true } : {}),
      },
      apiVersion: API_VERSION,
    }
  }

  private async conversationStatus(conversation: Conversation): Promise<ModelStatus> {
    if (!this.models) return this.engineFallbackStatus(await this.engine.meta())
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

  async inspectProject(path: string) {
    const root = await this.authorizedWorkspace(path)
    this.assertOpen()
    const existingProject = this.store.projectAtRoot(root)
    return {
      directory: root,
      workspaceName: basename(root),
      ...(existingProject ? { existingProject } : {}),
    }
  }

  async createProject(path: string, name?: string) {
    const displayName =
      name === undefined ? undefined : parseSchema('ProjectName', name, '项目名称格式无效').trim()
    const root = await this.authorizedWorkspace(path)
    this.assertOpen()
    return this.store.createProject(root, displayName)
  }

  projectDirectory(id: string): string {
    this.projectProfile()
    return this.store.projectRoot(id)
  }

  updateProject(id: string, request: UpdateProjectRequest) {
    this.projectProfile()
    return this.store.updateProject(id, request)
  }

  private projectProfile(): string {
    this.assertOpen()
    if (!this.workspaceProfile)
      throw new ChatError('engine_not_configured', '当前运行模式不支持项目会话')
    return this.workspaceProfile
  }

  private authorizedWorkspace(source: string | { projectId: string }): Promise<string> {
    const profile = this.projectProfile()
    const path = typeof source === 'string' ? source : this.store.projectRoot(source.projectId)
    return authorizeWorkspace(path, profile).catch(() => {
      throw new ChatError('workspace_unavailable', '项目目录不可用，请检查本机目录')
    })
  }

  async getConversation(id: string) {
    this.assertOpen()
    this.executor.retryFinalization(id)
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
    this.executor.retryFinalization(id)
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
    return this.executor.launch(
      this.store.startFirst(request, storeTarget(target, request.thinkingLevel)),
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
    this.executor.retryFinalization(id)
    const existing = this.store.findRequest(id, request)
    if (existing) return existing
    const { conversation, workspaceRoot: path } = this.store.conversationForRun(id)
    if ('regenerateFrom' in request && conversation.agent)
      throw new ChatError('reply_not_regenerable', '只能重新生成普通对话的最新回复')
    const workspaceRoot = path === undefined ? undefined : await this.authorizedWorkspace(path)
    const target = this.resolveRunTarget(await this.conversationStatus(conversation))
    const resolvedTarget = storeTarget(target, request.thinkingLevel)
    this.assertOpen()
    this.executor.retryFinalization(id)
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    if ('supersedeRunId' in request && request.supersedeRunId) {
      validateRunSubmission(conversation, request, resolvedTarget)
      await this.executor.supersede(id, request.supersedeRunId)
      this.assertOpen()
      this.executor.retryFinalization(id)
      if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    }
    return this.executor.launch(
      this.store.start(id, request, resolvedTarget),
      target,
      workspaceRoot,
    )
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

  getRun(id: string): Run {
    this.assertOpen()
    const run = this.store.getRun(id)
    if (!this.executor.hasPendingFinalization(run.conversationId)) return run
    this.executor.retryFinalization(run.conversationId)
    return this.store.getRun(id)
  }

  decideApproval(id: string, approval: ApprovalRequest): void {
    this.executor.decideApproval(this.getRun(id), approval)
  }

  isBusy(instanceId?: string): boolean {
    return instanceId
      ? this.executor.isBusy(instanceId)
      : this.executor.isBusy() || this.deleting.size > 0
  }

  async cancelAll(instanceId?: string): Promise<void> {
    const tasks = this.executor.activeEntries(instanceId)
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
    const task = this.executor.getActive(id)
    try {
      return this.executor.requestCancel(this.getRun(id))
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
    const unsubscribe = active ? this.subscriptions.add(id, observer) : () => {}
    return {
      snapshot: { ...eventBase(run, snapshot.sequence), type: 'snapshot' as const, snapshot },
      active,
      unsubscribe,
    }
  }

  close(): Promise<void> {
    this.closePromise ??= (async () => {
      this.closing = true
      this.executor.abortAll()
      try {
        await this.executor.waitActive(3000)
        // Native deletion cannot be cancelled; keep the store and lease alive
        // until it finishes, even when the client has already disconnected.
        await Promise.allSettled(this.deleting.values())
        this.executor.flushFinalizations()
        this.store.interruptActive()
      } finally {
        this.executor.markClosed()
        this.subscriptions.closeAll()
      }
    })()
    return this.closePromise
  }
}
