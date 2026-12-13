import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  BUILTIN_PI_AGENT_ID,
  DEFAULT_EXECUTION_MODE,
  effectiveExecutionMode,
  isAgentId,
  isExecutionMode,
  parseAgentId,
  type AgentId,
  type EngineAttachment,
  type EngineCapabilities,
} from '@ashore/agent-runtime'
import type {
  Conversation,
  ExecutionMode,
  Message,
  ProcessNoteEntry,
  ProcessSteerEntry,
  Run,
  RunStatus,
  ThinkingLevel,
} from '../../contracts/index.ts'
import type { ModelRef } from '../../models/index.ts'
import { ChatError } from '../errors.ts'
import type { RunSubmission, StartConversationRunInput } from '../run-input.ts'
import { conversationTitle } from '../title.ts'
import { conversationRow, insertConversation, latestRunRow } from './conversations.ts'
import {
  hydrateProcess,
  mapConversation,
  mapMessage,
  mapRun,
  mapSubmittedRun,
  parseStoredIdList,
  parseStoredProcess,
  sameIdList,
  serializeIdList,
  withFinishReason,
  type Row,
  type StoreContext,
  type StoredProcessEntry,
} from './mappers.ts'

export type RunTarget = ModelRef & { supportsImages?: boolean; thinkingLevel?: ThinkingLevel }
export type WorkspaceCapabilityFlags = Pick<EngineCapabilities, 'editFiles' | 'runCommands'>

export type StartedRun = {
  run: Run
  created: true
  assistantId: string
  agentId: AgentId
  engineKind: 'pi' | 'acp'
  acp?: { profileId: string; externalSessionId?: string; sessionOptions?: Record<string, string> }
  expectExistingContext: boolean
  executionMode?: ExecutionMode
  mcpServerIds: string[]
  rewind:
    | {
        replyId: string
        message: string
        createdAt: string
        unlessRunId?: string
      }
    | undefined
  promptText: string
  attachments: EngineAttachment[]
}

export type StartRunResult = StartedRun | { run: Run; created: false }

export function getRun(db: DatabaseSync, id: string): Run {
  const row = db.prepare('SELECT * FROM runs WHERE id = ?').get(id)
  if (!row) throw new ChatError('run_not_found', '任务不存在')
  return mapRun(row)
}

function previousAttempt(db: DatabaseSync, id: string) {
  return db
    .prepare(
      `SELECT prior.id FROM runs AS source JOIN runs AS prior
       ON prior.assistant_id = source.assistant_id AND prior.rowid < source.rowid
       WHERE source.id = ? ORDER BY prior.rowid DESC LIMIT 1`,
    )
    .get(id)?.id
}

function promptForReply(db: DatabaseSync, id: string, assistantId: string) {
  const row = db
    .prepare(`SELECT id, content, created_at FROM messages
    WHERE conversation_id = ? AND role = 'user'
      AND rowid < (SELECT rowid FROM messages WHERE id = ?)
    ORDER BY rowid DESC LIMIT 1`)
    .get(id, assistantId)
  return (
    row && { id: String(row.id), message: String(row.content), createdAt: String(row.created_at) }
  )
}

function attachmentsFor(db: DatabaseSync, messageId?: string): EngineAttachment[] {
  if (messageId === undefined) return []
  return db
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

function matchesAttachments(
  db: DatabaseSync,
  id: string,
  assistantId: string,
  requested: EngineAttachment[] = [],
): boolean {
  const saved = attachmentsFor(db, promptForReply(db, id, assistantId)?.id)
  return (
    saved.length === requested.length &&
    saved.every(({ name, mimeType, data }, index) => {
      const other = requested[index]!
      return (
        name === other.name && mimeType === other.mimeType && Buffer.compare(data, other.data) === 0
      )
    })
  )
}

function runForRequest(db: DatabaseSync, id: string, requestId: string) {
  return db
    .prepare('SELECT * FROM runs WHERE conversation_id = ? AND request_id = ?')
    .get(id, requestId)
}

function requestRow(db: DatabaseSync, id: string, request: RunSubmission): Row | undefined {
  const existing = runForRequest(db, id, request.requestId)
  if (!existing) return undefined
  const previous = previousAttempt(db, String(existing.id))
  const sameSubmission =
    'regenerateFrom' in request
      ? previous === request.regenerateFrom
      : previous === undefined &&
        existing.request_message === request.message &&
        matchesAttachments(db, id, String(existing.assistant_id), request.attachments)
  if (!sameSubmission) throw new ChatError('idempotency_conflict', '该 requestId 已用于其他提交')
  return existing
}

export function findRequest(db: DatabaseSync, id: string, request: RunSubmission): Run | null {
  const existing = requestRow(db, id, request)
  return existing ? mapRun(existing) : null
}

function firstDraftRun(db: DatabaseSync, draftId: string) {
  const row = db
    .prepare(
      `SELECT runs.*, conversations.project_id,
         conversations.execution_mode AS conversation_execution_mode,
         conversations.mcp_server_ids AS conversation_mcp_server_ids,
         conversations.agent_id AS conversation_agent_id,
         first_drafts.conversation_id AS draft_conversation_id
       FROM first_drafts LEFT JOIN conversations ON conversations.id = first_drafts.conversation_id
       LEFT JOIN runs ON runs.conversation_id = conversations.id
         AND runs.request_id = conversations.first_request_id
       WHERE first_drafts.draft_id = ?`,
    )
    .get(draftId)
  if (row?.draft_conversation_id === null) throw new ChatError('conversation_deleted', '会话已删除')
  return row
}

export function getDraftRun(db: DatabaseSync, draftId: string): Run {
  const row = firstDraftRun(db, draftId)
  if (!row) throw new ChatError('submission_not_found', '发送结果待确认')
  return mapSubmittedRun(row)
}

export function getSubmittedRun(db: DatabaseSync, id: string, requestId: string): Run {
  const row = runForRequest(db, id, requestId)
  if (row) return mapSubmittedRun(row)
  if (!db.prepare('SELECT 1 FROM conversations WHERE id = ?').get(id))
    throw new ChatError('conversation_deleted', '会话已删除')
  throw new ChatError('submission_not_found', '发送结果待确认')
}

export function findFirstRequest(db: DatabaseSync, request: StartConversationRunInput): Run | null {
  const draft = request.draftId ? firstDraftRun(db, request.draftId) : undefined
  if (draft) {
    if (draft.project_id !== (request.projectId ?? null))
      throw new ChatError('idempotency_conflict', '该草稿已用于其他项目')
    if (draft.request_id !== request.requestId) return mapSubmittedRun(draft)
  }
  const row = draft
    ? {
        id: draft.conversation_id,
        project_id: draft.project_id,
        execution_mode: draft.conversation_execution_mode,
        mcp_server_ids: draft.conversation_mcp_server_ids,
        agent_id: draft.conversation_agent_id,
      }
    : db
        .prepare(
          'SELECT id, project_id, execution_mode, mcp_server_ids, agent_id FROM conversations WHERE first_request_id = ?',
        )
        .get(request.requestId)
  if (!row) return null
  if (request.draftId && !draft)
    throw new ChatError('idempotency_conflict', '该 requestId 已用于其他草稿')
  const existing = findRequest(db, String(row.id), request)
  const savedMode =
    typeof row.execution_mode === 'string' && isExecutionMode(row.execution_mode)
      ? row.execution_mode
      : DEFAULT_EXECUTION_MODE
  const savedMcpServerIds = parseStoredIdList(row.mcp_server_ids)
  const savedAgentId = isAgentId(row.agent_id) ? row.agent_id : BUILTIN_PI_AGENT_ID
  const requestedAgentId = request.agentId ?? BUILTIN_PI_AGENT_ID
  if (
    row.project_id !== (request.projectId ?? null) ||
    savedAgentId !== requestedAgentId ||
    (request.projectId &&
      request.executionMode !== undefined &&
      request.executionMode !== savedMode) ||
    (request.mcpServerIds !== undefined && !sameIdList(savedMcpServerIds, request.mcpServerIds)) ||
    (existing?.target &&
      (existing.target.instanceId !== request.expectedTarget?.instanceId ||
        existing.target.modelId !== request.expectedTarget.modelId))
  )
    throw new ChatError('idempotency_conflict', '该 requestId 已用于其他提交')
  return existing && draft ? { ...existing, requestId: request.requestId } : existing
}

export function startFirstRun(
  ctx: StoreContext,
  request: StartConversationRunInput,
  target?: RunTarget,
  executionMode?: ExecutionMode,
  capabilities?: WorkspaceCapabilityFlags,
  mcpServerIds?: readonly string[],
): StartRunResult {
  return ctx.transaction(() => {
    const existing = findFirstRequest(ctx.db, request)
    if (existing) return { run: existing, created: false as const }
    const agentId = (request.agentId ?? BUILTIN_PI_AGENT_ID) as AgentId
    const isAcp = parseAgentId(agentId).kind === 'acp'
    const id = insertConversation(
      ctx.db,
      isAcp ? null : (request.expectedTarget ?? null),
      request.projectId ?? null,
      request.requestId,
      request.projectId ? (executionMode ?? request.executionMode ?? DEFAULT_EXECUTION_MODE) : null,
      mcpServerIds ?? request.mcpServerIds ?? null,
      agentId,
      isAcp ? (request.sessionOptions ?? null) : null,
    )
    const started = startInTransaction(ctx, id, request, target, capabilities)
    if (!request.draftId) return started
    ctx.db
      .prepare('INSERT INTO first_drafts (draft_id, conversation_id) VALUES (?, ?)')
      .run(request.draftId, id)
    return { ...started, run: { ...started.run, requestId: request.requestId } }
  })
}

export function startRun(
  ctx: StoreContext,
  id: string,
  request: RunSubmission,
  target?: RunTarget,
  capabilities?: WorkspaceCapabilityFlags,
): StartRunResult {
  return ctx.transaction(() => startInTransaction(ctx, id, request, target, capabilities))
}

function assertRunTargetMatches(
  saved: Pick<Conversation, 'binding' | 'selection' | 'agentId'>,
  request: RunSubmission,
  target?: RunTarget,
): void {
  if (parseAgentId(saved.agentId).kind === 'acp') {
    if (request.expectedTarget) {
      throw new ChatError('invalid_request', 'ACP 代理会话不支持指定内置模型目标')
    }
    return
  }
  if (
    !saved.binding &&
    saved.selection &&
    target &&
    (saved.selection.instanceId !== target.instanceId || saved.selection.modelId !== target.modelId)
  )
    throw new ChatError('connection_changed', '会话模型已改变，请重试发送')
  if (
    target &&
    (!request.expectedTarget ||
      request.expectedTarget.instanceId !== target.instanceId ||
      request.expectedTarget.modelId !== target.modelId)
  )
    throw new ChatError('connection_changed', '会话模型已改变，请刷新后重试发送')
}

function assertAttachmentsSupported(
  conversation: Pick<Conversation, 'agent' | 'agentId'>,
  attachments: readonly EngineAttachment[],
  target?: RunTarget,
): void {
  if (parseAgentId(conversation.agentId).kind === 'acp') return
  if (attachments.length && conversation.agent)
    throw new ChatError('attachment_unsupported', '项目 Agent 对话不支持附件')
  if (!target?.supportsImages && attachments.some(({ mimeType }) => mimeType !== 'text/plain'))
    throw new ChatError('attachment_unsupported', '当前模型不支持图片附件')
}

function resolveEffectiveMode(
  agent: Conversation['agent'],
  capabilities?: WorkspaceCapabilityFlags,
): ExecutionMode | undefined {
  if (!agent) return undefined
  return capabilities
    ? effectiveExecutionMode(agent.executionMode, capabilities)
    : (agent.executionMode ?? DEFAULT_EXECUTION_MODE)
}

function assertExecutionModeMatches(
  agent: Conversation['agent'],
  request: RunSubmission,
  effectiveMode: ExecutionMode | undefined,
): void {
  if (!('expectedExecutionMode' in request) || request.expectedExecutionMode === undefined) return
  if (!agent) throw new ChatError('execution_mode_unsupported', '仅项目会话支持设置执行权限')
  if (effectiveMode !== undefined && request.expectedExecutionMode !== effectiveMode)
    throw new ChatError('execution_mode_changed', '会话执行权限已变更，请刷新后重试发送')
}

function assertMcpSelectionMatches(
  saved: readonly string[] | undefined,
  request: RunSubmission,
): void {
  if (!('expectedMcpServerIds' in request) || request.expectedMcpServerIds === undefined) return
  if (!sameIdList(saved, request.expectedMcpServerIds))
    throw new ChatError('mcp_selection_changed', '会话 MCP 配置已变更，请刷新后重试发送')
}

export function validateRunSubmission(
  conversation: Conversation,
  request: RunSubmission,
  target?: RunTarget,
  capabilities?: WorkspaceCapabilityFlags,
): void {
  assertRunTargetMatches(conversation, request, target)
  assertExecutionModeMatches(
    conversation.agent,
    request,
    resolveEffectiveMode(conversation.agent, capabilities),
  )
  assertMcpSelectionMatches(conversation.mcpServerIds, request)
  assertAttachmentsSupported(
    conversation,
    'regenerateFrom' in request ? [] : (request.attachments ?? []),
    target,
  )
}

function resolveSubmissionPrompt(
  db: DatabaseSync,
  id: string,
  request: RunSubmission,
  latest: Row | undefined,
) {
  const regenerate = 'regenerateFrom' in request
  const recoverRunId =
    !regenerate && latest && latest.status !== 'completed' && previousAttempt(db, String(latest.id))
      ? String(latest.id)
      : undefined
  const prompt =
    latest && (regenerate || recoverRunId)
      ? promptForReply(db, id, String(latest.assistant_id))
      : undefined
  const promptText = regenerate ? String(latest?.request_message) : request.message
  if (regenerate && prompt?.message !== promptText)
    throw new ChatError('reply_not_regenerable', '找不到该回复对应的原消息')
  const attachments = regenerate ? attachmentsFor(db, prompt?.id) : (request.attachments ?? [])
  const rewind =
    prompt && latest
      ? {
          replyId: String(latest.assistant_id),
          message: prompt.message,
          createdAt: prompt.createdAt,
          ...(recoverRunId ? { unlessRunId: recoverRunId } : {}),
        }
      : undefined
  return { prompt, promptText, attachments, rewind }
}

function startInTransaction(
  ctx: StoreContext,
  id: string,
  request: RunSubmission,
  target?: RunTarget,
  capabilities?: WorkspaceCapabilityFlags,
): StartRunResult {
  const { db } = ctx
  const connectionId = target?.instanceId ?? 'env'
  const existing = requestRow(db, id, request)
  if (existing) return { run: mapRun(existing), created: false as const }
  const row = conversationRow(db, id)
  const saved = mapConversation(row)
  const latest = latestRunRow(db, id)
  if (latest?.status === 'running' || latest?.status === 'cancelling') {
    throw new ChatError('conversation_busy', '该会话已有任务正在运行')
  }
  const regenerate = 'regenerateFrom' in request
  if (
    regenerate &&
    (!latest || latest.id !== request.regenerateFrom || latest.status === 'interrupted')
  )
    throw new ChatError('reply_not_regenerable', '只能重新生成普通对话的最新回复')
  if (regenerate && latest) {
    const assistant = db
      .prepare('SELECT tool_steps FROM messages WHERE id = ?')
      .get(String(latest.assistant_id))
    if (typeof assistant?.tool_steps === 'string' && assistant.tool_steps !== '[]') {
      throw new ChatError('reply_not_regenerable', '包含工具调用的回复不支持重新生成')
    }
  }
  const agentId = (saved.agentId ?? BUILTIN_PI_AGENT_ID) as AgentId
  const parsedAgent = parseAgentId(agentId)
  const isAcp = parsedAgent.kind === 'acp'
  if (regenerate && isAcp)
    throw new ChatError('reply_not_regenerable', '只能重新生成普通对话的最新回复')
  assertRunTargetMatches(saved, request, target)
  const executionMode = resolveEffectiveMode(saved.agent, capabilities)
  assertExecutionModeMatches(saved.agent, request, executionMode)
  assertMcpSelectionMatches(saved.mcpServerIds, request)
  const { prompt, promptText, attachments, rewind } = resolveSubmissionPrompt(
    db,
    id,
    request,
    latest,
  )
  assertAttachmentsSupported(saved, attachments, target)
  const prior = db
    .prepare(`SELECT 1 FROM messages
      WHERE conversation_id = $id AND status = 'complete'
        AND ($before IS NULL OR rowid < (SELECT rowid FROM messages WHERE id = $before))
      LIMIT 1`)
    .get({ $id: id, $before: regenerate ? (prompt?.id ?? null) : null })
  const expectExistingContext = Boolean(prior)
  const automaticTitle =
    row.title === '' && !latest
      ? (conversationTitle(promptText || attachments[0]?.name || '') ?? saved.title)
      : null
  if (isAcp) {
    if (automaticTitle !== null) {
      db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(automaticTitle, id)
    }
  } else {
    if (row.connection_id && row.connection_id !== connectionId)
      throw new ChatError('connection_changed', '该会话已绑定其他供应商实例，请新建会话')
    if (row.model_id && row.model_id !== target?.modelId)
      throw new ChatError('connection_changed', '该会话已绑定其他模型，请新建会话')
    db.prepare(
      'UPDATE conversations SET title = COALESCE(?, title), connection_id = ?, model_id = ?, model_selection = COALESCE(model_selection, ?) WHERE id = ?',
    ).run(
      automaticTitle,
      connectionId,
      target?.modelId ?? null,
      target ? JSON.stringify({ instanceId: target.instanceId, modelId: target.modelId }) : null,
      id,
    )
  }
  const now = new Date().toISOString()
  const runId = randomUUID()
  const assistantId = regenerate ? String(latest?.assistant_id) : randomUUID()
  if (regenerate) {
    db.prepare(
      "UPDATE messages SET content = '', thinking = NULL, tool_steps = NULL, process = NULL, status = 'streaming' WHERE id = ?",
    ).run(assistantId)
  } else {
    const insert = db.prepare(
      'INSERT INTO messages (id, conversation_id, role, content, created_at, status) VALUES (?, ?, ?, ?, ?, ?)',
    )
    const promptId = randomUUID()
    insert.run(promptId, id, 'user', promptText, now, 'complete')
    if (attachments.length) {
      const attach = db.prepare(
        'INSERT INTO message_attachments (message_id, position, name, mime_type, data) VALUES (?, ?, ?, ?, ?)',
      )
      attachments.forEach(({ name, mimeType, data }, index) =>
        attach.run(promptId, index, name, mimeType, data),
      )
    }
    insert.run(assistantId, id, 'assistant', '', now, 'streaming')
  }
  const mcpServerIds = saved.mcpServerIds ?? []
  const engineKind = parsedAgent.kind
  db.prepare(
    'INSERT INTO runs (id, conversation_id, status, created_at, updated_at, error, request_id, request_message, assistant_id, model_instance_id, model_id, thinking_level, execution_mode, mcp_server_ids, agent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    runId,
    id,
    'running',
    now,
    now,
    null,
    request.requestId,
    promptText,
    assistantId,
    isAcp ? null : (target?.instanceId ?? null),
    isAcp ? null : (target?.modelId ?? null),
    isAcp ? null : (target?.thinkingLevel ?? null),
    executionMode ?? null,
    serializeIdList(mcpServerIds),
    agentId,
  )
  ctx.bump(id)
  return {
    run: getRun(db, runId),
    created: true as const,
    assistantId,
    agentId,
    engineKind,
    ...(parsedAgent.kind === 'acp'
      ? {
          acp: {
            profileId: parsedAgent.profileId,
            ...(saved.externalSessionId ? { externalSessionId: saved.externalSessionId } : {}),
            ...(saved.sessionOptions ? { sessionOptions: saved.sessionOptions } : {}),
          },
        }
      : {}),
    expectExistingContext,
    ...(executionMode ? { executionMode } : {}),
    mcpServerIds,
    rewind,
    promptText,
    attachments,
  }
}

const MAX_PROCESS_ENTRIES = 800

function settleActiveThinking(entries: StoredProcessEntry[], nowMs = Date.now()): boolean {
  let changed = false
  for (const entry of entries) {
    if (entry.kind !== 'thinking' || !entry.active) continue
    delete entry.active
    if (entry.durationMs === undefined && entry.startedAt) {
      const started = Date.parse(entry.startedAt)
      if (Number.isFinite(started)) entry.durationMs = Math.max(0, Math.round(nowMs - started))
    }
    changed = true
  }
  return changed
}

function assistantRowForRun(db: DatabaseSync, runId: string): Row | undefined {
  return db
    .prepare(
      'SELECT id, thinking, process FROM messages WHERE id = (SELECT assistant_id FROM runs WHERE id = ?)',
    )
    .get(runId)
}

function appendMissingToolEntries(entries: StoredProcessEntry[], stepCount: number): boolean {
  const existingSteps = new Set(
    entries.filter((entry) => entry.kind === 'tool').map((entry) => entry.stepIndex),
  )
  let added = false
  for (let index = 0; index < stepCount; index++) {
    if (existingSteps.has(index) || entries.length >= MAX_PROCESS_ENTRIES) continue
    entries.push({ kind: 'tool', stepIndex: index })
    added = true
  }
  return added
}

function withAssistantRun(
  ctx: StoreContext,
  runId: string,
  operation: (row: Row, conversationId: string, entries: StoredProcessEntry[]) => void,
): number {
  return ctx.transaction(() => {
    const item = getRun(ctx.db, runId)
    const row = assistantRowForRun(ctx.db, runId)
    if (!row) throw new Error('Missing assistant message')
    operation(row, item.conversationId, parseStoredProcess(row.process))
    return ctx.bump(item.conversationId)
  })
}

export function appendRunDelta(ctx: StoreContext, runId: string, delta: string): number {
  return withAssistantRun(ctx, runId, (row, _conversationId, entries) => {
    if (settleActiveThinking(entries)) {
      ctx.db
        .prepare('UPDATE messages SET content = content || ?, process = ? WHERE id = ?')
        .run(delta, JSON.stringify(entries), String(row.id))
      return
    }
    ctx.db
      .prepare('UPDATE messages SET content = content || ? WHERE id = ?')
      .run(delta, String(row.id))
  })
}

export function appendRunThinkingDelta(
  ctx: StoreContext,
  runId: string,
  delta: string,
  meta?: { entryId?: string; startedAt?: string },
): number {
  return withAssistantRun(ctx, runId, (row, _conversationId, entries) => {
    if (!meta?.entryId) {
      ctx.db
        .prepare("UPDATE messages SET thinking = COALESCE(thinking, '') || ? WHERE id = ?")
        .run(delta, String(row.id))
      return
    }
    const currentThinking = typeof row.thinking === 'string' ? row.thinking : ''
    const existing = entries.find(
      (entry): entry is Extract<StoredProcessEntry, { kind: 'thinking' }> =>
        entry.kind === 'thinking' && entry.id === meta.entryId,
    )
    let appended = delta
    if (existing) {
      existing.end = currentThinking.length + delta.length
      existing.active = true
      delete existing.durationMs
    } else {
      settleActiveThinking(entries)
      const separator = currentThinking.length > 0 ? '\n\n' : ''
      appended = separator + delta
      if (entries.length < MAX_PROCESS_ENTRIES) {
        const start = currentThinking.length + separator.length
        entries.push({
          kind: 'thinking',
          id: meta.entryId,
          start,
          end: start + delta.length,
          ...(meta.startedAt ? { startedAt: meta.startedAt } : {}),
          active: true,
        })
      }
    }
    ctx.db
      .prepare(
        "UPDATE messages SET thinking = COALESCE(thinking, '') || ?, process = ? WHERE id = ?",
      )
      .run(appended, JSON.stringify(entries), String(row.id))
  })
}

export function appendRunProcessNote(
  ctx: StoreContext,
  runId: string,
  note: ProcessNoteEntry,
): number {
  return withAssistantRun(ctx, runId, (row, _conversationId, entries) => {
    settleActiveThinking(entries)
    const duplicate = entries.some((entry) => entry.kind === 'note' && entry.id === note.id)
    if (!duplicate && entries.length < MAX_PROCESS_ENTRIES) entries.push(note)
    ctx.db
      .prepare('UPDATE messages SET process = ? WHERE id = ?')
      .run(JSON.stringify(entries), String(row.id))
  })
}

export function appendRunProcessSteer(
  ctx: StoreContext,
  runId: string,
  steer: ProcessSteerEntry,
): number {
  return withAssistantRun(ctx, runId, (row, _conversationId, entries) => {
    settleActiveThinking(entries)
    const duplicate = entries.some((entry) => entry.kind === 'steer' && entry.id === steer.id)
    if (!duplicate && entries.length < MAX_PROCESS_ENTRIES) entries.push(steer)
    ctx.db
      .prepare('UPDATE messages SET process = ? WHERE id = ?')
      .run(JSON.stringify(entries), String(row.id))
  })
}

export function setRunStatus(
  ctx: StoreContext,
  id: string,
  status: RunStatus,
  error?: string,
): { run: Run; sequence: number } {
  return ctx.transaction(() => {
    const item = getRun(ctx.db, id)
    ctx.db
      .prepare('UPDATE runs SET status = ?, updated_at = ?, error = ? WHERE id = ?')
      .run(status, new Date().toISOString(), error ?? null, id)
    return { run: getRun(ctx.db, id), sequence: ctx.bump(item.conversationId) }
  })
}

export function saveRunToolSteps(
  ctx: StoreContext,
  runId: string,
  steps: NonNullable<Message['toolSteps']>,
): number {
  return withAssistantRun(ctx, runId, (row, _conversationId, entries) => {
    const thinkingSettled = settleActiveThinking(entries)
    const addedStep = appendMissingToolEntries(entries, steps.length)
    if (thinkingSettled || addedStep) {
      ctx.db
        .prepare('UPDATE messages SET tool_steps = ?, process = ? WHERE id = ?')
        .run(JSON.stringify(steps), JSON.stringify(entries), String(row.id))
    } else {
      ctx.db
        .prepare('UPDATE messages SET tool_steps = ? WHERE id = ?')
        .run(JSON.stringify(steps), String(row.id))
    }
  })
}

function finishMessage(
  db: DatabaseSync,
  runId: string,
  text: string | undefined,
  status: 'complete' | 'interrupted',
  steps?: Message['toolSteps'],
  thinking?: string,
  superseded = false,
): Message {
  const row = db
    .prepare('SELECT * FROM messages WHERE id = (SELECT assistant_id FROM runs WHERE id = ?)')
    .get(runId)
  if (!row) throw new Error('Missing assistant message')
  const { thinking: savedThinking, process: _savedProcess, ...current } = mapMessage(row)
  const storedProcess = parseStoredProcess(row.process)
  settleActiveThinking(storedProcess)
  const toolSteps = (steps ?? current.toolSteps)?.map((step) => {
    if (
      step.status === 'running' ||
      step.status === 'waiting_approval' ||
      step.status === 'applying'
    ) {
      const { approval, ...details } = step
      const command =
        details.command ??
        (approval && 'program' in approval
          ? {
              program: approval.program,
              args: approval.args,
              ...(approval.via ? { via: approval.via } : {}),
            }
          : undefined)
      const mcp = details.mcp ?? (approval && 'mcp' in approval ? approval.mcp : undefined)
      const acp = details.acp ?? (approval && 'acp' in approval ? approval.acp : undefined)
      if (step.status === 'waiting_approval' && superseded) {
        return {
          ...details,
          ...(command ? { command } : {}),
          ...(mcp ? { mcp } : {}),
          ...(acp ? { acp } : {}),
          status: 'superseded' as const,
        }
      }
      const action =
        step.tool === 'run_command'
          ? '命令'
          : step.tool === 'mcp_tool'
            ? '工具调用'
            : step.tool === 'acp_tool'
              ? '代理工具调用'
              : step.tool === 'delete_file'
                ? '删除'
                : '写入'
      return {
        ...details,
        ...(command ? { command } : {}),
        ...(mcp ? { mcp } : {}),
        ...(acp ? { acp } : {}),
        status: 'interrupted' as const,
        ...(step.status === 'applying' ? { summary: action + '结果待核对' } : {}),
      }
    }
    return step
  })
  const content = text ?? current.content
  const resolvedThinking = thinking !== undefined ? thinking : savedThinking
  const finalThinking = resolvedThinking ? resolvedThinking : undefined
  if (
    storedProcess.length &&
    finalThinking &&
    !storedProcess.some((entry) => entry.kind === 'thinking')
  ) {
    storedProcess.unshift({ kind: 'thinking', id: 't-1', start: 0, end: finalThinking.length })
  }
  if (storedProcess.length && toolSteps?.length) {
    appendMissingToolEntries(storedProcess, toolSteps.length)
  }
  const finalProcess = hydrateProcess(storedProcess, finalThinking ?? '')
  db.prepare(
    'UPDATE messages SET content = ?, thinking = ?, status = ?, tool_steps = ?, process = ? WHERE id = ?',
  ).run(
    content,
    finalThinking ?? null,
    status,
    toolSteps ? JSON.stringify(toolSteps) : null,
    storedProcess.length ? JSON.stringify(storedProcess) : null,
    current.id,
  )
  return {
    ...current,
    content,
    ...(finalThinking ? { thinking: finalThinking } : {}),
    status,
    ...(toolSteps ? { toolSteps } : {}),
    ...(finalProcess ? { process: finalProcess } : {}),
  }
}

export function finalizeRun(
  ctx: StoreContext,
  runId: string,
  text: string | undefined,
  status: Exclude<RunStatus, 'running' | 'cancelling'>,
  error?: string,
  errorCode?: string,
  toolSteps?: Message['toolSteps'],
  thinking?: string,
  superseded = false,
): { message: Message; run: Run; messageSequence: number; runSequence: number } {
  return ctx.transaction(() => {
    const item = getRun(ctx.db, runId)
    const finished = finishMessage(
      ctx.db,
      runId,
      text,
      status === 'completed' ? 'complete' : 'interrupted',
      toolSteps,
      thinking,
      superseded,
    )
    ctx.db
      .prepare(
        'UPDATE runs SET status = ?, updated_at = ?, error = ?, error_code = ?, superseded_by_run_id = CASE WHEN ? THEN COALESCE(superseded_by_run_id, ?) ELSE superseded_by_run_id END WHERE id = ?',
      )
      .run(
        status,
        new Date().toISOString(),
        error ?? null,
        errorCode ?? null,
        Number(superseded && status === 'cancelled'),
        'steered',
        runId,
      )
    const messageSequence = ctx.bump(item.conversationId)
    const runSequence = ctx.bump(item.conversationId)
    return {
      message: withFinishReason(finished, status, superseded && status === 'cancelled'),
      run: getRun(ctx.db, runId),
      messageSequence,
      runSequence,
    }
  })
}

export function interruptActiveRuns(ctx: StoreContext): void {
  ctx.transaction(() => {
    const rows = ctx.db
      .prepare("SELECT * FROM runs WHERE status IN ('running', 'cancelling')")
      .all()
    for (const row of rows) {
      const item = mapRun(row)
      ctx.db
        .prepare("UPDATE runs SET status = 'interrupted', updated_at = ?, error = ? WHERE id = ?")
        .run(new Date().toISOString(), '服务已停止，任务没有自动重放', item.id)
      finishMessage(ctx.db, item.id, undefined, 'interrupted')
      ctx.bump(item.conversationId)
    }
  })
}
