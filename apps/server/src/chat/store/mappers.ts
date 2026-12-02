import { basename } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { DEFAULT_EXECUTION_MODE, isExecutionMode } from '@ashore/agent-runtime'
import type { Conversation, Message, Run, RunStatus } from '../../contracts/index.ts'
import { parseModelRef } from '../../models/index.ts'

export type Row = Record<string, unknown>

export interface StoreContext {
  readonly db: DatabaseSync
  transaction<T>(operation: () => T): T
  bump(id: string): number
}

export const SELECT_CONVERSATIONS = `SELECT conversations.*, projects.workspace_root FROM conversations
  LEFT JOIN projects ON projects.id = conversations.project_id`

export function mapConversation(row: Row): Conversation {
  const executionMode =
    typeof row.execution_mode === 'string' && isExecutionMode(row.execution_mode)
      ? row.execution_mode
      : DEFAULT_EXECUTION_MODE
  const agent =
    typeof row.project_id === 'string' && typeof row.workspace_root === 'string'
      ? {
          projectId: row.project_id,
          workspaceName: basename(row.workspace_root),
          executionMode,
        }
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

export function mapMessage(row: Row): Message {
  return {
    id: String(row.id),
    role: row.role as Message['role'],
    content: String(row.content),
    ...(typeof row.thinking === 'string' && row.thinking.length > 0
      ? { thinking: row.thinking }
      : {}),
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

export function withFinishReason(message: Message, status: unknown): Message {
  if (
    message.role === 'assistant' &&
    message.status === 'interrupted' &&
    (status === 'cancelled' || status === 'failed' || status === 'interrupted')
  ) {
    return { ...message, finishReason: status }
  }
  return message
}

export function mapRun(row: Row): Run {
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
  }
}

export function mapSubmittedRun(row: Row): Run {
  return { ...mapRun(row), requestId: String(row.request_id) }
}
