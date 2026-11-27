import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type {
  Conversation,
  ConversationSnapshot,
  MovePinnedConversationRequest,
  Project,
  UpdateConversationRequest,
} from '../../contracts/index.ts'
import type { ModelRef } from '../../models/index.ts'
import { ChatError } from '../errors.ts'
import {
  mapConversation,
  mapMessage,
  mapRun,
  SELECT_CONVERSATIONS,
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

export function listProjects(db: DatabaseSync): Project[] {
  return db
    .prepare('SELECT id, workspace_root FROM projects ORDER BY rowid DESC')
    .all()
    .map(({ id, workspace_root }) => ({ id: String(id), name: basename(String(workspace_root)) }))
}

export function createProject(db: DatabaseSync, workspaceRoot: string): string {
  const saved = db.prepare('SELECT id FROM projects WHERE workspace_root = ?').get(workspaceRoot)
  if (saved) return String(saved.id)
  const id = randomUUID()
  db.prepare('INSERT INTO projects (id, workspace_root) VALUES (?, ?)').run(id, workspaceRoot)
  return id
}

export function projectRoot(db: DatabaseSync, projectId: string): string {
  const row = db.prepare('SELECT workspace_root FROM projects WHERE id = ?').get(projectId)
  if (!row) throw new ChatError('project_not_found', '项目不存在')
  return String(row.workspace_root)
}

export function insertConversation(
  db: DatabaseSync,
  selection: ModelRef | null,
  projectId: string | null,
  firstRequestId: string | null = null,
): string {
  const id = randomUUID()
  const now = new Date().toISOString()
  // An empty stored title keeps the displayed placeholder distinct from a manual name.
  db.prepare(
    `INSERT INTO conversations (id, title, created_at, updated_at, model_selection, project_id, first_request_id)
      VALUES (?, '', ?, ?, ?, ?, ?)`,
  ).run(id, now, now, selection ? JSON.stringify(selection) : null, projectId, firstRequestId)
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
        "SELECT assistant_id, status FROM runs WHERE conversation_id = ? AND status IN ('cancelled', 'failed', 'interrupted') ORDER BY rowid",
      )
      .all(id)
      .map(({ assistant_id, status }) => [assistant_id, status]),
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
      .map((entry) => withFinishReason(mapMessage(entry), endings.get(entry.id))),
    run: latest ? mapRun(latest) : null,
    sequence: Number(row.sequence),
  }
}

export function updateConversation(
  db: DatabaseSync,
  id: string,
  { title, pinned }: UpdateConversationRequest,
): Conversation {
  const updatedAt = title === undefined ? null : new Date().toISOString()
  const pin = pinned === undefined ? null : Number(pinned)
  db.prepare(
    `UPDATE conversations SET title = COALESCE(?, title),
       updated_at = COALESCE(?, updated_at),
       pin_rank = CASE ?
         WHEN 0 THEN NULL
         WHEN 1 THEN COALESCE(pin_rank, (SELECT COALESCE(MAX(pin_rank), 0) + 1 FROM conversations))
         ELSE pin_rank
       END
     WHERE id = ?`,
  ).run(title ?? null, updatedAt, pin, id)
  return getConversation(db, id)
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
