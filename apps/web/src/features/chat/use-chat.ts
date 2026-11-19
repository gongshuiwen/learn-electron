import { useCallback, useEffect, useRef, useState } from 'react'
import { replaceEqualDeep, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  useGetMeta,
  useListConversations,
  useGetConversation,
  getGetMetaQueryOptions,
  getListConversationsQueryOptions,
  getGetConversationQueryOptions,
  getGetConversationQueryKey,
  getListConversationsQueryKey,
  getConversation,
  createConversation,
  selectConversationModel,
  startRun,
  cancelRun,
  decideApproval,
  updateConversation,
  deleteConversation,
} from '@/api/generated/client'
import type {
  Conversation,
  ConversationSnapshot,
  ModelRef,
  ApprovalRequest,
  RunEvent,
  UpdateConversationRequest,
} from '@/api/generated/schemas'
import { ApiRequestError } from '@/api/http'
import { platform } from '@/platform'
import { isActiveRun, listenRunEvents } from './api'

const selectionKey = 'learn-electron.chat.selection.v1'
const detailMeta = { domain: 'conversation' }

function savedSelection(): string | undefined {
  try {
    return localStorage.getItem(selectionKey) ?? undefined
  } catch {
    return undefined
  }
}

function rememberSelection(id: string | null): void {
  try {
    if (id) localStorage.setItem(selectionKey, id)
    else localStorage.removeItem(selectionKey)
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

function pendingApprovalId(snapshot: ConversationSnapshot | null | undefined): string | undefined {
  const step = snapshot?.messages.at(-1)?.toolSteps?.at(-1)
  return step?.status === 'waiting_approval' ? step.approval?.id : undefined
}

function applyEvent(
  current: ConversationSnapshot | undefined,
  event: RunEvent,
): ConversationSnapshot | undefined {
  if (event.type === 'snapshot') return event.snapshot
  if (
    !current ||
    current.conversation.id !== event.conversationId ||
    event.sequence <= current.sequence
  )
    return current
  if (event.type === 'message.delta')
    return {
      ...current,
      sequence: event.sequence,
      messages: current.messages.map((message) =>
        message.id === event.messageId
          ? { ...message, content: message.content + event.delta }
          : message,
      ),
    }
  if (event.type === 'message.completed')
    return {
      ...current,
      sequence: event.sequence,
      messages: current.messages.some((message) => message.id === event.message.id)
        ? current.messages.map((message) =>
            message.id === event.message.id ? event.message : message,
          )
        : [...current.messages, event.message],
    }
  if (event.type === 'message.tools_updated')
    return {
      ...current,
      sequence: event.sequence,
      messages: current.messages.map((message) =>
        message.id === event.messageId ? { ...message, toolSteps: event.toolSteps } : message,
      ),
    }
  return { ...current, sequence: event.sequence, run: event.run }
}

export function useChat() {
  const client = useQueryClient()
  const metaQuery = useGetMeta()
  const listQuery = useListConversations({ query: { enabled: metaQuery.isSuccess } })
  const conversations = listQuery.data ?? []
  const [choice, setChoice] = useState<string | null | undefined>(savedSelection)
  const selectedConversation =
    choice === null
      ? undefined
      : (conversations.find((item) => item.id === choice) ?? conversations[0])
  const selectedId = selectedConversation?.id ?? null
  const selectedRef = useRef<string | null>(null)
  const alive = useRef(true)
  const [actionError, setActionError] = useState<string | null>(null)
  const [connection, setConnection] = useState<'idle' | 'connected' | 'reconnecting'>('idle')
  const [reconnect, setReconnect] = useState(0)
  const stream = useRef<{ conversationId: string; controller: AbortController } | null>(null)
  const submission = useRef<{
    conversationId: string
    message: string
    requestId: string
    expectedTarget: ModelRef | null
  } | null>(null)
  const detailQuery = useGetConversation(selectedId ?? '', {
    query: {
      enabled: Boolean(selectedId) && metaQuery.isSuccess,
      meta: detailMeta,
      structuralSharing: latestSnapshot,
    },
  })
  const meta = metaQuery.data ?? null
  const snapshot = selectedId ? (detailQuery.data ?? null) : null
  const model = snapshot?.model ?? meta
  const active = isActiveRun(snapshot?.run)
  const runId = snapshot?.run?.id

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    selectedRef.current = selectedId
    if (listQuery.isSuccess) rememberSelection(selectedId)
  }, [selectedId, listQuery.isSuccess])

  const selectConversation = useCallback(
    (id: string | null) => {
      if (id === selectedRef.current) return
      const previous = selectedRef.current
      if (previous) void client.cancelQueries({ queryKey: getGetConversationQueryKey(previous) })
      selectedRef.current = id
      submission.current = null
      setChoice(id)
      setActionError(null)
      rememberSelection(id)
    },
    [client],
  )

  const fetchSnapshot = useCallback(
    (id: string) =>
      client.fetchQuery({
        ...getGetConversationQueryOptions(id),
        meta: detailMeta,
        structuralSharing: latestSnapshot,
      }),
    [client],
  )

  async function confirmSnapshot(id: string): Promise<ConversationSnapshot> {
    const queryKey = getGetConversationQueryKey(id)
    await client.cancelQueries({ queryKey, exact: true })
    // A cancelled Query can resolve with old cache data. The mutation must await
    // its own generated GET response before acknowledging the write.
    const snapshot = await getConversation(id)
    client.setQueryData(queryKey, snapshot)
    return snapshot
  }

  const refreshMeta = useCallback(async () => {
    const id = selectedRef.current
    await Promise.all([
      client.fetchQuery(getGetMetaQueryOptions()),
      id ? fetchSnapshot(id) : Promise.resolve(),
    ])
  }, [client, fetchSnapshot])

  async function updateConversationList(
    conversation: Conversation,
    prepend = false,
  ): Promise<void> {
    await client.cancelQueries({ queryKey: getListConversationsQueryKey(), exact: true })
    client.setQueryData(getListConversationsQueryKey(), (list: Conversation[] | undefined) => {
      const current = list ?? []
      const next = current.some((entry) => entry.id === conversation.id)
        ? current.map((entry) => (entry.id === conversation.id ? conversation : entry))
        : prepend
          ? [conversation, ...current]
          : current
      return [...next].sort(
        (left, right) =>
          Number(right.pinned ?? false) - Number(left.pinned ?? false) ||
          right.updatedAt.localeCompare(left.updatedAt),
      )
    })
  }

  async function create(selection?: ModelRef): Promise<Conversation> {
    const conversation = await createConversation(selection ? { selection } : {})
    await updateConversationList(conversation, true)
    if (alive.current) selectConversation(conversation.id)
    return conversation
  }

  const createAction = useMutation({ mutationFn: create })
  const createAgentAction = useMutation({
    mutationFn: async () => {
      const id = await platform.createReadOnlyAgent?.()
      if (!id) return false
      const detail = await fetchSnapshot(id)
      await updateConversationList(detail.conversation, true)
      if (alive.current) selectConversation(id)
      return true
    },
  })
  const chooseAction = useMutation({
    mutationFn: async (selection: ModelRef) => {
      const id = selectedRef.current
      if (!id || snapshot?.conversation.binding || snapshot?.messages.length) {
        if (snapshot?.conversation.agent) throw new Error('请新建 Agent 会话后切换模型')
        return create(selection)
      }
      const detail = await selectConversationModel(id, selection)
      await client.cancelQueries({ queryKey: getGetConversationQueryKey(id) })
      client.setQueryData(getGetConversationQueryKey(id), detail)
      submission.current = null
      await updateConversationList(detail.conversation)
      return detail.conversation
    },
  })

  const sendAction = useMutation({
    mutationFn: async (text: string) => {
      if (meta?.engine === 'pi' && !model?.target) throw new Error('当前模型不可用，请重新选择。')
      let id = selectedRef.current
      if (!id) id = (await create(model?.target ?? undefined)).id
      // A lost POST response must reuse the submission ID on the next attempt.
      const attempt =
        submission.current?.conversationId === id && submission.current.message === text
          ? submission.current
          : {
              conversationId: id,
              message: text,
              requestId: crypto.randomUUID(),
              expectedTarget: model?.target ?? null,
            }
      submission.current = attempt
      try {
        await startRun(id, {
          message: text,
          requestId: attempt.requestId,
          ...(attempt.expectedTarget ? { expectedTarget: attempt.expectedTarget } : {}),
        })
        const detail = await confirmSnapshot(id)
        if (submission.current === attempt) submission.current = null
        await updateConversationList(detail.conversation)
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 'connection_changed')
          submission.current = null
        throw error
      }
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
        if (error instanceof ApiRequestError && error.code === 'approval_unavailable')
          await confirmSnapshot(id).catch(() => {})
        throw error
      }
      const current = client.getQueryData<ConversationSnapshot>(getGetConversationQueryKey(id))
      // A saved decision can also arrive through SSE or a reconnect.
      if (pendingApprovalId(current) === request.approvalId)
        await confirmSnapshot(id).catch(() => {})
    },
  })

  const updateAction = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: UpdateConversationRequest }) => {
      const conversation = await updateConversation(id, changes)
      if (changes.title !== undefined) {
        // Titles do not advance the stream sequence. Discard pre-write streams too.
        if (stream.current?.conversationId === id) {
          stream.current.controller.abort()
          setReconnect((value) => value + 1)
        }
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

  const removeAction = useMutation({
    mutationFn: async (id: string) => {
      await deleteConversation(id)
      await client.cancelQueries({ queryKey: getListConversationsQueryKey(), exact: true })
      const remaining = (
        client.getQueryData<Conversation[]>(getListConversationsQueryKey()) ?? []
      ).filter((item) => item.id !== id)
      client.setQueryData(getListConversationsQueryKey(), remaining)
      client.removeQueries({ queryKey: getGetConversationQueryKey(id), exact: true })
      if (alive.current && selectedRef.current === id) selectConversation(remaining[0]?.id ?? null)
    },
  })

  const retryAction = useMutation({
    mutationFn: async () => {
      await client.fetchQuery(getGetMetaQueryOptions())
      await client.fetchQuery(getListConversationsQueryOptions())
      const id = selectedRef.current
      if (id) await fetchSnapshot(id)
    },
    onError: (error) => setActionError(error.message),
  })

  const pending =
    createAction.isPending ||
    createAgentAction.isPending ||
    chooseAction.isPending ||
    sendAction.isPending ||
    cancelAction.isPending ||
    updateAction.isPending ||
    removeAction.isPending ||
    retryAction.isPending

  useEffect(() => {
    if (!runId || !active || !selectedId || retryAction.isPending) return
    const controller = new AbortController()
    const id = selectedId
    const subscription = { conversationId: id, controller }
    stream.current = subscription
    void listenRunEvents(runId, controller.signal, {
      onEvent: (event) => {
        if (selectedRef.current !== id || event.conversationId !== id) return
        setConnection('connected')
        client.setQueryData(
          getGetConversationQueryKey(id),
          (current: ConversationSnapshot | undefined) => applyEvent(current, event),
        )
      },
      onConnection: setConnection,
      onError: (error) => setActionError(error.message),
    })
    return () => {
      controller.abort()
      if (stream.current === subscription) stream.current = null
    }
  }, [runId, active, selectedId, reconnect, client, retryAction.isPending])

  async function execute(operation: () => Promise<unknown>): Promise<boolean> {
    setActionError(null)
    try {
      await operation()
      return true
    } catch (error) {
      if (alive.current)
        setActionError(error instanceof Error ? error.message : '操作失败，请重试。')
      return false
    }
  }

  async function createReadOnlyAgent(): Promise<boolean> {
    let created = false
    await execute(async () => {
      created = await createAgentAction.mutateAsync()
    })
    return created
  }

  return {
    meta,
    model,
    conversations,
    selectedId,
    pinned: selectedConversation?.pinned ?? false,
    snapshot,
    pending,
    active,
    loading:
      !metaQuery.isError &&
      (metaQuery.isPending || listQuery.isPending || Boolean(selectedId && detailQuery.isPending)),
    error:
      actionError ??
      metaQuery.error?.message ??
      listQuery.error?.message ??
      (selectedId ? detailQuery.error?.message : null) ??
      null,
    connection,
    selectConversation,
    createConversation: (selection?: ModelRef) =>
      execute(() => createAction.mutateAsync(selection)),
    createReadOnlyAgent:
      meta?.capabilities.tools && platform.createReadOnlyAgent ? createReadOnlyAgent : undefined,
    chooseModel: (selection: ModelRef) =>
      pending || active
        ? Promise.resolve(false)
        : execute(() => chooseAction.mutateAsync(selection)),
    send: (message: string) =>
      !message.trim() || pending || active || !model?.configured
        ? Promise.resolve(false)
        : execute(() => sendAction.mutateAsync(message.trim())),
    cancel: async () => {
      if (runId && active) await execute(() => cancelAction.mutateAsync())
    },
    decideApproval:
      runId &&
      selectedId &&
      snapshot.run?.status === 'running' &&
      !approvalAction.isPending &&
      !cancelAction.isPending &&
      (!approvalAction.isSuccess ||
        approvalAction.variables.request.approvalId !== pendingApprovalId(snapshot))
        ? (request: ApprovalRequest) =>
            execute(() => approvalAction.mutateAsync({ id: selectedId, runId, request }))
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
    remove: () =>
      selectedId ? execute(() => removeAction.mutateAsync(selectedId)) : Promise.resolve(false),
    retry: () => {
      setActionError(null)
      retryAction.mutate()
    },
    reconnect: () => setReconnect((value) => value + 1),
    refreshMeta,
  }
}
