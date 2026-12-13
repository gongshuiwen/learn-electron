import { basename } from 'node:path'
import { modelRef, type ModelRef, type ModelService } from '../models/index.ts'
import {
  API_VERSION,
  parseSchema,
  type ApprovalRequest,
  type Conversation,
  type CreateConversationRequest,
  type CreateRunSteerRequest,
  type CreateRunSteerResponse,
  type ModelStatus,
  type MovePinnedConversationRequest,
  type RegenerateRunRequest,
  type Run,
  type ServiceMeta,
  type SetConversationOptionRequest,
  type UpdateConversationRequest,
  type UpdateProjectRequest,
} from '../contracts/index.ts'
import {
  authorizeWorkspace,
  BUILTIN_PI_AGENT_ID,
  clampThinkingLevel,
  DEFAULT_THINKING_LEVEL,
  effectiveExecutionMode,
  executionModeSupported,
  parseAgentId,
  WorkspaceError,
  type AgentEngine,
  type AgentId,
  type EngineInfo,
  type ExecutionMode,
  type ModelTarget,
  type ThinkingLevel,
} from '@ashore/agent-runtime'
import { waitWithin } from '../infra/index.ts'
import type { AcpAgentProvider } from './acp-port.ts'
import {
  ConversationActivityHub,
  type ConversationActivityObserver,
} from './conversation-activity.ts'
import { ChatError } from './errors.ts'
import { asEngineResolver, type EngineResolver } from './engine-registry.ts'
import type { McpToolProvider } from './mcp-port.ts'
import { RunExecutor } from './run-executor.ts'
import type { RunSubmission, StartConversationRunInput, StartRunInput } from './run-input.ts'
import { eventBase, isActiveRun, RunSubscriptions, type RunObserver } from './run-subscriptions.ts'
import {
  applySessionOption,
  buildSessionView,
  engineFallbackStatus,
  type SessionViewDeps,
} from './session-view.ts'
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
  private readonly deletingProjects = new Map<string, Promise<void>>()
  private readonly subscriptions = new RunSubscriptions()
  private readonly activityHub = new ConversationActivityHub()
  private readonly executor: RunExecutor
  private closing = false
  private closePromise: Promise<void> | undefined

  private readonly mcp?: McpToolProvider | undefined
  private readonly acp?: AcpAgentProvider | undefined
  private readonly engines: EngineResolver
  private readonly workspaceProfiles: readonly string[] | undefined

  constructor(
    private readonly store: Store,
    engine: AgentEngine | EngineResolver,
    private readonly models?: ModelService,
    workspaceProfile?: string | readonly string[],
    options?: { agentIdleTimeoutMs?: number; mcp?: McpToolProvider; acp?: AcpAgentProvider },
  ) {
    this.engines = asEngineResolver(engine)
    this.mcp = options?.mcp
    this.acp = options?.acp
    this.workspaceProfiles =
      typeof workspaceProfile === 'string'
        ? [workspaceProfile]
        : workspaceProfile?.length
          ? workspaceProfile
          : undefined
    this.executor = new RunExecutor(store, this.engines, this.subscriptions, {
      isClosing: () => this.closing,
      onActivityChange: (conversationId, activity) =>
        this.activityHub.publish(conversationId, activity),
      ...(options?.agentIdleTimeoutMs !== undefined
        ? { agentIdleTimeoutMs: options.agentIdleTimeoutMs }
        : {}),
      ...(options?.mcp ? { mcp: options.mcp } : {}),
    })
  }

  private sessionDeps(): SessionViewDeps {
    return {
      engines: this.engines,
      models: this.models,
      mcp: this.mcp,
      acp: this.acp,
      projectRoot: (projectId) => this.store.projectRoot(projectId),
    }
  }

  private assertOpen(): void {
    if (this.closing) throw new ChatError('shutting_down', '服务正在停止')
  }

  private assertProjectNotDeleting(id: string): void {
    if (this.deletingProjects.has(id)) throw new ChatError('project_busy', '该项目正在移除中')
  }

  private capabilitiesFor(info: EngineInfo): ServiceMeta['capabilities'] {
    const tools = Boolean(this.workspaceProfiles && info.capabilities.tools)
    const mcp = Boolean(this.mcp && info.capabilities.mcp)
    const acp = Boolean(this.workspaceProfiles && this.acp?.isEnabled() && this.engines.get('acp'))
    return {
      tools,
      ...(tools && info.capabilities.editFiles ? { editFiles: true } : {}),
      ...(tools && info.capabilities.runCommands ? { runCommands: true } : {}),
      ...(mcp ? { mcp: true, mcpStdio: this.mcp!.isStdioEnabled() } : {}),
      ...(acp ? { acp: true } : {}),
    }
  }

  private assertAcpRequestAllowed(
    acpProfileId: string,
    options: { hasProject: boolean; hasModelTarget: boolean },
  ): void {
    if (options.hasModelTarget) {
      throw new ChatError('invalid_request', 'ACP 代理会话不能同时指定内置模型')
    }
    if (!options.hasProject) {
      throw new ChatError('invalid_request', 'ACP 代理会话必须绑定已授权项目目录')
    }
    if (!this.acp || !this.engines.get('acp')) {
      throw new ChatError('engine_disabled', '当前运行模式未启用本地 ACP 代理')
    }
    this.acp.assertProfileUsable(acpProfileId)
  }

  private resolveRequestedMcpServerIds(ids: readonly string[] | undefined): string[] | undefined {
    if (ids === undefined) return undefined
    if (!ids.length) return []
    if (!this.mcp) throw new ChatError('engine_disabled', '当前模式不支持勾选 MCP 服务器')
    return this.mcp.assertServerIdsExist(ids)
  }

  private async workspaceCapabilities(useAcp = false): Promise<ServiceMeta['capabilities']> {
    const engine = useAcp
      ? (this.engines.get('acp') ?? this.engines.defaultEngine())
      : this.engines.defaultEngine()
    return this.capabilitiesFor(await engine.meta())
  }

  private assertProjectOnlyExecutionMode(isProject: boolean, hasModeField: boolean): void {
    if (!isProject && hasModeField)
      throw new ChatError('execution_mode_unsupported', '仅项目会话支持设置执行权限')
  }

  private resolveRequestedExecutionMode(
    requested: ExecutionMode | undefined,
    capabilities: ServiceMeta['capabilities'],
  ): ExecutionMode {
    if (requested !== undefined && !executionModeSupported(requested, capabilities))
      throw new ChatError('execution_mode_unsupported', '当前平台不支持所选执行权限')
    return effectiveExecutionMode(requested, capabilities)
  }

  private resolveProjectExecutionMode(
    projectId: string,
    requested: ExecutionMode | undefined,
    capabilities: ServiceMeta['capabilities'],
  ): ExecutionMode {
    return requested !== undefined
      ? this.resolveRequestedExecutionMode(requested, capabilities)
      : effectiveExecutionMode(this.store.projectDefaultExecutionMode(projectId), capabilities)
  }

  async meta(): Promise<ServiceMeta> {
    this.assertOpen()
    const info = await this.engines.defaultEngine().meta()
    const status = this.models
      ? this.models.statusFor(this.models.defaultSelection())
      : engineFallbackStatus(info)
    return {
      ...status,
      engine: info.engine === 'mock' ? 'mock' : 'pi',
      capabilities: this.capabilitiesFor(info),
      apiVersion: API_VERSION,
    }
  }

  listConversations() {
    this.assertOpen()
    return this.executor.overlayConversations(this.store.list())
  }

  listProjects() {
    this.assertOpen()
    return this.workspaceProfiles ? this.store.listProjects() : []
  }

  async createConversation({
    selection,
    projectId,
    executionMode,
    mcpServerIds,
    agentId: requestedAgentId,
    sessionOptions,
  }: CreateConversationRequest = {}) {
    this.assertProjectOnlyExecutionMode(projectId !== undefined, executionMode !== undefined)
    const agentId = (requestedAgentId ?? BUILTIN_PI_AGENT_ID) as AgentId
    const parsedAgent = parseAgentId(agentId)
    const isAcp = parsedAgent.kind === 'acp'
    if (sessionOptions !== undefined && !isAcp) {
      throw new ChatError('invalid_request', '仅 ACP 代理会话支持指定 sessionOptions')
    }
    if (parsedAgent.kind === 'acp') {
      this.assertAcpRequestAllowed(parsedAgent.profileId, {
        hasProject: projectId !== undefined,
        hasModelTarget: selection !== undefined,
      })
    }
    let resolvedMode: ExecutionMode | null = null
    let resolvedMcpIds = this.resolveRequestedMcpServerIds(mcpServerIds)
    if (projectId !== undefined) {
      this.assertProjectNotDeleting(projectId)
      await this.authorizedWorkspace({ projectId })
      const capabilities = await this.workspaceCapabilities(isAcp)
      resolvedMode = this.resolveProjectExecutionMode(projectId, executionMode, capabilities)
      if (resolvedMcpIds === undefined) {
        resolvedMcpIds = this.store.projectDefaultMcpServerIds(projectId)
      }
    }
    this.assertOpen()
    if (projectId !== undefined) {
      this.assertProjectNotDeleting(projectId)
      this.store.projectRoot(projectId)
    }
    return this.store.create(
      isAcp ? null : (selection ?? this.models?.defaultSelection() ?? null),
      projectId,
      resolvedMode,
      resolvedMcpIds ?? null,
      agentId,
      isAcp ? (sessionOptions ?? null) : null,
    )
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
    const existing = this.store.projectAtRoot(root)
    if (existing) this.assertProjectNotDeleting(existing.id)
    return this.store.createProject(root, displayName)
  }

  projectDirectory(id: string): string {
    this.projectProfile()
    return this.store.projectRoot(id)
  }

  async resolveProjectWorkspace(projectId: string): Promise<string> {
    this.projectProfile()
    this.assertProjectNotDeleting(projectId)
    return this.authorizedWorkspace({ projectId })
  }

  async updateProject(id: string, request: UpdateProjectRequest) {
    this.projectProfile()
    this.assertProjectNotDeleting(id)
    if (request.executionMode !== undefined && request.executionMode !== null) {
      this.resolveRequestedExecutionMode(request.executionMode, await this.workspaceCapabilities())
      this.assertOpen()
      this.assertProjectNotDeleting(id)
    }
    const mcpServerIds = this.resolveRequestedMcpServerIds(request.mcpServerIds)
    if (request.defaultAgentId !== undefined && request.defaultAgentId !== null) {
      const parsed = parseAgentId(request.defaultAgentId)
      if (parsed.kind === 'acp') {
        if (!this.acp || !this.engines.get('acp')) {
          throw new ChatError('engine_disabled', '当前运行模式未启用本地 ACP 代理')
        }
        this.acp.assertProfileUsable(parsed.profileId)
      }
    }
    return this.store.updateProject(id, {
      ...request,
      ...(mcpServerIds !== undefined ? { mcpServerIds } : {}),
    })
  }

  async deleteProject(id: string): Promise<void> {
    this.projectProfile()
    this.assertProjectNotDeleting(id)
    const conversationIds = this.store.projectConversationIds(id)
    for (const conversationId of conversationIds) {
      this.executor.retryFinalization(conversationId)
    }
    if (
      this.store.projectHasActiveRun(id) ||
      conversationIds.some((conversationId) => this.deleting.has(conversationId))
    ) {
      throw new ChatError('project_busy', '该项目存在进行中的任务，请先停止后再移除项目')
    }
    const deletion = Promise.resolve().then(async () => {
      for (const conversationId of conversationIds) {
        const conversation = this.store.getConversation(conversationId)
        const engine =
          parseAgentId(conversation.agentId).kind === 'acp'
            ? this.engines.get('acp')
            : this.engines.defaultEngine()
        await engine?.deleteConversation?.(conversationId)
        this.store.delete(conversationId)
      }
      this.store.deleteProject(id)
    })
    this.deletingProjects.set(id, deletion)
    for (const conversationId of conversationIds) {
      this.deleting.set(conversationId, deletion)
    }
    try {
      await deletion
      for (const conversationId of conversationIds) {
        this.activityHub.publish(conversationId, null)
      }
    } finally {
      this.deletingProjects.delete(id)
      for (const conversationId of conversationIds) {
        if (this.deleting.get(conversationId) === deletion) {
          this.deleting.delete(conversationId)
        }
      }
    }
  }

  private projectProfile(): readonly string[] {
    this.assertOpen()
    if (!this.workspaceProfiles)
      throw new ChatError('engine_not_configured', '当前运行模式不支持项目会话')
    return this.workspaceProfiles
  }

  private authorizedWorkspace(source: string | { projectId: string }): Promise<string> {
    const profiles = this.projectProfile()
    const path = typeof source === 'string' ? source : this.store.projectRoot(source.projectId)
    return authorizeWorkspace(path, profiles).catch((error) => {
      if (error instanceof WorkspaceError && error.code === 'protected_overlap') {
        throw new ChatError(
          'workspace_unavailable',
          '项目目录与应用数据目录重叠，请更换项目目录或调整应用数据目录',
        )
      }
      throw new ChatError('workspace_unavailable', '项目目录不可用，请检查本机目录')
    })
  }

  async getConversation(id: string) {
    this.assertOpen()
    this.executor.retryFinalization(id)
    const snapshot = this.executor.overlayActiveSnapshot(this.store.snapshot(id))
    const { session, model } = await buildSessionView(snapshot.conversation, this.sessionDeps())
    return {
      ...snapshot,
      ...(model ? { model } : {}),
      session,
    }
  }

  async setConversationOption(id: string, { optionId, value }: SetConversationOptionRequest) {
    this.assertOpen()
    if (/^(?:__proto__|constructor|prototype)$/i.test(optionId)) {
      throw new ChatError('invalid_request', '会话配置项名称无效')
    }
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    this.executor.retryFinalization(id)
    const snapshot = this.store.snapshot(id)
    const { conversation } = snapshot
    if (isActiveRun(snapshot.run)) {
      throw new ChatError('conversation_busy', '任务运行期间不可更改会话配置，请等待结束或先停止')
    }
    const workspaceRoot =
      conversation.externalSessionId && conversation.agent?.projectId
        ? await this.authorizedWorkspace({ projectId: conversation.agent.projectId })
        : undefined
    await applySessionOption(conversation, workspaceRoot, optionId, value, {
      engines: this.engines,
      acp: this.acp,
    })
    this.assertOpen()
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    this.store.updateSessionOption(id, optionId, value)
    return this.getConversation(id)
  }

  async updateConversation(id: string, request: UpdateConversationRequest) {
    this.assertOpen()
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    if (request.executionMode !== undefined) {
      const existing = this.store.getConversation(id)
      this.assertProjectOnlyExecutionMode(Boolean(existing.agent), true)
      this.resolveRequestedExecutionMode(
        request.executionMode,
        await this.workspaceCapabilities(parseAgentId(existing.agentId).kind === 'acp'),
      )
      this.assertOpen()
      if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    }
    const mcpServerIds = this.resolveRequestedMcpServerIds(request.mcpServerIds)
    return this.executor.overlayConversation(
      this.store.update(id, {
        ...request,
        ...(mcpServerIds !== undefined ? { mcpServerIds } : {}),
      }),
    )
  }

  movePinnedConversation(id: string, request: MovePinnedConversationRequest) {
    this.assertOpen()
    return this.executor.overlayConversations(this.store.movePinned(id, request))
  }

  selectConversationModel(id: string, selection: ModelRef) {
    this.assertOpen()
    if (!this.models) throw new ChatError('engine_not_configured', '当前引擎不支持模型选择')
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    if (parseAgentId(this.store.getConversation(id).agentId).kind === 'acp') {
      throw new ChatError('engine_disabled', 'ACP 代理会话不支持选择内置模型')
    }
    this.models.resolve(selection)
    this.store.selectModel(id, selection)
    return this.getConversation(id)
  }

  async deleteConversation(id: string): Promise<void> {
    this.assertOpen()
    this.executor.retryFinalization(id)
    const snapshot = this.store.snapshot(id)
    if (isActiveRun(snapshot.run) || this.deleting.has(id)) {
      throw new ChatError('conversation_busy', '请先停止当前任务，再删除会话')
    }
    const targetEngine =
      parseAgentId(snapshot.conversation.agentId).kind === 'acp'
        ? this.engines.get('acp')
        : this.engines.defaultEngine()
    const deletion = Promise.resolve()
      .then(() => targetEngine?.deleteConversation?.(id))
      .then(() => this.store.delete(id))
    this.deleting.set(id, deletion)
    try {
      await deletion
      this.activityHub.publish(id, null)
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
    this.assertProjectOnlyExecutionMode(
      Boolean(request.projectId),
      request.executionMode !== undefined || request.expectedExecutionMode !== undefined,
    )
    const parsedAgent = parseAgentId(request.agentId)
    const isAcp = parsedAgent.kind === 'acp'
    if (request.sessionOptions !== undefined && !isAcp) {
      throw new ChatError('invalid_request', '仅 ACP 代理会话支持指定 sessionOptions')
    }
    if (parsedAgent.kind === 'acp') {
      this.assertAcpRequestAllowed(parsedAgent.profileId, {
        hasProject: Boolean(request.projectId),
        hasModelTarget: request.expectedTarget !== undefined,
      })
    }
    let workspaceRoot: string | undefined
    let capabilities: ServiceMeta['capabilities'] | undefined
    let executionMode: ExecutionMode | undefined
    let mcpServerIds = this.resolveRequestedMcpServerIds(request.mcpServerIds)
    if (request.projectId) {
      this.assertProjectNotDeleting(request.projectId)
      workspaceRoot = await this.authorizedWorkspace({ projectId: request.projectId })
      capabilities = await this.workspaceCapabilities(isAcp)
      executionMode = this.resolveProjectExecutionMode(
        request.projectId,
        request.executionMode,
        capabilities,
      )
      if (
        request.expectedExecutionMode !== undefined &&
        request.expectedExecutionMode !== executionMode
      )
        throw new ChatError('execution_mode_changed', '会话执行权限已变更，请刷新后重试发送')
      if (mcpServerIds === undefined) {
        mcpServerIds = this.store.projectDefaultMcpServerIds(request.projectId)
      }
    }
    const target = isAcp
      ? undefined
      : this.resolveRunTarget(
          this.models
            ? this.models.statusFor(request.expectedTarget ?? this.models.defaultSelection())
            : await this.meta(),
        )
    this.assertOpen()
    if (request.projectId) {
      this.assertProjectNotDeleting(request.projectId)
      this.store.projectRoot(request.projectId)
    }
    return this.executor.launch(
      this.store.startFirst(
        request,
        storeTarget(target, request.thinkingLevel),
        executionMode,
        capabilities,
        mcpServerIds,
      ),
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
    const parsedAgent = parseAgentId(conversation.agentId)
    const isAcp = parsedAgent.kind === 'acp'
    if ('regenerateFrom' in request && (conversation.agent || isAcp))
      throw new ChatError('reply_not_regenerable', '只能重新生成普通对话的最新回复')
    this.assertProjectOnlyExecutionMode(
      Boolean(conversation.agent),
      'expectedExecutionMode' in request && request.expectedExecutionMode !== undefined,
    )
    if (parsedAgent.kind === 'acp') {
      if (!this.acp || !this.engines.get('acp')) {
        throw new ChatError('engine_disabled', '当前运行模式未启用本地 ACP 代理')
      }
      this.acp.assertProfileUsable(parsedAgent.profileId)
    }
    const workspaceRoot = path === undefined ? undefined : await this.authorizedWorkspace(path)
    const capabilities = workspaceRoot ? await this.workspaceCapabilities(isAcp) : undefined
    const target = isAcp
      ? undefined
      : this.resolveRunTarget((await buildSessionView(conversation, this.sessionDeps())).model!)
    const resolvedTarget = storeTarget(target, request.thinkingLevel)
    this.assertOpen()
    this.executor.retryFinalization(id)
    if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    if ('supersedeRunId' in request && request.supersedeRunId) {
      validateRunSubmission(conversation, request, resolvedTarget, capabilities)
      await this.executor.supersede(id, request.supersedeRunId)
      this.assertOpen()
      this.executor.retryFinalization(id)
      if (this.deleting.has(id)) throw new ChatError('conversation_busy', '该会话正在删除')
    }
    return this.executor.launch(
      this.store.start(id, request, resolvedTarget, capabilities),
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

  createRunSteer(id: string, request: CreateRunSteerRequest): Promise<CreateRunSteerResponse> {
    return this.executor.createSteer(this.getRun(id), request)
  }

  isBusy(instanceId?: string): boolean {
    return instanceId
      ? this.executor.isBusy(instanceId)
      : this.executor.isBusy() || this.deleting.size > 0 || this.deletingProjects.size > 0
  }

  isMcpBusy(serverId: string): boolean {
    return this.executor.isMcpBusy(serverId)
  }

  isAcpBusy(profileId: string): boolean {
    return this.executor.isAcpBusy(profileId)
  }

  removeMcpServerReferences(serverId: string): void {
    this.store.removeMcpServer(serverId)
  }

  removeAcpProfileReferences(profileId: string): void {
    this.store.removeAcpProfile(profileId)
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
    const { session, model } = await buildSessionView(conversation, this.sessionDeps())
    // No await between the final snapshot and subscription: terminal events cannot be missed.
    const run = this.getRun(id)
    const snapshot = {
      ...this.executor.overlayActiveSnapshot(this.store.snapshot(run.conversationId)),
      ...(model ? { model } : {}),
      session,
    }
    const active = isActiveRun(run)
    const unsubscribe = active ? this.subscriptions.add(id, observer) : () => {}
    return {
      snapshot: { ...eventBase(run, snapshot.sequence), type: 'snapshot' as const, snapshot },
      active,
      unsubscribe,
    }
  }

  subscribeConversationActivities(observer: ConversationActivityObserver) {
    this.assertOpen()
    const items = this.listConversations()
      .filter(
        (
          conversation,
        ): conversation is Conversation & { activity: NonNullable<Conversation['activity']> } =>
          Boolean(conversation.activity),
      )
      .map((conversation) => ({
        conversationId: conversation.id,
        activity: conversation.activity,
      }))
    const unsubscribe = this.activityHub.add(observer)
    return {
      snapshot: {
        apiVersion: API_VERSION,
        type: 'activity.snapshot' as const,
        items,
      },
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
        await Promise.allSettled([...this.deleting.values(), ...this.deletingProjects.values()])
        this.executor.flushFinalizations()
        this.store.interruptActive()
      } finally {
        this.executor.markClosed()
        this.subscriptions.closeAll()
        this.activityHub.closeAll()
      }
    })()
    return this.closePromise
  }
}
