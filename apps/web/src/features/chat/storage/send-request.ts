import {
  ApiRequestError,
  getDraftRun,
  getSubmittedRun,
  startConversationRun,
  startRun,
  type ExecutionMode,
  type StartRunRequest,
} from '@/api'
import { isAcpAgentId, type AgentId } from '@/lib'
import { draftConversation } from './draft-storage'

const waitMs = 15_000

export async function withSendTimeout<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('发送超时，请重试。')), waitMs)
  try {
    return await work(controller.signal)
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function postSend(
  draftId: string,
  scope: string,
  body: StartRunRequest,
  signal: AbortSignal,
  executionMode?: ExecutionMode,
  mcpServerIds?: readonly string[],
  agentId?: AgentId,
  sessionOptions?: Record<string, string>,
) {
  const conversationId = draftConversation(scope)
  if (conversationId) return startRun(conversationId, body, { signal })
  const projectId = scope.startsWith('project:') ? scope.slice('project:'.length) : ''
  const isAcp = isAcpAgentId(agentId)
  const sessionOptionsPayload =
    projectId && isAcp && sessionOptions && Object.keys(sessionOptions).length > 0
      ? sessionOptions
      : undefined
  return startConversationRun(
    {
      ...body,
      draftId,
      ...(projectId ? { projectId } : {}),
      ...(projectId && executionMode ? { executionMode } : {}),
      ...(projectId && isAcp ? { agentId } : {}),
      ...(sessionOptionsPayload ? { sessionOptions: sessionOptionsPayload } : {}),
      ...(mcpServerIds !== undefined ? { mcpServerIds: [...mcpServerIds] } : {}),
    },
    { signal },
  )
}

export function findSend(draftId: string, scope: string, requestId: string, signal: AbortSignal) {
  const conversationId = draftConversation(scope)
  return conversationId
    ? getSubmittedRun(conversationId, requestId, { signal })
    : getDraftRun(draftId, { signal })
}

export function isDeleted(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.code === 'conversation_deleted' || error.code === 'conversation_not_found')
  )
}

export function isRejected(error: unknown): error is ApiRequestError {
  return (
    error instanceof ApiRequestError &&
    (error.code === 'engine_not_configured' ||
      (error.status >= 400 && error.status < 500 && error.status !== 408))
  )
}
