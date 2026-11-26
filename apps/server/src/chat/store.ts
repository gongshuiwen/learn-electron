import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { EngineAttachment } from '@learn-electron/agent-runtime'
import type {
  Conversation,
  ConversationSnapshot,
  Message,
  MovePinnedConversationRequest,
  Project,
  RegenerateRunRequest,
  Run,
  RunStatus,
  StartConversationRunRequest,
  StartRunRequest,
  UpdateConversationRequest,
} from '../contracts/index.ts'
import { ChatError } from './errors.ts'
import { initializeSchema } from './schema.ts'
import { conversationTitle } from './title.ts'
import { parseModelRef, type ModelRef } from '../models/index.ts'

type Row = Record<string, unknown>
const selectConversations = `SELECT conversations.*, projects.workspace_root FROM conversations
  LEFT JOIN projects ON projects.id = conversations.project_id`

export type StartRunInput = Omit<StartRunRequest, 'attachments'> & {
  attachments?: EngineAttachment[]
}
export type StartConversationRunInput = StartRunInput &
  Pick<StartConversationRunRequest, 'projectId' | 'draftId'>
export type RunSubmission = StartRunInput | (RegenerateRunRequest & { regenerateFrom: string })
type RunTarget = ModelRef & { supportsImages?: boolean }

function conversation(row: Row): Conversation {
  const agent =
    typeof row.project_id === 'string' && typeof row.workspace_root === 'string'
      ? { projectId: row.project_id, workspaceName: basename(row.workspace_root) }
      : undefined
  return {
    id: String(row.id),
    title: String(row.title) || agent?.workspaceName || '新对话',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    pinned: typeof row.pin_rank === 'number',
    ...(agent ? { agent } : {}),
    ...(typeof row.model_selection === 'string'
      ? { selection: parseModelRef(JSON.parse(row.model_selection)) }
      : {}),
    ...(typeof row.connection_id === 'string'
      ? {
          binding: {
            instanceId: row.connection_id,
            modelId: typeof row.model_id === 'string' ? row.model_id : null,
          },
        }
      : {}),
  }
}

function message(row: Row): Message {
  return {
    id: String(row.id),
    role: row.role as Message['role'],
    content: String(row.content),
    createdAt: String(row.created_at),
    status: row.status as Message['status'],
    ...(typeof row.attachments === 'string'
      ? { attachments: JSON.parse(row.attachments) as NonNullable<Message['attachments']> }
      : {}),
    ...(typeof row.tool_steps === 'string'
      ? { toolSteps: JSON.parse(row.tool_steps) as NonNullable<Message['toolSteps']> }
      : {}),
  }
}

function withFinishReason(message: Message, status: unknown): Message {
  if (
    message.role === 'assistant' &&
    message.status === 'interrupted' &&
    (status === 'cancelled' || status === 'failed' || status === 'interrupted')
  ) {
    return { ...message, finishReason: status }
  }
  return message
}

function run(row: Row): Run {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    status: row.status as RunStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    ...(typeof row.error === 'string' ? { error: row.error } : {}),
    ...(typeof row.error_code === 'string' ? { errorCode: row.error_code } : {}),
    ...(typeof row.model_instance_id === 'string' && typeof row.model_id === 'string'
      ? { target: { instanceId: row.model_instance_id, modelId: row.model_id } }
      : {}),
  }
}

function submittedRun(row: Row): Run {
  return { ...run(row), requestId: String(row.request_id) }
}

export class Store {
  private readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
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

  list(): Conversation[] {
    return this.db
      .prepare(
        `${selectConversations} ORDER BY pin_rank DESC, updated_at DESC, conversations.rowid DESC`,
      )
      .all()
      .map(conversation)
  }

  listProjects(): Project[] {
    return this.db
      .prepare('SELECT id, workspace_root FROM projects ORDER BY rowid DESC')
      .all()
      .map(({ id, workspace_root }) => ({ id: String(id), name: basename(String(workspace_root)) }))
  }

  createProject(workspaceRoot: string): string {
    const saved = this.db
      .prepare('SELECT id FROM projects WHERE workspace_root = ?')
      .get(workspaceRoot)
    if (saved) return String(saved.id)
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO projects (id, workspace_root) VALUES (?, ?)')
      .run(id, workspaceRoot)
    return id
  }

  projectRoot(projectId: string): string {
    const row = this.db.prepare('SELECT workspace_root FROM projects WHERE id = ?').get(projectId)
    if (!row) throw new ChatError('project_not_found', '项目不存在')
    return String(row.workspace_root)
  }

  create(selection: ModelRef | null = null, projectId: string | null = null): Conversation {
    return this.getConversation(this.insertConversation(selection, projectId))
  }

  private insertConversation(
    selection: ModelRef | null,
    projectId: string | null,
    firstRequestId: string | null = null,
  ): string {
    const id = randomUUID()
    const now = new Date().toISOString()
    // An empty stored title keeps the displayed placeholder distinct from a manual name.
    this.db
      .prepare(
        `INSERT INTO conversations (id, title, created_at, updated_at, model_selection, project_id, first_request_id)
          VALUES (?, '', ?, ?, ?, ?, ?)`,
      )
      .run(id, now, now, selection ? JSON.stringify(selection) : null, projectId, firstRequestId)
    return id
  }

  getConversation(id: string): Conversation {
    return conversation(this.conversationRow(id))
  }

  conversationForRun(id: string) {
    const row = this.conversationRow(id)
    return {
      conversation: conversation(row),
      workspaceRoot: typeof row.workspace_root === 'string' ? row.workspace_root : undefined,
    }
  }

  private conversationRow(id: string) {
    const row = this.db.prepare(`${selectConversations} WHERE conversations.id = ?`).get(id)
    if (!row) throw new ChatError('conversation_not_found', '会话不存在')
    return row
  }

  snapshot(id: string): ConversationSnapshot {
    const row = this.conversationRow(id)
    const latest = this.latestRunRow(id)
    const endings = new Map(
      this.db
        .prepare(
          "SELECT assistant_id, status FROM runs WHERE conversation_id = ? AND status IN ('cancelled', 'failed', 'interrupted') ORDER BY rowid",
        )
        .all(id)
        .map(({ assistant_id, status }) => [assistant_id, status]),
    )
    return {
      conversation: conversation(row),
      messages: this.db
        .prepare(`SELECT messages.*, (
          SELECT NULLIF(json_group_array(
            json_object('name', name, 'mimeType', mime_type, 'size', length(data)) ORDER BY position
          ), '[]')
          FROM message_attachments WHERE message_id = messages.id
        ) AS attachments FROM messages WHERE conversation_id = ? ORDER BY rowid`)
        .all(id)
        .map((row) => withFinishReason(message(row), endings.get(row.id))),
      run: latest ? run(latest) : null,
      sequence: Number(row.sequence),
    }
  }

  update(id: string, { title, pinned }: UpdateConversationRequest): Conversation {
    const updatedAt = title === undefined ? null : new Date().toISOString()
    const pin = pinned === undefined ? null : Number(pinned)
    this.db
      .prepare(
        `UPDATE conversations SET title = COALESCE(?, title),
           updated_at = COALESCE(?, updated_at),
           pin_rank = CASE ?
             WHEN 0 THEN NULL
             WHEN 1 THEN COALESCE(pin_rank, (SELECT COALESCE(MAX(pin_rank), 0) + 1 FROM conversations))
             ELSE pin_rank
           END
         WHERE id = ?`,
      )
      .run(title ?? null, updatedAt, pin, id)
    return this.getConversation(id)
  }

  movePinned(id: string, { targetId, position }: MovePinnedConversationRequest): Conversation[] {
    return this.transaction(() => {
      const pins = this.db
        .prepare(
          'SELECT id, pin_rank FROM conversations WHERE pin_rank IS NOT NULL ORDER BY pin_rank DESC',
        )
        .all()
        .map((row) => ({ id: String(row.id), rank: Number(row.pin_rank) }))
      const from = pins.findIndex((pin) => pin.id === id)
      const target = pins.findIndex((pin) => pin.id === targetId)
      if (from < 0 || target < 0)
        throw new ChatError('pin_order_conflict', '置顶列表已变化，请重新调整顺序。')

      const to = target - Number(from < target) + Number(position === 'after')
      if (from !== target && from !== to) {
        const update = this.db.prepare('UPDATE conversations SET pin_rank = ? WHERE id = ?')
        // Shift existing ranks in the affected range, including when unpinning left gaps.
        const step = Math.sign(to - from)
        for (let index = from; index !== to; index += step)
          update.run(pins[index]!.rank, pins[index + step]!.id)
        update.run(pins[to]!.rank, id)
      }
      return this.list()
    })
  }

  selectModel(id: string, selection: ModelRef): void {
    this.transaction(() => {
      const snapshot = this.snapshot(id)
      if (snapshot.conversation.binding || snapshot.messages.length)
        throw new ChatError('connection_changed', '该会话已使用模型，请新建会话后切换')
      this.db
        .prepare('UPDATE conversations SET model_selection = ? WHERE id = ?')
        .run(JSON.stringify(selection), id)
      this.bump(id)
    })
  }

  delete(id: string): void {
    this.getConversation(id)
    if (
      this.db
        .prepare(
          "SELECT id FROM runs WHERE conversation_id = ? AND status IN ('running', 'cancelling')",
        )
        .get(id)
    ) {
      throw new ChatError('conversation_busy', '请先停止当前任务，再删除会话')
    }
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
  }

  getRun(id: string): Run {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id)
    if (!row) throw new ChatError('run_not_found', '任务不存在')
    return run(row)
  }

  private latestRunRow(id: string) {
    return this.db
      .prepare('SELECT * FROM runs WHERE conversation_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(id)
  }

  private previousAttempt(id: string) {
    return this.db
      .prepare(
        `SELECT prior.id FROM runs AS source JOIN runs AS prior
         ON prior.assistant_id = source.assistant_id AND prior.rowid < source.rowid
         WHERE source.id = ? ORDER BY prior.rowid DESC LIMIT 1`,
      )
      .get(id)?.id
  }

  private promptForReply(id: string, assistantId: string) {
    const row = this.db
      .prepare(`SELECT id, content, created_at FROM messages
      WHERE conversation_id = ? AND role = 'user'
        AND rowid < (SELECT rowid FROM messages WHERE id = ?)
      ORDER BY rowid DESC LIMIT 1`)
      .get(id, assistantId)
    return (
      row && { id: String(row.id), message: String(row.content), createdAt: String(row.created_at) }
    )
  }

  private attachmentsFor(messageId?: string): EngineAttachment[] {
    if (messageId === undefined) return []
    return this.db
      .prepare(
        'SELECT name, mime_type, data FROM message_attachments WHERE message_id = ? ORDER BY position',
      )
      .all(messageId)
      .map(({ name, mime_type, data }) => ({
        name: String(name),
        mimeType: mime_type as EngineAttachment['mimeType'],
        data: data as Uint8Array,
      }))
  }

  private matchesAttachments(
    id: string,
    assistantId: string,
    requested: EngineAttachment[] = [],
  ): boolean {
    const saved = this.attachmentsFor(this.promptForReply(id, assistantId)?.id)
    return (
      saved.length === requested.length &&
      saved.every(({ name, mimeType, data }, index) => {
        const other = requested[index]!
        return (
          name === other.name &&
          mimeType === other.mimeType &&
          Buffer.compare(data, other.data) === 0
        )
      })
    )
  }

  private runForRequest(id: string, requestId: string) {
    return this.db
      .prepare('SELECT * FROM runs WHERE conversation_id = ? AND request_id = ?')
      .get(id, requestId)
  }

  private requestRow(id: string, request: RunSubmission): Row | undefined {
    const existing = this.runForRequest(id, request.requestId)
    if (!existing) return undefined
    const previous = this.previousAttempt(String(existing.id))
    const sameSubmission =
      'regenerateFrom' in request
        ? previous === request.regenerateFrom
        : previous === undefined &&
          existing.request_message === request.message &&
          this.matchesAttachments(id, String(existing.assistant_id), request.attachments)
    if (!sameSubmission) throw new ChatError('idempotency_conflict', '该 requestId 已用于其他提交')
    return existing
  }

  findRequest(id: string, request: RunSubmission): Run | null {
    const existing = this.requestRow(id, request)
    return existing ? run(existing) : null
  }

  private firstDraftRun(draftId: string) {
    const row = this.db
      .prepare(
        `SELECT runs.*, conversations.project_id, first_drafts.conversation_id AS draft_conversation_id
         FROM first_drafts LEFT JOIN conversations ON conversations.id = first_drafts.conversation_id
         LEFT JOIN runs ON runs.conversation_id = conversations.id
           AND runs.request_id = conversations.first_request_id
         WHERE first_drafts.draft_id = ?`,
      )
      .get(draftId)
    if (row?.draft_conversation_id === null)
      throw new ChatError('conversation_deleted', '会话已删除')
    return row
  }

  getDraftRun(draftId: string): Run {
    const row = this.firstDraftRun(draftId)
    if (!row) throw new ChatError('submission_not_found', '发送结果待确认')
    return submittedRun(row)
  }

  getSubmittedRun(id: string, requestId: string): Run {
    const row = this.runForRequest(id, requestId)
    if (row) return submittedRun(row)
    if (!this.db.prepare('SELECT 1 FROM conversations WHERE id = ?').get(id))
      throw new ChatError('conversation_deleted', '会话已删除')
    throw new ChatError('submission_not_found', '发送结果待确认')
  }

  findFirstRequest(request: StartConversationRunInput): Run | null {
    const draft = request.draftId ? this.firstDraftRun(request.draftId) : undefined
    if (draft) {
      if (draft.project_id !== (request.projectId ?? null))
        throw new ChatError('idempotency_conflict', '该草稿已用于其他项目')
      if (draft.request_id !== request.requestId) return submittedRun(draft)
    }
    const row = draft
      ? { id: draft.conversation_id, project_id: draft.project_id }
      : this.db
          .prepare('SELECT id, project_id FROM conversations WHERE first_request_id = ?')
          .get(request.requestId)
    if (!row) return null
    if (request.draftId && !draft)
      throw new ChatError('idempotency_conflict', '该 requestId 已用于其他草稿')
    const existing = this.findRequest(String(row.id), request)
    if (
      row.project_id !== (request.projectId ?? null) ||
      (existing?.target &&
        (existing.target.instanceId !== request.expectedTarget?.instanceId ||
          existing.target.modelId !== request.expectedTarget.modelId))
    )
      throw new ChatError('idempotency_conflict', '该 requestId 已用于其他提交')
    return existing && draft ? { ...existing, requestId: request.requestId } : existing
  }

  startFirst(request: StartConversationRunInput, target?: RunTarget) {
    return this.transaction(() => {
      const existing = this.findFirstRequest(request)
      if (existing) return { run: existing, created: false as const }
      const id = this.insertConversation(
        request.expectedTarget ?? null,
        request.projectId ?? null,
        request.requestId,
      )
      const started = this.startInTransaction(id, request, target)
      if (!request.draftId) return started
      this.db
        .prepare('INSERT INTO first_drafts (draft_id, conversation_id) VALUES (?, ?)')
        .run(request.draftId, id)
      return { ...started, run: { ...started.run, requestId: request.requestId } }
    })
  }

  start(id: string, request: RunSubmission, target?: RunTarget) {
    return this.transaction(() => this.startInTransaction(id, request, target))
  }

  private startInTransaction(id: string, request: RunSubmission, target?: RunTarget) {
    const connectionId = target?.instanceId ?? 'env'
    const existing = this.requestRow(id, request)
    if (existing) return { run: run(existing), created: false as const }
    const row = this.conversationRow(id)
    const saved = conversation(row)
    const latest = this.latestRunRow(id)
    if (latest?.status === 'running' || latest?.status === 'cancelling') {
      throw new ChatError('conversation_busy', '该会话已有任务正在运行')
    }
    const regenerate = 'regenerateFrom' in request
    if (
      regenerate &&
      (!latest || latest.id !== request.regenerateFrom || latest.status === 'interrupted')
    )
      throw new ChatError('reply_not_regenerable', '只能重新生成普通对话的最新回复')
    if (
      !saved.binding &&
      saved.selection &&
      target &&
      (saved.selection.instanceId !== target.instanceId ||
        saved.selection.modelId !== target.modelId)
    )
      throw new ChatError('connection_changed', '会话模型已改变，请重试发送')
    if (
      target &&
      (!request.expectedTarget ||
        request.expectedTarget.instanceId !== target.instanceId ||
        request.expectedTarget.modelId !== target.modelId)
    )
      throw new ChatError('connection_changed', '会话模型已改变，请刷新后重试发送')
    const recoverRunId =
      !regenerate &&
      latest &&
      latest.status !== 'completed' &&
      this.previousAttempt(String(latest.id))
        ? String(latest.id)
        : undefined
    const prompt =
      latest && (regenerate || recoverRunId)
        ? this.promptForReply(id, String(latest.assistant_id))
        : undefined
    const promptText = regenerate ? String(latest?.request_message) : request.message
    if (regenerate && prompt?.message !== promptText)
      throw new ChatError('reply_not_regenerable', '找不到该回复对应的原消息')
    const attachments = regenerate ? this.attachmentsFor(prompt?.id) : (request.attachments ?? [])
    const rewind =
      prompt && latest
        ? {
            replyId: String(latest.assistant_id),
            message: prompt.message,
            createdAt: prompt.createdAt,
            ...(recoverRunId ? { unlessRunId: recoverRunId } : {}),
          }
        : undefined
    if (attachments.length && saved.agent)
      throw new ChatError('attachment_unsupported', '项目 Agent 对话不支持附件')
    if (!target?.supportsImages && attachments.some(({ mimeType }) => mimeType !== 'text/plain'))
      throw new ChatError('attachment_unsupported', '当前模型不支持图片附件')
    const history = this.db
      .prepare(`SELECT role, content FROM messages
        WHERE conversation_id = $id AND status = 'complete'
          AND ($before IS NULL OR rowid < (SELECT rowid FROM messages WHERE id = $before))
        ORDER BY rowid`)
      .all({ $id: id, $before: regenerate ? (prompt?.id ?? null) : null })
      .map(({ role, content }) => ({ role: role as Message['role'], content: String(content) }))
    if (row.connection_id && row.connection_id !== connectionId)
      throw new ChatError('connection_changed', '该会话已绑定其他供应商实例，请新建会话')
    if (row.model_id && row.model_id !== target?.modelId)
      throw new ChatError('connection_changed', '该会话已绑定其他模型，请新建会话')
    const automaticTitle =
      row.title === '' && !latest
        ? (conversationTitle(promptText || attachments[0]?.name || '') ?? saved.title)
        : null
    this.db
      .prepare(
        'UPDATE conversations SET title = COALESCE(?, title), connection_id = ?, model_id = ?, model_selection = COALESCE(model_selection, ?) WHERE id = ?',
      )
      .run(
        automaticTitle,
        connectionId,
        target?.modelId ?? null,
        target ? JSON.stringify({ instanceId: target.instanceId, modelId: target.modelId }) : null,
        id,
      )
    const now = new Date().toISOString()
    const runId = randomUUID()
    const assistantId = regenerate ? String(latest?.assistant_id) : randomUUID()
    if (regenerate) {
      this.db
        .prepare("UPDATE messages SET content = '', status = 'streaming' WHERE id = ?")
        .run(assistantId)
    } else {
      const insert = this.db.prepare(
        'INSERT INTO messages (id, conversation_id, role, content, created_at, status) VALUES (?, ?, ?, ?, ?, ?)',
      )
      const promptId = randomUUID()
      insert.run(promptId, id, 'user', promptText, now, 'complete')
      if (attachments.length) {
        const attach = this.db.prepare(
          'INSERT INTO message_attachments (message_id, position, name, mime_type, data) VALUES (?, ?, ?, ?, ?)',
        )
        attachments.forEach(({ name, mimeType, data }, index) =>
          attach.run(promptId, index, name, mimeType, data),
        )
      }
      insert.run(assistantId, id, 'assistant', '', now, 'streaming')
    }
    this.db
      .prepare(
        'INSERT INTO runs (id, conversation_id, status, created_at, updated_at, error, request_id, request_message, assistant_id, model_instance_id, model_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        runId,
        id,
        'running',
        now,
        now,
        null,
        request.requestId,
        promptText,
        assistantId,
        target?.instanceId ?? null,
        target?.modelId ?? null,
      )
    this.bump(id)
    return {
      run: this.getRun(runId),
      created: true as const,
      assistantId,
      history,
      rewind,
      promptText,
      attachments,
    }
  }

  append(runId: string, delta: string): number {
    return this.transaction(() => {
      const item = this.getRun(runId)
      this.db
        .prepare(
          'UPDATE messages SET content = content || ? WHERE id = (SELECT assistant_id FROM runs WHERE id = ?)',
        )
        .run(delta, runId)
      return this.bump(item.conversationId)
    })
  }

  setRunStatus(id: string, status: RunStatus, error?: string): { run: Run; sequence: number } {
    return this.transaction(() => {
      const item = this.getRun(id)
      this.db
        .prepare('UPDATE runs SET status = ?, updated_at = ?, error = ? WHERE id = ?')
        .run(status, new Date().toISOString(), error ?? null, id)
      return { run: this.getRun(id), sequence: this.bump(item.conversationId) }
    })
  }

  saveToolSteps(runId: string, steps: NonNullable<Message['toolSteps']>): number {
    return this.transaction(() => {
      const item = this.getRun(runId)
      this.db
        .prepare(
          'UPDATE messages SET tool_steps = ? WHERE id = (SELECT assistant_id FROM runs WHERE id = ?)',
        )
        .run(JSON.stringify(steps), runId)
      return this.bump(item.conversationId)
    })
  }

  finalizeRun(
    runId: string,
    text: string | undefined,
    status: Exclude<RunStatus, 'running' | 'cancelling'>,
    error?: string,
    errorCode?: string,
    toolSteps?: Message['toolSteps'],
  ): { message: Message; run: Run; messageSequence: number; runSequence: number } {
    return this.transaction(() => {
      const item = this.getRun(runId)
      const finished = this.finishMessage(
        runId,
        text,
        status === 'completed' ? 'complete' : 'interrupted',
        toolSteps,
      )
      this.db
        .prepare(
          'UPDATE runs SET status = ?, updated_at = ?, error = ?, error_code = ? WHERE id = ?',
        )
        .run(status, new Date().toISOString(), error ?? null, errorCode ?? null, runId)
      const messageSequence = this.bump(item.conversationId)
      const runSequence = this.bump(item.conversationId)
      return {
        message: withFinishReason(finished, status),
        run: this.getRun(runId),
        messageSequence,
        runSequence,
      }
    })
  }

  private finishMessage(
    runId: string,
    text: string | undefined,
    status: 'complete' | 'interrupted',
    steps?: Message['toolSteps'],
  ): Message {
    const row = this.db
      .prepare('SELECT * FROM messages WHERE id = (SELECT assistant_id FROM runs WHERE id = ?)')
      .get(runId)
    if (!row) throw new Error('Missing assistant message')
    const current = message(row)
    const toolSteps = (steps ?? current.toolSteps)?.map((step) => {
      if (
        step.status === 'running' ||
        step.status === 'waiting_approval' ||
        step.status === 'applying'
      ) {
        const { approval: _approval, ...details } = step
        const action =
          step.tool === 'run_command' ? '命令' : step.tool === 'delete_file' ? '删除' : '写入'
        return {
          ...details,
          status: 'interrupted' as const,
          ...(step.status === 'applying' ? { summary: action + '结果待核对' } : {}),
        }
      }
      return step
    })
    const content = text ?? current.content
    this.db
      .prepare('UPDATE messages SET content = ?, status = ?, tool_steps = ? WHERE id = ?')
      .run(content, status, toolSteps ? JSON.stringify(toolSteps) : null, current.id)
    return { ...current, content, status, ...(toolSteps ? { toolSteps } : {}) }
  }

  private bump(id: string): number {
    this.db
      .prepare('UPDATE conversations SET sequence = sequence + 1, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id)
    const row = this.db.prepare('SELECT sequence FROM conversations WHERE id = ?').get(id)
    return Number(row?.sequence ?? 0)
  }

  interruptActive(): void {
    this.transaction(() => {
      const rows = this.db
        .prepare("SELECT * FROM runs WHERE status IN ('running', 'cancelling')")
        .all()
      for (const row of rows) {
        const item = run(row)
        this.db
          .prepare("UPDATE runs SET status = 'interrupted', updated_at = ?, error = ? WHERE id = ?")
          .run(new Date().toISOString(), '服务已停止，任务没有自动重放', item.id)
        this.finishMessage(item.id, undefined, 'interrupted')
        this.bump(item.conversationId)
      }
    })
  }

  close(): void {
    this.db.close()
  }
}
