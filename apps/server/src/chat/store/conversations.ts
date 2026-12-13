import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  Conversation,
  ConversationSnapshot,
  ExecutionMode,
  MovePinnedConversationRequest,
  UpdateConversationRequest,
} from '../../contracts/index.ts'
import type { ModelRef } from '../../models/index.ts'
import { ChatError } from '../errors.ts'
import {
  mapConversation,
  mapMessage,
  mapRun,
  SELECT_CONVERSATIONS,
  serializeIdList,
  withFinishReason,
  type Row,
  type StoreContext,
} from './mappers.ts'

export function listConversations(db: DatabaseSync): Conversation[] {
  return db
    .prepare(
      `${SELECT_CONVERSATIONS} ORDER BY pin_rank DESC, updated_at DESC, conversations.rowid DESC`,
    )
    .all()
    .map(mapConversation)
}

export function insertConversation(
  db: DatabaseSync,
  selection: ModelRef | null,
  projectId: string | null,
  firstRequestId: string | null = null,
  executionMode: ExecutionMode | null = null,
  mcpServerIds: readonly string[] | null = null,
): string {
  const id = randomUUID()
  const now = new Date().toISOString()
  // An empty stored title keeps the displayed placeholder distinct from a manual name.
  db.prepare(
    `INSERT INTO conversations (id, title, created_at, updated_at, model_selection, project_id, first_request_id, execution_mode, mcp_server_ids)
      VALUES (?, '', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    now,
    now,
    selection ? JSON.stringify(selection) : null,
    projectId,
    firstRequestId,
    projectId ? executionMode : null,
    serializeIdList(mcpServerIds),
  )
  return id
}

export function conversationRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare(`${SELECT_CONVERSATIONS} WHERE conversations.id = ?`).get(id)
  if (!row) throw new ChatError('conversation_not_found', '会话不存在')
  return row
}

export function getConversation(db: DatabaseSync, id: string): Conversation {
  return mapConversation(conversationRow(db, id))
}

export function conversationForRun(db: DatabaseSync, id: string) {
  const row = conversationRow(db, id)
  return {
    conversation: mapConversation(row),
    workspaceRoot: typeof row.workspace_root === 'string' ? row.workspace_root : undefined,
  }
}

export function latestRunRow(db: DatabaseSync, id: string): Row | undefined {
  return db
    .prepare('SELECT * FROM runs WHERE conversation_id = ? ORDER BY rowid DESC LIMIT 1')
    .get(id)
}

export function conversationSnapshot(db: DatabaseSync, id: string): ConversationSnapshot {
  const row = conversationRow(db, id)
  const latest = latestRunRow(db, id)
  const endings = new Map(
    db
      .prepare(
        "SELECT assistant_id, status, superseded_by_run_id FROM runs WHERE conversation_id = ? AND status IN ('cancelled', 'failed', 'interrupted') ORDER BY rowid",
      )
      .all(id)
      .map(({ assistant_id, status, superseded_by_run_id }) => [
        assistant_id,
        {
          status,
          steered: typeof superseded_by_run_id === 'string' && superseded_by_run_id.length > 0,
        },
      ]),
  )
  return {
    conversation: mapConversation(row),
    messages: db
      .prepare(`SELECT messages.*, (
        SELECT NULLIF(json_group_array(
          json_object('name', name, 'mimeType', mime_type, 'size', length(data)) ORDER BY position
        ), '[]')
        FROM message_attachments WHERE message_id = messages.id
      ) AS attachments FROM messages WHERE conversation_id = ? ORDER BY rowid`)
      .all(id)
      .map((entry) => {
        const ending = endings.get(entry.id)
        return withFinishReason(mapMessage(entry), ending?.status, ending?.steered)
      }),
    run: latest ? mapRun(latest) : null,
    sequence: Number(row.sequence),
  }
}

export function updateConversation(
  ctx: StoreContext,
  id: string,
  { title, pinned, executionMode, mcpServerIds }: UpdateConversationRequest,
): Conversation {
  return ctx.transaction(() => {
    const row = conversationRow(ctx.db, id)
    if (executionMode !== undefined && typeof row.project_id !== 'string') {
      throw new ChatError('execution_mode_unsupported', '仅项目会话支持设置执行权限')
    }
    if (
      (executionMode !== undefined || mcpServerIds !== undefined) &&
      ctx.db
        .prepare(
          "SELECT id FROM runs WHERE conversation_id = ? AND status IN ('running', 'cancelling')",
        )
        .get(id)
    ) {
      throw new ChatError(
        'conversation_busy',
        executionMode !== undefined
          ? '任务运行期间不可更改执行权限，请等待结束或先停止'
          : '任务运行期间不可更改 MCP 配置，请等待结束或先停止',
      )
    }
    const updatedAt = title === undefined ? null : new Date().toISOString()
    const pin = pinned === undefined ? null : Number(pinned)
    ctx.db
      .prepare(
        `UPDATE conversations SET title = COALESCE(?, title),
           updated_at = COALESCE(?, updated_at),
           pin_rank = CASE ?
             WHEN 0 THEN NULL
             WHEN 1 THEN COALESCE(pin_rank, (SELECT COALESCE(MAX(pin_rank), 0) + 1 FROM conversations))
             ELSE pin_rank
           END,
           execution_mode = COALESCE(?, execution_mode),
           mcp_server_ids = CASE WHEN ? THEN ? ELSE mcp_server_ids END
         WHERE id = ?`,
      )
      .run(
        title ?? null,
        updatedAt,
        pin,
        executionMode ?? null,
        Number(mcpServerIds !== undefined),
        mcpServerIds !== undefined ? serializeIdList(mcpServerIds) : null,
        id,
      )
    return getConversation(ctx.db, id)
  })
}

export function movePinnedConversation(
  ctx: StoreContext,
  id: string,
  { targetId, position }: MovePinnedConversationRequest,
): Conversation[] {
  return ctx.transaction(() => {
    const pins = ctx.db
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
      const update = ctx.db.prepare('UPDATE conversations SET pin_rank = ? WHERE id = ?')
      // Shift existing ranks in the affected range, including when unpinning left gaps.
      const step = Math.sign(to - from)
      for (let index = from; index !== to; index += step)
        update.run(pins[index]!.rank, pins[index + step]!.id)
      update.run(pins[to]!.rank, id)
    }
    return listConversations(ctx.db)
  })
}

export function selectConversationModel(ctx: StoreContext, id: string, selection: ModelRef): void {
  ctx.transaction(() => {
    const snapshot = conversationSnapshot(ctx.db, id)
    if (snapshot.conversation.binding || snapshot.messages.length)
      throw new ChatError('connection_changed', '该会话已使用模型，请新建会话后切换')
    ctx.db
      .prepare('UPDATE conversations SET model_selection = ? WHERE id = ?')
      .run(JSON.stringify(selection), id)
    ctx.bump(id)
  })
}

export function deleteConversation(db: DatabaseSync, id: string): void {
  getConversation(db, id)
  if (
    db
      .prepare(
        "SELECT id FROM runs WHERE conversation_id = ? AND status IN ('running', 'cancelling')",
      )
      .get(id)
  ) {
    throw new ChatError('conversation_busy', '请先停止当前任务，再删除会话')
  }
  db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
}
