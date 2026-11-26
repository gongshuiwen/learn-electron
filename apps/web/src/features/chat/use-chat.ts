import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { replaceEqualDeep, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  useGetMeta,
  useListConversations,
  useListProjects,
  useGetConversation,
  useGetModelStatus,
  getGetMetaQueryOptions,
  getGetModelStatusQueryOptions,
  getGetModelStatusQueryKey,
  getListConversationsQueryOptions,
  getListProjectsQueryOptions,
  getGetConversationQueryOptions,
  getGetConversationQueryKey,
  getListConversationsQueryKey,
  getConversation,
  selectConversationModel,
  regenerateRun,
  cancelRun,
  decideApproval,
  updateConversation,
  movePinnedConversation,
  deleteConversation,
} from '@/api/generated/client'
import type {
  Conversation,
  ConversationSnapshot,
  ModelRef,
  Project,
  ApprovalRequest,
  MovePinnedConversationRequest,
  Run,
  RunEvent,
  UpdateConversationRequest,
} from '@/api/generated/schemas'
import { ApiRequestError, ProtocolError } from '@/api/http'
import { modelKey, recentModelLimit } from '@/features/models/catalog'
import { platform } from '@/platform'
import { isActiveRun, listenRunEvents, pendingToolApproval } from './api'
import { encodeAttachment, newAttachments } from './attachments'
import {
  draftConversation,
  draftScope,
  draftStorage,
  emptyDraft,
  type DraftContents,
  type PendingSend,
  type SendReceipt,
  type StoredDraft,
} from './draft-storage'
import {
  findSend,
  isDeleted,
  isRejected,
  postSend,
  recoverySignal,
  SendTimeout,
  waitForSend,
} from './send-request'
import { useDrafts } from './use-drafts'

type ActiveSend = { draftId: string; waitingForResponse: boolean }

const selectionKey = 'learn-electron.chat.selection.v1'
const detailMeta = { domain: 'conversation' }
const listKey = getListConversationsQueryKey()

const noModelSelection: ModelRef = { instanceId: '', modelId: '' }
const draftSelectionPrefix = 'draft:'

function savedSelection(): { id?: string | null; project?: Project } {
  try {
    const value = localStorage.getItem(selectionKey)
    if (!value) return {}
    if (!value.startsWith(draftSelectionPrefix)) return { id: value }
    const saved = value.slice(draftSelectionPrefix.length)
    if (!saved) return { id: null }
    const project = JSON.parse(saved) as Partial<Project> | null
    return typeof project?.id === 'string' && typeof project.name === 'string'
      ? { id: null, project: { id: project.id, name: project.name } }
      : { id: null }
  } catch {
    return {}
  }
}

function rememberSelection(id: string | null, project?: Project): void {
  try {
    localStorage.setItem(
      selectionKey,
      id ?? draftSelectionPrefix + (project ? JSON.stringify(project) : ''),
    )
  } catch {
    /* The server remains authoritative when browser storage is disabled. */
  }
}

// HTTP reads can complete after a newer SSE frame has updated the same cache entry.
function latestSnapshot(previous: unknown, next: unknown): unknown {
  const old = previous as ConversationSnapshot | undefined
  const fresh = next as ConversationSnapshot
  return old && old.conversation.id === fresh.conversation.id && old.sequence > fresh.sequence
    ? old
    : replaceEqualDeep(previous, next)
}

function approvalUnavailable(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'approval_unavailable'
}

function applyEvent(
  current: ConversationSnapshot | undefined,
  event: RunEvent,
): ConversationSnapshot | undefined {
  if (event.type === 'snapshot') return event.snapshot
  if (!current || current.run?.id !== event.runId || event.sequence <= current.sequence)
    return current
  if (event.type === 'run.updated') return { ...current, sequence: event.sequence, run: event.run }

  const messageId = event.type === 'message.completed' ? event.message.id : event.messageId
  const messages = [...current.messages]
  const index = messages.findIndex(({ id }) => id === messageId)
  if (event.type === 'message.completed')
    messages[index < 0 ? messages.length : index] = event.message
  else {
    const message = messages[index]
    if (message)
      messages[index] =
        event.type === 'message.delta'
          ? { ...message, content: message.content + event.delta }
          : { ...message, toolSteps: event.toolSteps }
  }
  return { ...current, sequence: event.sequence, messages }
}

export function useChat() {
  const client = useQueryClient()
  const metaQuery = useGetMeta()
  const meta = metaQuery.data ?? null
  const projectsEnabled = Boolean(meta?.capabilities.tools && platform.createProject)
  const projectsQuery = useListProjects({ query: { enabled: projectsEnabled } })
  const listQuery = useListConversations({ query: { enabled: metaQuery.isSuccess } })
  const conversations = listQuery.data ?? []
  const [initialSelection] = useState(savedSelection)
  const [choice, setChoice] = useState(initialSelection.id)
  const selectedConversation =
    choice === null
      ? undefined
      : (conversations.find((item) => item.id === choice) ?? conversations[0])
  const selectedId = selectedConversation?.id ?? null
  const selectedRef = useRef<string | null>(null)
  const alive = useRef(true)
  const [projectForDraft, setProjectForDraft] = useState(initialSelection.project)
  const [recentModelKeys, setRecentModelKeys] = useState<string[]>([])
  const draftProject = selectedId ? undefined : projectForDraft
  const draftKey = draftScope(selectedId, draftProject?.id)
  const activeScope = useRef(draftKey)
  const drafts = useDrafts(draftKey)
  const storedDraft = drafts.draft
  const draft = storedDraft ?? emptyDraft
  const draftSelection = selectedId ? undefined : draft.selection
  const [actionError, setActionError] = useState<string | null>(null)
  const [runConnection, setRunConnection] = useState<{
    runId: string
    status: 'connected' | 'reconnecting' | 'failed'
    error?: string
  } | null>(null)
  const stream = useRef<{ conversationId: string; reconnect: () => void } | null>(null)
  const regenerations = useRef(
    new Map<string, { runId: string; requestId: string; expectedTarget?: ModelRef }>(),
  )
  const [activeSend, setActiveSend] = useState<ActiveSend | null>(null)
  const activeSendRef = useRef<ActiveSend | null>(null)
  const confirmations = useRef(new Map<string, Promise<boolean>>())
  const detailQuery = useGetConversation(selectedId ?? '', {
    query: {
      enabled: Boolean(selectedId) && metaQuery.isSuccess,
      meta: detailMeta,
      structuralSharing: latestSnapshot,
    },
  })
  const snapshot = selectedId ? (detailQuery.data ?? null) : null
  const draftModel = useGetModelStatus(draftSelection ?? noModelSelection, {
    query: { enabled: Boolean(draftSelection) && metaQuery.isSuccess, meta: detailMeta },
  })
  const model = draftSelection ? (draftModel.data ?? null) : (snapshot?.model ?? meta)
  const agent =
    snapshot?.conversation.agent ??
    (draftProject && { projectId: draftProject.id, workspaceName: draftProject.name })
  const run = snapshot?.run
  const active = isActiveRun(run)
  const runId = run?.id
  const connection = active && runConnection?.runId === runId ? runConnection : null

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    selectedRef.current = selectedId
    activeScope.current = draftKey
    if (listQuery.isSuccess && (selectedId || choice === null))
      rememberSelection(selectedId, draftProject)
  }, [selectedId, choice, draftKey, draftProject, listQuery.isSuccess])

  function selectConversation(id: string | null, project?: Project): void {
    if (id !== null && id === selectedRef.current) return
    const previous = selectedRef.current
    if (previous) void client.cancelQueries({ queryKey: getGetConversationQueryKey(previous) })
    selectedRef.current = id
    activeScope.current = draftScope(id, project?.id)
    setChoice(id)
    setProjectForDraft(project)
    setRunConnection(null)
    setActionError(null)
    rememberSelection(id, project)
  }

  const fetchSnapshot = useCallback(
    (id: string) =>
      client.fetchQuery({
        ...getGetConversationQueryOptions(id),
        meta: detailMeta,
        structuralSharing: latestSnapshot,
      }),
    [client],
  )

  async function confirmSnapshot(id: string, signal?: AbortSignal): Promise<ConversationSnapshot> {
    const queryKey = getGetConversationQueryKey(id)
    await client.cancelQueries({ queryKey, exact: true })
    // A cancelled Query can resolve with old cache data. The mutation must await
    // its own generated GET response before acknowledging the write.
    const snapshot = await getConversation(id, signal ? { signal } : undefined)
    client.setQueryData(queryKey, snapshot)
    return snapshot
  }

  const refreshMeta = useCallback(async () => {
    const id = selectedRef.current
    await Promise.all([
      client.fetchQuery(getGetMetaQueryOptions()),
      id ? fetchSnapshot(id) : Promise.resolve(),
      client.refetchQueries(
        { queryKey: getGetModelStatusQueryKey(), type: 'active' },
        { throwOnError: true },
      ),
    ])
  }, [client, fetchSnapshot])

  async function writeConversationList(
    update: Conversation[] | ((current: Conversation[] | undefined) => Conversation[]),
  ) {
    await client.cancelQueries({ queryKey: listKey, exact: true })
    return client.setQueryData<Conversation[]>(listKey, update)
  }

  function updateConversationList(conversation: Conversation, prepend = false) {
    return writeConversationList((current = []) => {
      const index = current.findIndex((entry) => entry.id === conversation.id)
      if (index < 0 && !prepend) return current
      const next = [...current]
      if (index < 0) next.unshift(conversation)
      else if (conversation.pinned && !current[index]?.pinned) {
        next.splice(index, 1)
        next.unshift(conversation)
      } else next[index] = conversation
      // Pinned rows retain their server order across metadata and activity updates.
      return next.sort(
        (left, right) =>
          Number(right.pinned ?? false) - Number(left.pinned ?? false) ||
          (left.pinned ? 0 : right.updatedAt.localeCompare(left.updatedAt)),
      )
    })
  }

  function openDraft(project?: Project, draftFrom?: string, selection?: ModelRef): void {
    const scope = draftScope(null, project?.id)
    selectConversation(null, project)
    void drafts.load(scope, true).then((current) => {
      const source = draftFrom ? drafts.get(draftScope(draftFrom)) : undefined
      if (!source && !selection) return
      const content = source && !current.text && !current.files.length ? source : current
      drafts.edit(current, {
        text: content.text,
        textVersion: content.textVersion,
        files: content.files,
        selection: selection ?? current.selection,
      })
    })
  }

  function editDraft(source: StoredDraft, change: Partial<DraftContents>): void {
    if (!selectedId && choice !== null) selectConversation(null, draftProject)
    drafts.edit(source, change)
  }

  const createProjectAction = useMutation({
    mutationFn: async (): Promise<string | false> => {
      const id = await platform.createProject?.()
      if (!id) return false
      const query = getListProjectsQueryOptions()
      await client.cancelQueries({ queryKey: query.queryKey, exact: true })
      await client.fetchQuery(query)
      return id
    },
  })

  function rememberModel(selection: ModelRef): void {
    const key = modelKey(selection)
    setRecentModelKeys((previous) =>
      previous[0] === key
        ? previous
        : [key, ...previous.filter((item) => item !== key)].slice(0, recentModelLimit),
    )
  }

  const chooseAction = useMutation({
    mutationFn: async (selection: ModelRef) => {
      const id = selectedRef.current
      if (!id || snapshot?.conversation.binding || snapshot?.messages.length) {
        if (snapshot?.conversation.agent) throw new Error('请在此项目中新建会话后切换模型')
        const status = await client.fetchQuery(getGetModelStatusQueryOptions(selection))
        if (!status.configured) throw new Error('当前模型不可用，请重新选择。')
        if (id) openDraft(undefined, id, selection)
        else if (storedDraft) editDraft(storedDraft, { selection })
        return
      }
      const detail = await selectConversationModel(id, selection)
      await client.cancelQueries({ queryKey: getGetConversationQueryKey(id) })
      client.setQueryData(getGetConversationQueryKey(id), detail)
      regenerations.current.delete(id)
      await updateConversationList(detail.conversation)
      return detail.conversation
    },
    onSuccess: (_conversation, selection) => rememberModel(selection),
  })

  const regenerateAction = useMutation({
    mutationFn: async ({ id, runId }: { id: string; runId: string }) => {
      const target = model?.target ?? undefined
      if (meta?.engine === 'pi' && !target) throw new Error('当前模型不可用，请重新选择。')
      let request = regenerations.current.get(id)
      if (
        request?.runId !== runId ||
        replaceEqualDeep(request.expectedTarget, target) !== request.expectedTarget
      ) {
        request = {
          runId,
          requestId: crypto.randomUUID(),
          ...(target ? { expectedTarget: target } : {}),
        }
        regenerations.current.set(id, request)
      }
      try {
        await regenerateRun(runId, {
          requestId: request.requestId,
          ...(request.expectedTarget ? { expectedTarget: request.expectedTarget } : {}),
        })
      } catch (error) {
        if (!(error instanceof ApiRequestError)) throw error
        if (
          ![
            'engine_not_configured',
            'connection_changed',
            'attachment_unsupported',
            'reply_not_regenerable',
            'conversation_busy',
          ].includes(error.code ?? '')
        )
          throw error
        regenerations.current.delete(id)
        const detail = await confirmSnapshot(id).catch(() => null)
        if (error.code === 'engine_not_configured' && detail?.model?.configured === false)
          return false
        throw error
      }
      const detail = await confirmSnapshot(id)
      await updateConversationList(detail.conversation)
      regenerations.current.delete(id)
    },
  })

  const cancelAction = useMutation({
    mutationFn: async () => {
      if (!runId) return
      const run = await cancelRun(runId)
      await confirmSnapshot(run.conversationId)
    },
  })

  const approvalAction = useMutation({
    mutationFn: async ({
      id,
      runId,
      request,
    }: {
      id: string
      runId: string
      request: ApprovalRequest
    }) => {
      try {
        await decideApproval(runId, request)
      } catch (error) {
        if (approvalUnavailable(error)) await confirmSnapshot(id).catch(() => {})
        throw error
      }
      const current = client.getQueryData<ConversationSnapshot>(getGetConversationQueryKey(id))
      // A saved decision can also arrive through SSE or a reconnect.
      if (pendingToolApproval(current?.messages.at(-1))?.id === request.approvalId)
        await confirmSnapshot(id).catch(() => {})
    },
  })

  const reconnect = useCallback((id = selectedRef.current) => {
    const current = stream.current
    if (current?.conversationId === id && selectedRef.current === id) current.reconnect()
  }, [])

  const updateAction = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: UpdateConversationRequest }) => {
      const conversation = await updateConversation(id, changes)
      if (changes.title !== undefined) {
        // Titles do not advance the stream sequence. Discard pre-write streams too.
        reconnect(id)
        await client.cancelQueries({ queryKey: getGetConversationQueryKey(id), exact: true })
        client.setQueryData(
          getGetConversationQueryKey(id),
          (current: ConversationSnapshot | undefined) =>
            current ? { ...current, conversation } : current,
        )
      }
      await updateConversationList(conversation)
    },
  })

  const movePinAction = useMutation({
    mutationFn: async ({ id, request }: { id: string; request: MovePinnedConversationRequest }) => {
      const list = await movePinnedConversation(id, request)
      await writeConversationList(list)
      return list.findIndex((item) => item.id === id) + 1
    },
    onError: async () => {
      // Refresh after a conflict or a lost response before the next drag.
      await client.cancelQueries({ queryKey: listKey, exact: true })
      await client.fetchQuery(getListConversationsQueryOptions()).catch(() => {})
    },
  })

  async function removeLocalConversation(id: string) {
    const removedDraft = await draftStorage.removeConversation(id).then(
      () => true,
      () => false,
    )
    drafts.forget(draftScope(id))
    regenerations.current.delete(id)
    const remaining = await writeConversationList((list = []) =>
      list.filter((item) => item.id !== id),
    )
    client.removeQueries({ queryKey: getGetConversationQueryKey(id), exact: true })
    if (!removedDraft && alive.current) setActionError('会话已删除，本地草稿暂未清理。')
    return remaining
  }

  const removeAction = useMutation({
    mutationFn: async (id: string) => {
      await deleteConversation(id)
      const remaining = await removeLocalConversation(id)
      if (alive.current && selectedRef.current === id)
        selectConversation(remaining?.[0]?.id ?? null)
    },
  })

  const retryAction = useMutation({
    mutationFn: async () => {
      if (storedDraft && drafts.error) await drafts.flush(storedDraft).catch(() => undefined)
      await client.fetchQuery(getGetMetaQueryOptions())
      await client.fetchQuery(getListConversationsQueryOptions())
      if (projectsEnabled) await client.fetchQuery(getListProjectsQueryOptions())
      const id = selectedRef.current
      if (id) await fetchSnapshot(id)
      if (draftSelection) await client.fetchQuery(getGetModelStatusQueryOptions(draftSelection))
    },
    onError: (error) => setActionError(error.message),
  })

  const pending =
    createProjectAction.isPending ||
    chooseAction.isPending ||
    activeSend !== null ||
    regenerateAction.isPending ||
    cancelAction.isPending ||
    updateAction.isPending ||
    movePinAction.isPending ||
    removeAction.isPending ||
    retryAction.isPending
  const loading =
    !metaQuery.isError &&
    (metaQuery.isPending ||
      listQuery.isPending ||
      Boolean(selectedId && detailQuery.isPending) ||
      Boolean(draftSelection && draftModel.isPending))
  const text = draft.text.trim()
  const awaitingSend = Boolean(storedDraft?.pending.length || storedDraft?.accepted)
  const waitingForResponse =
    activeSend?.waitingForResponse && activeSend.draftId === storedDraft?.id
  const canSubmit = !pending && !loading && !active && Boolean(model?.configured)
  const attachmentsUnsupported = Boolean(
    model?.configured &&
    !model.supportsImages &&
    draft.files.some(({ mimeType }) => mimeType !== 'text/plain'),
  )
  const canSend =
    Boolean(storedDraft && (text || draft.files.length)) &&
    canSubmit &&
    !attachmentsUnsupported &&
    !storedDraft?.accepted &&
    !(selectedId && awaitingSend)
  const approvalId = pendingToolApproval(snapshot?.messages.at(-1))?.id
  const unavailableApprovalId =
    approvalAction.isSuccess || approvalUnavailable(approvalAction.error)
      ? approvalAction.variables?.request.approvalId
      : undefined
  const replyCanRegenerate =
    snapshot &&
    !snapshot.conversation.agent &&
    run &&
    (run.status === 'completed' || run.status === 'cancelled' || run.status === 'failed')

  useEffect(() => {
    if (!runId || !active || !selectedId || retryAction.isPending) return
    const id = selectedId
    const queryKey = getGetConversationQueryKey(id)
    const reconnecting = { runId, status: 'reconnecting' } as const
    const isCurrent = () => selectedRef.current === id
    const listen = (signal: AbortSignal) => {
      void listenRunEvents(runId, signal, {
        onEvent: (event) => {
          if (!isCurrent() || event.conversationId !== id) return
          client.setQueryData<ConversationSnapshot>(queryKey, (current) =>
            applyEvent(current, event),
          )
          if (event.type === 'snapshot') setRunConnection({ runId, status: 'connected' })
        },
        onReconnect: () => {
          if (isCurrent()) setRunConnection(reconnecting)
        },
        onError: (error) => {
          if (isCurrent()) setRunConnection({ runId, status: 'failed', error: error.message })
        },
      })
    }
    let controller = new AbortController()
    stream.current = {
      conversationId: id,
      reconnect() {
        controller.abort()
        controller = new AbortController()
        setRunConnection(reconnecting)
        listen(controller.signal)
      },
    }
    listen(controller.signal)
    return () => {
      controller.abort()
      stream.current = null
    }
  }, [runId, active, selectedId, client, retryAction.isPending])

  async function execute(operation: () => Promise<unknown>): Promise<boolean> {
    setActionError(null)
    try {
      return (await operation()) !== false
    } catch (error) {
      if (alive.current)
        setActionError(error instanceof Error ? error.message : '操作失败，请重试。')
      return false
    }
  }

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

  function send(): Promise<boolean> {
    if (!storedDraft || !canSend) return Promise.resolve(false)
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
        replaceEqualDeep(previous.body.expectedTarget, target) === previous.body.expectedTarget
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
          ...(attachments.length ? { attachments } : {}),
        },
      })
    })
  }

  function retrySend(): void {
    if (!storedDraft || pending) return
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
    if (retryAction.isSuccess) void recoverDrafts()
  }, [retryAction.isSuccess])

  return {
    meta,
    model,
    conversations,
    projects: projectsEnabled ? (projectsQuery.data ?? []) : [],
    recentModelKeys,
    selectedId,
    draftProject,
    agent,
    pinned: selectedConversation?.pinned ?? false,
    pinOrderError: movePinAction.error?.message,
    snapshot,
    draft: draft.text,
    files: draft.files,
    draftReady: Boolean(storedDraft) && !(metaQuery.error instanceof ProtocolError),
    setDraft: (text: string) => {
      if (storedDraft && text !== storedDraft.text)
        editDraft(storedDraft, { text, textVersion: crypto.randomUUID() })
    },
    addFiles: (files: FileList) => {
      try {
        const added = newAttachments(draft.files, files)
        if (added.length && storedDraft)
          editDraft(storedDraft, { files: [...draft.files, ...added] })
        setActionError(null)
      } catch (error) {
        setActionError(error instanceof Error ? error.message : '无法添加附件。')
      }
    },
    removeFile: (index: number) => {
      if (storedDraft)
        editDraft(storedDraft, { files: draft.files.filter((_, position) => position !== index) })
    },
    attachmentsUnsupported,
    pending,
    active,
    loading,
    canSend,
    sendUnconfirmed: awaitingSend && !waitingForResponse,
    retrySend,
    regenerateDisabled: !canSubmit || awaitingSend,
    error:
      actionError ??
      drafts.error ??
      connection?.error ??
      metaQuery.error?.message ??
      listQuery.error?.message ??
      (projectsEnabled ? projectsQuery.error?.message : null) ??
      (selectedId ? detailQuery.error?.message : null) ??
      (draftSelection ? draftModel.error?.message : null) ??
      null,
    reconnecting: !retryAction.isPending && connection?.status === 'reconnecting',
    selectConversation,
    openDraft,
    createProject: projectsEnabled
      ? (onCreated: (id: string) => void) =>
          execute(() =>
            createProjectAction.mutateAsync(undefined, {
              onSuccess: (id) => {
                if (id) onCreated(id)
              },
            }),
          )
      : undefined,
    chooseModel: (selection: ModelRef) =>
      pending || active
        ? Promise.resolve(false)
        : execute(() => chooseAction.mutateAsync(selection)),
    send,
    regenerate: replyCanRegenerate
      ? () =>
          canSubmit && !awaitingSend
            ? execute(() =>
                regenerateAction.mutateAsync({ id: snapshot.conversation.id, runId: run.id }),
              )
            : Promise.resolve(false)
      : undefined,
    cancel: async () => {
      if (runId && active) await execute(() => cancelAction.mutateAsync())
    },
    decideApproval:
      selectedId &&
      run?.status === 'running' &&
      connection?.status === 'connected' &&
      approvalId &&
      !approvalAction.isPending &&
      !cancelAction.isPending &&
      !retryAction.isPending &&
      approvalId !== unavailableApprovalId
        ? (decision: ApprovalRequest['decision']) =>
            execute(() =>
              approvalAction.mutateAsync({
                id: selectedId,
                runId: run.id,
                request: { approvalId, decision },
              }),
            )
        : undefined,
    rename: (title: string) =>
      selectedId && title.trim()
        ? execute(() => updateAction.mutateAsync({ id: selectedId, changes: { title } }))
        : Promise.resolve(false),
    setPinned: (pinned: boolean) => {
      if (!selectedId || pending) return Promise.resolve(false)
      setChoice(selectedId)
      return execute(() => updateAction.mutateAsync({ id: selectedId, changes: { pinned } }))
    },
    movePinned: (id: string, request: MovePinnedConversationRequest) => {
      if (pending || loading) return Promise.resolve(0)
      setChoice(selectedId)
      return movePinAction.mutateAsync({ id, request }).catch(() => 0)
    },
    remove: () =>
      selectedId ? execute(() => removeAction.mutateAsync(selectedId)) : Promise.resolve(false),
    retry: () => {
      setActionError(null)
      setRunConnection(null)
      retryAction.mutate()
    },
    reconnect,
    refreshMeta,
  }
}
