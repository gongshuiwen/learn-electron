import { basename } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import {
  BUILTIN_PI_AGENT_ID,
  DEFAULT_EXECUTION_MODE,
  isAgentId,
  isExecutionMode,
} from '@ashore/agent-runtime'
import type {
  Conversation,
  ConversationActivity,
  ConversationActivityStatus,
  Message,
  ProcessEntries,
  ProcessNoteEntry,
  ProcessSteerEntry,
  Run,
  RunStatus,
} from '../../contracts/index.ts'
import { parseModelRef } from '../../models/index.ts'

export type Row = Record<string, unknown>

export interface StoreContext {
  readonly db: DatabaseSync
  transaction<T>(operation: () => T): T
  bump(id: string): number
}

export function parseStoredIdList(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return undefined
    const unique: string[] = []
    const seen = new Set<string>()
    for (const item of parsed) {
      if (typeof item !== 'string' || !item || seen.has(item)) continue
      seen.add(item)
      unique.push(item)
    }
    return unique.length ? unique : undefined
  } catch {
    return undefined
  }
}

export function serializeIdList(ids: readonly string[] | null | undefined): string | null {
  if (!ids?.length) return null
  const unique = [...new Set(ids.filter(Boolean))]
  return unique.length ? JSON.stringify(unique) : null
}

const sessionOptionKeyPattern = /^[A-Za-z0-9_.:-]{1,128}$/
const forbiddenOptionKeyPattern = /^(?:__proto__|constructor|prototype)$/i

function cleanSessionOptions(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const entries: Array<[string, string]> = []
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      entries.length >= 16 ||
      !sessionOptionKeyPattern.test(key) ||
      forbiddenOptionKeyPattern.test(key) ||
      typeof value !== 'string' ||
      !value ||
      value.length > 256
    ) {
      continue
    }
    entries.push([key, value])
  }
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function parseStoredSessionOptions(raw: unknown): Record<string, string> | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  try {
    return cleanSessionOptions(JSON.parse(raw))
  } catch {
    return undefined
  }
}

export function serializeSessionOptions(
  options: Record<string, string> | null | undefined,
): string | null {
  const cleaned = cleanSessionOptions(options)
  return cleaned ? JSON.stringify(cleaned) : null
}

export function sameIdList(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  const a = [...new Set(left ?? [])]
  const b = [...new Set(right ?? [])]
  return a.length === b.length && a.every((item, index) => item === b[index])
}

export function removeIdFromStoredList(
  db: DatabaseSync,
  table: 'projects' | 'conversations',
  serverId: string,
): void {
  const rows = db
    .prepare(`SELECT id, mcp_server_ids FROM ${table} WHERE mcp_server_ids IS NOT NULL`)
    .all()
  const update = db.prepare(`UPDATE ${table} SET mcp_server_ids = ? WHERE id = ?`)
  for (const row of rows) {
    const current = parseStoredIdList(row.mcp_server_ids)
    if (!current?.includes(serverId)) continue
    update.run(serializeIdList(current.filter((item) => item !== serverId)), String(row.id))
  }
}

const ACTIVITY_STATUSES = new Set<ConversationActivityStatus>([
  'running',
  'waiting_approval',
  'cancelling',
  'completed',
  'failed',
  'interrupted',
])

export const SELECT_CONVERSATIONS = `SELECT conversations.*,
    projects.workspace_root,
    latest_run.id AS latest_run_id,
    latest_run.status AS latest_run_status,
    latest_run.updated_at AS latest_run_updated_at
  FROM conversations
  LEFT JOIN projects ON projects.id = conversations.project_id
  LEFT JOIN runs AS latest_run ON latest_run.rowid = (
    SELECT r.rowid FROM runs AS r
    WHERE r.conversation_id = conversations.id
    ORDER BY r.rowid DESC LIMIT 1
  )`

function mapStoredActivity(row: Row): ConversationActivity | undefined {
  if (
    typeof row.latest_run_id !== 'string' ||
    typeof row.latest_run_status !== 'string' ||
    typeof row.latest_run_updated_at !== 'string'
  ) {
    return undefined
  }
  if (!ACTIVITY_STATUSES.has(row.latest_run_status as ConversationActivityStatus)) {
    return undefined
  }
  return {
    status: row.latest_run_status as ConversationActivityStatus,
    runId: row.latest_run_id,
    updatedAt: row.latest_run_updated_at,
  }
}

export function mapConversation(row: Row): Conversation {
  const executionMode =
    typeof row.execution_mode === 'string' && isExecutionMode(row.execution_mode)
      ? row.execution_mode
      : DEFAULT_EXECUTION_MODE
  const mcpServerIds = parseStoredIdList(row.mcp_server_ids)
  const agent =
    typeof row.project_id === 'string' && typeof row.workspace_root === 'string'
      ? {
          projectId: row.project_id,
          workspaceName: basename(row.workspace_root),
          executionMode,
        }
      : undefined
  const agentId = isAgentId(row.agent_id) ? row.agent_id : BUILTIN_PI_AGENT_ID
  const externalSessionId =
    typeof row.external_session_id === 'string' && row.external_session_id
      ? row.external_session_id
      : undefined
  const sessionOptions = parseStoredSessionOptions(row.session_options)
  const activity = mapStoredActivity(row)
  return {
    id: String(row.id),
    title: String(row.title) || agent?.workspaceName || '新对话',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    pinned: typeof row.pin_rank === 'number',
    agentId,
    ...(externalSessionId ? { externalSessionId } : {}),
    ...(sessionOptions ? { sessionOptions } : {}),
    ...(activity ? { activity } : {}),
    ...(agent ? { agent } : {}),
    ...(mcpServerIds ? { mcpServerIds } : {}),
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

export type StoredProcessEntry =
  | {
      kind: 'thinking'
      id: string
      start: number
      end: number
      startedAt?: string
      durationMs?: number
      active?: boolean
    }
  | ProcessNoteEntry
  | ProcessSteerEntry
  | { kind: 'tool'; stepIndex: number }

export function parseStoredProcess(raw: unknown): StoredProcessEntry[] {
  if (typeof raw !== 'string' || !raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as StoredProcessEntry[]) : []
  } catch {
    return []
  }
}

export function hydrateProcess(
  stored: readonly StoredProcessEntry[],
  thinking: string,
): ProcessEntries | undefined {
  if (!stored.length) return undefined
  const entries: ProcessEntries = []
  for (const entry of stored) {
    if (entry.kind === 'thinking') {
      const start = Math.max(0, Math.min(entry.start, thinking.length))
      const end = Math.max(start, Math.min(entry.end, thinking.length))
      entries.push({
        kind: 'thinking',
        id: entry.id,
        text: thinking.slice(start, end),
        ...(entry.startedAt ? { startedAt: entry.startedAt } : {}),
        ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
        ...(entry.active ? { active: true } : {}),
      })
    } else {
      entries.push(entry)
    }
  }
  return entries.length ? entries : undefined
}

export function mapMessage(row: Row): Message {
  const thinking =
    typeof row.thinking === 'string' && row.thinking.length > 0 ? row.thinking : undefined
  const process = hydrateProcess(parseStoredProcess(row.process), thinking ?? '')
  return {
    id: String(row.id),
    role: row.role as Message['role'],
    content: String(row.content),
    ...(thinking ? { thinking } : {}),
    createdAt: String(row.created_at),
    status: row.status as Message['status'],
    ...(typeof row.attachments === 'string'
      ? { attachments: JSON.parse(row.attachments) as NonNullable<Message['attachments']> }
      : {}),
    ...(typeof row.tool_steps === 'string'
      ? { toolSteps: JSON.parse(row.tool_steps) as NonNullable<Message['toolSteps']> }
      : {}),
    ...(process ? { process } : {}),
  }
}

export function withFinishReason(message: Message, status: unknown, steered = false): Message {
  if (message.role === 'assistant' && message.status === 'interrupted') {
    if (status === 'cancelled' && steered) return { ...message, finishReason: 'steered' }
    if (status === 'cancelled' || status === 'failed' || status === 'interrupted') {
      return { ...message, finishReason: status }
    }
  }
  return message
}

export function mapRun(row: Row): Run {
  const mcpServerIds = parseStoredIdList(row.mcp_server_ids)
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
    ...(typeof row.thinking_level === 'string'
      ? { thinkingLevel: row.thinking_level as NonNullable<Run['thinkingLevel']> }
      : {}),
    ...(typeof row.execution_mode === 'string' && isExecutionMode(row.execution_mode)
      ? { executionMode: row.execution_mode }
      : {}),
    ...(mcpServerIds ? { mcpServerIds } : {}),
    ...(isAgentId(row.agent_id) ? { agentId: row.agent_id } : {}),
  }
}

export function mapSubmittedRun(row: Row): Run {
  return { ...mapRun(row), requestId: String(row.request_id) }
}
