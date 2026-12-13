import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  getGetAcpAgentsQueryKey,
  getGetMcpServersQueryKey,
  getGetModelStatusQueryKey,
  getListConversationsQueryKey,
  getListProjectsQueryKey,
  type Conversation,
  type ConversationSnapshot,
  type ExecutionMode,
  type ModelRef,
  type ModelStatus,
  type ServiceMeta,
  type SessionView,
  type StartRunRequest,
  type ThinkingLevel,
} from '@/api'
import { isAcpAgentId, normalizeAgentId } from '@/lib'
import { encodeAttachment } from '../storage/attachments'
import { draftConversation, draftStorage, type StoredDraft } from '../storage/draft-storage'
import { findSend, isDeleted, isRejected, postSend, withSendTimeout } from '../storage/send-request'
import type { DraftsController } from './use-drafts'

const listKey = getListConversationsQueryKey()

export function useChatSend({
  meta,
  model,
  session,
  thinkingLevel,
  executionMode,
  mcpServerIds,
  draftSessionOptions,
  selectedId,
  drafts,
  storedDraft,
  text,
  alive,
  activeScope,
  selectConversation,
  readConfirmedSnapshot,
  confirmSnapshot,
  commitConfirmedSend,
  removeLocalConversation,
  refreshMeta,
  rememberModel,
  setActionError,
}: {
  meta: ServiceMeta | null
  model: ModelStatus | null
  session: SessionView
  thinkingLevel?: ThinkingLevel | undefined
  executionMode?: ExecutionMode | undefined
  mcpServerIds: readonly string[]
  draftSessionOptions?: Record<string, string> | undefined
  selectedId: string | null
  drafts: DraftsController
  storedDraft: StoredDraft | undefined
  text: string
  alive: RefObject<boolean>
  activeScope: RefObject<string>
  selectConversation: (id: string | null) => void
  readConfirmedSnapshot: (id: string, signal?: AbortSignal) => Promise<ConversationSnapshot>
  confirmSnapshot: (id: string, signal?: AbortSignal) => Promise<ConversationSnapshot>
  commitConfirmedSend: (
    detail: ConversationSnapshot,
    prepend: boolean,
    onCommit: () => void,
  ) => Promise<void>
  removeLocalConversation: (id: string) => Promise<Conversation[] | undefined>
  refreshMeta: () => Promise<void>
  rememberModel: (selection: ModelRef) => void
  setActionError: (error: string | null) => void
}) {
  const client = useQueryClient()
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const checkedRequests = useRef(new Set<string>())

  function setSendingState(next: boolean) {
    // Claim the send synchronously, even before React updates disabled controls.
    sendingRef.current = next
    setSending(next)
  }

  async function handleDeleted(id: string, scope: string, conversationId?: string) {
    await draftStorage.remove(id, scope)
    if (conversationId) await removeLocalConversation(conversationId)
    else void client.invalidateQueries({ queryKey: listKey, exact: true })
    drafts.forget(scope, id)
    if (alive.current && activeScope.current === scope) {
      if (draftConversation(scope)) selectConversation(null)
      setActionError('会话已删除')
    }
    return false
  }

  async function finishConfirmed(
    draftId: string,
    scope: string,
    conversationId: string,
  ): Promise<boolean> {
    const first = !draftConversation(scope)
    const detail = await withSendTimeout((signal) => readConfirmedSnapshot(conversationId, signal))
    const cleared = first
      ? (await draftStorage.remove(draftId, scope), undefined)
      : await draftStorage.edit(draftId, {
          text: '',
          files: [],
          pendingRequestId: undefined,
        })
    await commitConfirmedSend(detail, first, () => {
      if (first) drafts.forget(scope, draftId)
      else if (cleared) drafts.publish(cleared)
      if (alive.current && activeScope.current === scope) {
        if (first) selectConversation(conversationId)
        else setActionError(null)
      }
    })
    if (first && isAcpAgentId(detail.conversation.agentId)) {
      void client.invalidateQueries({ queryKey: getGetAcpAgentsQueryKey() })
    }
    return true
  }

  const checkRestoredDraft = useEffectEvent((draft: StoredDraft, requestId: string) => {
    void withSendTimeout((signal) => findSend(draft.id, draft.scope, requestId, signal))
      .then((run) => {
        if (run.target) rememberModel(run.target)
        return finishConfirmed(draft.id, draft.scope, run.conversationId)
      })
      .catch((error: unknown) => {
        if (isDeleted(error))
          return handleDeleted(draft.id, draft.scope, draftConversation(draft.scope))
        return false
      })
  })

  useEffect(() => {
    const requestId = storedDraft?.pendingRequestId
    if (!storedDraft || !requestId || sendingRef.current || checkedRequests.current.has(requestId))
      return
    checkedRequests.current.add(requestId)
    checkRestoredDraft(storedDraft, requestId)
  }, [storedDraft])

  function submit(supersedeRunId?: string, overrideMessage?: string): Promise<boolean> {
    if (!storedDraft || sendingRef.current) return Promise.resolve(false)
    const source = storedDraft
    const outboundMessage = (overrideMessage ?? text).trim()
    if (!outboundMessage && source.files.length === 0) return Promise.resolve(false)
    setSendingState(true)
    setActionError(null)

    return (async () => {
      const isAcpSession = session.agent.kind === 'acp'
      const target = isAcpSession ? undefined : (model?.target ?? undefined)
      if (!isAcpSession && meta?.engine === 'pi' && !target) {
        throw new Error('当前模型不可用，请重新选择。')
      }
      const selection =
        !isAcpSession && !selectedId && !source.selection && target && model ? target : undefined
      if (selection && model) client.setQueryData(getGetModelStatusQueryKey(selection), model)

      const attachments = await Promise.all(source.files.map(encodeAttachment))
      const flushedId = await drafts.flush(source)
      const requestId = source.pendingRequestId ?? crypto.randomUUID()
      checkedRequests.current.add(requestId)
      const saved = await draftStorage.edit(
        flushedId,
        { pendingRequestId: requestId, ...(selection ? { selection } : {}) },
        { durability: 'strict' },
      )
      if (!saved || saved.scope !== source.scope) throw new Error('草稿保存已中断，请重试。')
      drafts.publish(saved)

      const body: StartRunRequest = {
        message: outboundMessage,
        requestId,
        ...(target ? { expectedTarget: target } : {}),
        ...(selectedId && executionMode ? { expectedExecutionMode: executionMode } : {}),
        ...(selectedId && session.capabilities.supportsMcp
          ? { expectedMcpServerIds: [...mcpServerIds] }
          : {}),
        ...(!isAcpSession && thinkingLevel ? { thinkingLevel } : {}),
        ...(supersedeRunId ? { supersedeRunId } : {}),
        ...(attachments.length ? { attachments } : {}),
      }
      const firstMcpIds =
        !selectedId &&
        session.capabilities.supportsMcp &&
        (source.mcpServerIds !== undefined || mcpServerIds.length > 0)
          ? mcpServerIds
          : undefined
      const firstAgentId = !selectedId ? normalizeAgentId(session.agent.id) : undefined
      const firstSessionOptions = !selectedId && isAcpSession ? draftSessionOptions : undefined

      try {
        const run = await withSendTimeout((signal) =>
          postSend(
            flushedId,
            source.scope,
            body,
            signal,
            !selectedId ? executionMode : undefined,
            firstMcpIds,
            firstAgentId,
            firstSessionOptions,
          ),
        )
        if (run.target) rememberModel(run.target)
        return await finishConfirmed(flushedId, source.scope, run.conversationId)
      } catch (error) {
        if (isDeleted(error))
          return handleDeleted(flushedId, source.scope, draftConversation(source.scope))
        if (isRejected(error)) {
          const reset = await draftStorage.edit(flushedId, { pendingRequestId: undefined })
          if (reset) drafts.publish(reset)
          if (
            error.code === 'engine_not_configured' ||
            error.code === 'engine_disabled' ||
            error.code === 'connection_changed' ||
            error.code === 'execution_mode_changed' ||
            error.code === 'mcp_selection_changed' ||
            error.code === 'mcp_server_not_found' ||
            error.code === 'acp_profile_not_found' ||
            error.code === 'acp_profile_disabled' ||
            error.code === 'acp_profile_busy' ||
            error.code === 'project_not_found' ||
            error.code === 'conversation_busy'
          ) {
            if (error.code === 'mcp_selection_changed' || error.code === 'mcp_server_not_found') {
              void client.invalidateQueries({ queryKey: getGetMcpServersQueryKey() })
            }
            if (
              error.code === 'acp_profile_not_found' ||
              error.code === 'acp_profile_disabled' ||
              error.code === 'acp_profile_busy' ||
              error.code === 'engine_disabled'
            ) {
              void client.invalidateQueries({ queryKey: getGetAcpAgentsQueryKey() })
            }
            if (error.code === 'project_not_found') {
              void client.invalidateQueries({ queryKey: getListProjectsQueryKey() })
            }
            const id = draftConversation(source.scope)
            const detail = await (
              id ? withSendTimeout((signal) => confirmSnapshot(id, signal)) : refreshMeta()
            ).catch(() => null)
            if (
              id &&
              error.code === 'engine_not_configured' &&
              (detail?.session?.ready === false || detail?.model?.configured === false)
            )
              return false
          }
        }
        throw error
      }
    })()
      .catch((error: unknown) => {
        if (alive.current && activeScope.current === source.scope)
          setActionError(error instanceof Error ? error.message : '操作失败，请重试。')
        return false
      })
      .finally(() => {
        setSendingState(false)
      })
  }

  return { sending, submit }
}
