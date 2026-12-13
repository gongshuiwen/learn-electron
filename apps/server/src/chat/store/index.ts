import { DatabaseSync } from 'node:sqlite'
import { BUILTIN_PI_AGENT_ID, type AgentId } from '@ashore/agent-runtime'
import type {
  Conversation,
  ConversationSnapshot,
  ExecutionMode,
  Message,
  MovePinnedConversationRequest,
  ProcessNoteEntry,
  ProcessSteerEntry,
  Project,
  Run,
  RunStatus,
  UpdateConversationRequest,
  UpdateProjectRequest,
} from '../../contracts/index.ts'
import type { ModelRef } from '../../models/index.ts'
import type { RunSubmission, StartConversationRunInput } from '../run-input.ts'
import {
  bindConversationExternalSession,
  conversationForRun,
  conversationSnapshot,
  deleteConversation,
  getConversation,
  insertConversation,
  listConversations,
  movePinnedConversation,
  selectConversationModel,
  updateConversation,
  updateConversationSessionOption,
} from './conversations.ts'
import { removeIdFromStoredList, type StoreContext } from './mappers.ts'
import {
  createProject,
  deleteProject,
  listProjects,
  projectAtRoot,
  projectConversationIds,
  projectDefaultExecutionMode,
  projectDefaultMcpServerIds,
  projectHasActiveRun,
  projectRoot,
  removeAcpProfileFromProjects,
  updateProject,
} from './projects.ts'
import {
  appendRunDelta,
  appendRunProcessNote,
  appendRunProcessSteer,
  appendRunThinkingDelta,
  finalizeRun,
  findFirstRequest,
  findRequest,
  getDraftRun,
  getRun,
  getSubmittedRun,
  interruptActiveRuns,
  saveRunToolSteps,
  setRunStatus,
  startFirstRun,
  startRun,
  validateRunSubmission,
  type RunTarget,
  type StartedRun,
  type StartRunResult,
  type WorkspaceCapabilityFlags,
} from './runs.ts'
import { initializeSchema } from './schema.ts'

export {
  validateRunSubmission,
  type RunTarget,
  type StartedRun,
  type StartRunResult,
  type WorkspaceCapabilityFlags,
}

export class Store {
  private readonly db: DatabaseSync
  private readonly ctx: StoreContext

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.ctx = {
      db: this.db,
      transaction: (operation) => this.transaction(operation),
      bump: (id) => this.bump(id),
    }
    try {
      this.db.exec('PRAGMA foreign_keys = ON')
      initializeSchema(this.db)
      this.db.exec('PRAGMA journal_mode = WAL')
      this.interruptActive()
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private bump(id: string): number {
    this.db
      .prepare('UPDATE conversations SET sequence = sequence + 1, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id)
    const row = this.db.prepare('SELECT sequence FROM conversations WHERE id = ?').get(id)
    return Number(row?.sequence ?? 0)
  }

  list(): Conversation[] {
    return listConversations(this.db)
  }

  listProjects(): Project[] {
    return listProjects(this.db)
  }

  createProject(workspaceRoot: string, name?: string) {
    return createProject(this.db, workspaceRoot, name)
  }

  projectAtRoot(workspaceRoot: string): Project | undefined {
    return projectAtRoot(this.db, workspaceRoot)
  }

  updateProject(id: string, request: UpdateProjectRequest): Project {
    return updateProject(this.db, id, request)
  }

  projectRoot(projectId: string): string {
    return projectRoot(this.db, projectId)
  }

  projectDefaultMcpServerIds(projectId: string): string[] {
    return projectDefaultMcpServerIds(this.db, projectId)
  }

  projectDefaultExecutionMode(projectId: string): ExecutionMode | undefined {
    return projectDefaultExecutionMode(this.db, projectId)
  }

  projectConversationIds(projectId: string): string[] {
    return projectConversationIds(this.db, projectId)
  }

  projectHasActiveRun(projectId: string): boolean {
    return projectHasActiveRun(this.db, projectId)
  }

  deleteProject(id: string): void {
    deleteProject(this.db, id)
  }

  removeMcpServer(serverId: string): void {
    this.transaction(() => {
      removeIdFromStoredList(this.db, 'projects', serverId)
      removeIdFromStoredList(this.db, 'conversations', serverId)
    })
  }

  removeAcpProfile(profileId: string): void {
    removeAcpProfileFromProjects(this.db, profileId)
  }

  create(
    selection: ModelRef | null = null,
    projectId: string | null = null,
    executionMode: ExecutionMode | null = null,
    mcpServerIds: readonly string[] | null = null,
    agentId: AgentId = BUILTIN_PI_AGENT_ID,
    sessionOptions: Record<string, string> | null = null,
  ): Conversation {
    return getConversation(
      this.db,
      insertConversation(
        this.db,
        selection,
        projectId,
        null,
        executionMode,
        mcpServerIds,
        agentId,
        sessionOptions,
      ),
    )
  }

  bindExternalSession(conversationId: string, externalSessionId: string): void {
    bindConversationExternalSession(this.ctx, conversationId, externalSessionId)
  }

  updateSessionOption(conversationId: string, optionId: string, value: string): Conversation {
    return updateConversationSessionOption(this.ctx, conversationId, optionId, value)
  }

  getConversation(id: string): Conversation {
    return getConversation(this.db, id)
  }

  conversationForRun(id: string) {
    return conversationForRun(this.db, id)
  }

  snapshot(id: string): ConversationSnapshot {
    return conversationSnapshot(this.db, id)
  }

  update(id: string, request: UpdateConversationRequest): Conversation {
    return updateConversation(this.ctx, id, request)
  }

  movePinned(id: string, request: MovePinnedConversationRequest): Conversation[] {
    return movePinnedConversation(this.ctx, id, request)
  }

  selectModel(id: string, selection: ModelRef): void {
    selectConversationModel(this.ctx, id, selection)
  }

  delete(id: string): void {
    deleteConversation(this.db, id)
  }

  getRun(id: string): Run {
    return getRun(this.db, id)
  }

  findRequest(id: string, request: RunSubmission): Run | null {
    return findRequest(this.db, id, request)
  }

  getDraftRun(draftId: string): Run {
    return getDraftRun(this.db, draftId)
  }

  getSubmittedRun(id: string, requestId: string): Run {
    return getSubmittedRun(this.db, id, requestId)
  }

  findFirstRequest(request: StartConversationRunInput): Run | null {
    return findFirstRequest(this.db, request)
  }

  startFirst(
    request: StartConversationRunInput,
    target?: RunTarget,
    executionMode?: ExecutionMode,
    capabilities?: WorkspaceCapabilityFlags,
    mcpServerIds?: readonly string[],
  ): StartRunResult {
    return startFirstRun(this.ctx, request, target, executionMode, capabilities, mcpServerIds)
  }

  start(
    id: string,
    request: RunSubmission,
    target?: RunTarget,
    capabilities?: WorkspaceCapabilityFlags,
  ): StartRunResult {
    return startRun(this.ctx, id, request, target, capabilities)
  }

  append(runId: string, delta: string): number {
    return appendRunDelta(this.ctx, runId, delta)
  }

  appendThinking(
    runId: string,
    delta: string,
    meta?: { entryId?: string; startedAt?: string },
  ): number {
    return appendRunThinkingDelta(this.ctx, runId, delta, meta)
  }

  appendProcessNote(runId: string, note: ProcessNoteEntry): number {
    return appendRunProcessNote(this.ctx, runId, note)
  }

  appendProcessSteer(runId: string, steer: ProcessSteerEntry): number {
    return appendRunProcessSteer(this.ctx, runId, steer)
  }

  bumpSequence(conversationId: string): number {
    return this.transaction(() => this.bump(conversationId))
  }

  setRunStatus(id: string, status: RunStatus, error?: string): { run: Run; sequence: number } {
    return setRunStatus(this.ctx, id, status, error)
  }

  saveToolSteps(runId: string, steps: NonNullable<Message['toolSteps']>): number {
    return saveRunToolSteps(this.ctx, runId, steps)
  }

  finalizeRun(
    runId: string,
    text: string | undefined,
    status: Exclude<RunStatus, 'running' | 'cancelling'>,
    error?: string,
    errorCode?: string,
    toolSteps?: Message['toolSteps'],
    thinking?: string,
    superseded?: boolean,
  ): { message: Message; run: Run; messageSequence: number; runSequence: number } {
    return finalizeRun(
      this.ctx,
      runId,
      text,
      status,
      error,
      errorCode,
      toolSteps,
      thinking,
      superseded,
    )
  }

  interruptActive(): void {
    interruptActiveRuns(this.ctx)
  }

  close(): void {
    this.db.close()
  }
}
