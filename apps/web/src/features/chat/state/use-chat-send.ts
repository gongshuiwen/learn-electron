import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { replaceEqualDeep, useQueryClient } from '@tanstack/react-query'
import {
  getGetModelStatusQueryKey,
  getListConversationsQueryKey,
  type Conversation,
  type ConversationSnapshot,
  type ModelRef,
  type ModelStatus,
  type Run,
  type ServiceMeta,
  type ThinkingLevel,
} from '@/api'
import { encodeAttachment } from '../storage/attachments'
import {
  draftConversation,
  draftScope,
  draftStorage,
  type PendingSend,
  type SendReceipt,
  type StoredDraft,
} from '../storage/draft-storage'
import {
  SendTimeout,
  findSend,
  isDeleted,
  isRejected,
  postSend,
  recoverySignal,
  waitForSend,
} from '../storage/send-request'
import type { DraftsController } from './use-drafts'

type ActiveSend = { draftId: string; waitingForResponse: boolean }

const listKey = getListConversationsQueryKey()

export function useChatSend({
  meta,
  model,
  thinkingLevel,
  selectedId,
  drafts,
  storedDraft,
  text,
  alive,
  activeScope,
  retrySucceeded,
  selectConversation,
  confirmSnapshot,
  updateConversationList,
  removeLocalConversation,
  refreshMeta,
  rememberModel,
  setActionError,
}: {
  meta: ServiceMeta | null
  model: ModelStatus | null
  thinkingLevel?: ThinkingLevel | undefined
  selectedId: string | null
  drafts: DraftsController
  storedDraft: StoredDraft | undefined
  text: string
  alive: RefObject<boolean>
  activeScope: RefObject<string>
  retrySucceeded: boolean
  selectConversation: (id: string | null) => void
  confirmSnapshot: (id: string, signal?: AbortSignal) => Promise<ConversationSnapshot>
  updateConversationList: (conversation: Conversation, prepend?: boolean) => Promise<unknown>
  removeLocalConversation: (id: string) => Promise<Conversation[] | undefined>
  refreshMeta: () => Promise<void>
  rememberModel: (selection: ModelRef) => void
  setActionError: (error: string | null) => void
}) {
  const client = useQueryClient()
  const [activeSend, setActiveSend] = useState<ActiveSend | null>(null)
  const activeSendRef = useRef<ActiveSend | null>(null)
  const confirmations = useRef(new Map<string, Promise<boolean>>())

  function viewing(source: StoredDraft): boolean {
    const current = drafts.get(source.scope)
    return activeScope.current === source.scope && (!current || current.id === source.id)
  }

  function reportSendError(source: StoredDraft, error: unknown): void {
    if (alive.current && viewing(source))
      setActionError(error instanceof Error ? error.message : '操作失败，请重试。')
  }

  async function deletedSend(source: StoredDraft, id = draftConversation(source.scope)) {
    await draftStorage.remove(source.id, source.scope)
    if (id) await removeLocalConversation(id)
    else void client.invalidateQueries({ queryKey: listKey, exact: true })
    const current = viewing(source)
    drafts.forget(source.scope, source.id)
    if (alive.current && current) {
      if (draftConversation(source.scope)) selectConversation(null)
      setActionError('会话已删除')
    }
    return false
  }

  function confirmSend(source: StoredDraft, receipt: SendReceipt): Promise<boolean> {
    const key = `${source.id}:${receipt.requestId}`
    const pending = confirmations.current.get(key)
    if (pending) return pending
    const confirmation = (async () => {
      const recorded = await draftStorage.accept(source, receipt)
      const first = !draftConversation(source.scope)
      if (recorded?.scope === source.scope) {
        if (recorded.accepted?.requestId !== receipt.requestId) return false
        drafts.publish(recorded)
      } else if (!first || (recorded && recorded.scope !== draftScope(receipt.conversationId))) {
        return false
      } else if (!viewing(source)) {
        return Boolean(recorded)
      }

      let detail: ConversationSnapshot
      try {
        detail = await confirmSnapshot(receipt.conversationId, recoverySignal())
      } catch (error) {
        if (isDeleted(error)) return deletedSend(source, receipt.conversationId)
        return false
      }
      await drafts.flush(source)
      const completed = await draftStorage.finish(source, receipt)
      if (!completed) return false
      await updateConversationList(detail.conversation, first)
      const current = viewing(source)
      drafts.publish(completed, source)
      if (alive.current && current) {
        if (first) selectConversation(receipt.conversationId)
        else setActionError(null)
      }
      return true
    })().finally(() => {
      confirmations.current.delete(key)
    })
    confirmations.current.set(key, confirmation)
    return confirmation
  }

  function receivedSend(source: StoredDraft, run: Run, requestId?: string): Promise<boolean> {
    const accepted = run.requestId ?? (draftConversation(source.scope) ? requestId : undefined)
    if (!accepted) return Promise.resolve(false)
    if (run.target) rememberModel(run.target)
    return confirmSend(source, { conversationId: run.conversationId, requestId: accepted })
  }

  async function recoverSend(source: StoredDraft): Promise<boolean> {
    if (source.accepted) return confirmSend(source, source.accepted)
    let run: Run
    try {
      run = await findSend(source)
    } catch (error) {
      if (isDeleted(error)) return deletedSend(source)
      return false
    }
    return receivedSend(source, run)
  }

  async function rejectedSend(source: StoredDraft, requestId: string, error: unknown) {
    if (isDeleted(error)) return deletedSend(source)
    if (!isRejected(error)) return false
    const saved = await draftStorage.reject(source, requestId)
    if (!saved || saved.scope !== source.scope) return false
    drafts.publish(saved)
    if (saved.accepted) return confirmSend(source, saved.accepted)
    if (error.code === 'engine_not_configured' || error.code === 'connection_changed') {
      const id = draftConversation(source.scope)
      const detail = await (id ? confirmSnapshot(id, recoverySignal()) : refreshMeta()).catch(
        () => null,
      )
      if (id && error.code === 'engine_not_configured' && detail?.model?.configured === false)
        return false
    }
    throw error
  }

  function updateActiveSend(next: ActiveSend | null) {
    // Claim the send synchronously, even before React updates the disabled controls.
    activeSendRef.current = next
    setActiveSend(next)
  }

  async function transmit(draft: StoredDraft, attempt: PendingSend): Promise<boolean> {
    const id = await drafts.flush(draft)
    const source = id === draft.id ? draft : { ...draft, id }
    if (source !== draft) updateActiveSend({ draftId: id, waitingForResponse: false })
    const prepared = await draftStorage.prepare(source, attempt)
    if (!prepared || prepared.scope !== source.scope)
      return recoverSend({ ...source, pending: [attempt] })
    drafts.publish(prepared)
    if (prepared.accepted) return confirmSend(source, prepared.accepted)
    if (!prepared.pending.some(({ body }) => body.requestId === attempt.body.requestId))
      return false

    updateActiveSend({ draftId: source.id, waitingForResponse: true })
    const request = postSend(source, attempt)
    const requestId = attempt.body.requestId
    try {
      const run = await waitForSend(request)
      return receivedSend(source, run, requestId)
    } catch (error) {
      if (!(error instanceof SendTimeout)) return rejectedSend(source, requestId, error)
      void request
        .then(
          (run) => receivedSend(source, run, requestId),
          (error: unknown) => rejectedSend(source, requestId, error),
        )
        .catch((error: unknown) => reportSendError(source, error))
      return recoverSend(prepared)
    } finally {
      updateActiveSend({ draftId: source.id, waitingForResponse: false })
    }
  }

  function sendOperation(source: StoredDraft, operation: () => Promise<boolean>) {
    if (activeSendRef.current) return Promise.resolve(false)
    updateActiveSend({ draftId: source.id, waitingForResponse: false })
    setActionError(null)
    return operation()
      .catch((error: unknown) => {
        const id = activeSendRef.current?.draftId ?? source.id
        reportSendError({ ...source, id }, error)
        return false
      })
      .finally(() => {
        updateActiveSend(null)
      })
  }

  function submit(): Promise<boolean> {
    if (!storedDraft) return Promise.resolve(false)
    const source = storedDraft
    return sendOperation(source, async () => {
      const target = model?.target ?? undefined
      if (meta?.engine === 'pi' && !target) throw new Error('当前模型不可用，请重新选择。')
      const attachmentIds = source.files.map(({ id }) => id)
      const previous = source.pending.at(-1)
      if (
        previous?.body.message === text &&
        previous.attachmentIds.length === attachmentIds.length &&
        previous.attachmentIds.every((id, index) => id === attachmentIds[index]) &&
        replaceEqualDeep(previous.body.expectedTarget, target) === previous.body.expectedTarget &&
        previous.body.thinkingLevel === thinkingLevel
      ) {
        return transmit(source, previous)
      }
      if (!selectedId && !source.selection && target && model) {
        client.setQueryData(getGetModelStatusQueryKey(target), model)
        drafts.edit(source, { selection: target })
      }
      const attachments = await Promise.all(source.files.map(encodeAttachment))
      return transmit(source, {
        textVersion: source.textVersion,
        attachmentIds,
        body: {
          message: text,
          requestId: crypto.randomUUID(),
          ...(target ? { expectedTarget: target } : {}),
          ...(thinkingLevel ? { thinkingLevel } : {}),
          ...(attachments.length ? { attachments } : {}),
        },
      })
    })
  }

  function retryPending(): void {
    if (!storedDraft) return
    const source = storedDraft
    const { accepted } = source
    const last = source.pending.at(-1)
    if (accepted) void sendOperation(source, () => confirmSend(source, accepted))
    else if (last) void sendOperation(source, () => transmit(source, last))
  }

  const recoverDrafts = useEffectEvent(async () => {
    const unresolved = await draftStorage.unresolved().catch(() => [])
    await Promise.all(
      unresolved
        .filter(({ id }) => activeSendRef.current?.draftId !== id)
        .map((source) =>
          recoverSend(source).catch((error: unknown) => reportSendError(source, error)),
        ),
    )
  })

  useEffect(() => {
    const restore = () => void recoverDrafts()
    restore()
    window.addEventListener('online', restore)
    return () => window.removeEventListener('online', restore)
  }, [])

  useEffect(() => {
    if (retrySucceeded) void recoverDrafts()
  }, [retrySucceeded])

  const awaitingSend = Boolean(storedDraft?.pending.length || storedDraft?.accepted)
  const waitingForResponse = Boolean(
    activeSend?.waitingForResponse && activeSend.draftId === storedDraft?.id,
  )

  return {
    sending: activeSend !== null,
    awaitingSend,
    waitingForResponse,
    submit,
    retryPending,
  }
}
