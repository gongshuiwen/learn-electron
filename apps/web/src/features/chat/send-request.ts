import {
  getDraftRun,
  getSubmittedRun,
  startConversationRun,
  startRun,
} from '@/api/generated/client'
import { ApiRequestError } from '@/api/http'
import { draftConversation, type PendingSend, type StoredDraft } from './draft-storage'

const waitMs = 15_000

export class SendTimeout extends Error {}

// A late POST response still carries a receipt, so only bound the caller's wait.
export async function waitForSend<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SendTimeout()), waitMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export function recoverySignal(): AbortSignal {
  return AbortSignal.timeout(waitMs)
}

export function postSend(draft: StoredDraft, { body }: PendingSend) {
  const conversationId = draftConversation(draft.scope)
  if (conversationId) return startRun(conversationId, body)
  const projectId = draft.scope.startsWith('project:') ? draft.scope.slice('project:'.length) : ''
  return startConversationRun({
    ...body,
    draftId: draft.id,
    ...(projectId ? { projectId } : {}),
  })
}

export function findSend(draft: StoredDraft) {
  const conversationId = draftConversation(draft.scope)
  const requestId = draft.pending.at(-1)?.body.requestId
  const options = { signal: recoverySignal() }
  return conversationId && requestId
    ? getSubmittedRun(conversationId, requestId, options)
    : getDraftRun(draft.id, options)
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
