import { useCallback, useEffect, useRef, useState } from 'react'
import { replaceEqualDeep, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  useGetMeta,
  useListConversations,
  useListProjects,
  useGetConversation,
  getGetMetaQueryOptions,
  getListConversationsQueryOptions,
  getListProjectsQueryOptions,
  getGetConversationQueryOptions,
  getGetConversationQueryKey,
  getListConversationsQueryKey,
  getConversation,
  createConversation,
  selectConversationModel,
  startRun,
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
  CreateConversationRequest,
  ModelRef,
  ApprovalRequest,
  MovePinnedConversationRequest,
  Run,
  RunEvent,
  UpdateConversationRequest,
} from '@/api/generated/schemas'
import { ApiRequestError } from '@/api/http'
import { modelKey, recentModelLimit } from '@/features/models/catalog'
import { platform } from '@/platform'
import { isActiveRun, listenRunEvents, pendingToolApproval } from './api'
import { encodeAttachment, newAttachments, type DraftAttachment } from './attachments'

const selectionKey = 'learn-electron.chat.selection.v1'
const detailMeta = { domain: 'conversation' }
const listKey = getListConversationsQueryKey()

type CreateOptions = CreateConversationRequest & { draftFrom?: string | null }

interface Draft {
  text: string
  files: readonly DraftAttachment[]
}
const emptyDraft: Draft = { text: '', files: [] }
type SubmissionIntent =
  | { message: string; files: Draft['files'] }
  | { conversationId: string; regenerateFrom: string }
type Submission = {
  intent: SubmissionIntent
  post: () => Promise<Run>
}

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
  const [choice, setChoice] = useState<string | null | undefined>(savedSelection)
  const selectedConversation =
    choice === null
      ? undefined
      : (conversations.find((item) => item.id === choice) ?? conversations[0])
  const selectedId = selectedConversation?.id ?? null
  const selectedRef = useRef<string | null>(null)
  const alive = useRef(true)
  const [drafts, setDrafts] = useState(() => new Map<string | null, Draft>())
  const [recentModelKeys, setRecentModelKeys] = useState<string[]>([])
  const draft = drafts.get(selectedId) ?? emptyDraft
  const [actionError, setActionError] = useState<string | null>(null)
  const [runConnection, setRunConnection] = useState<{
    runId: string
    status: 'connected' | 'reconnecting' | 'failed'
    error?: string
  } | null>(null)
  const stream = useRef<{ conversationId: string; reconnect: () => void } | null>(null)
  const submissions = useRef(new Map<string, Submission>())
  const detailQuery = useGetConversation(selectedId ?? '', {
    query: {
      enabled: Boolean(selectedId) && metaQuery.isSuccess,
      meta: detailMeta,
      structuralSharing: latestSnapshot,
    },
  })
  const snapshot = selectedId ? (detailQuery.data ?? null) : null
  const model = snapshot?.model ?? meta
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
    if (listQuery.isSuccess) rememberSelection(selectedId)
  }, [selectedId, listQuery.isSuccess])

  function selectConversation(id: string | null): void {
    if (id === selectedRef.current) return
    const previous = selectedRef.current
    if (previous) void client.cancelQueries({ queryKey: getGetConversationQueryKey(previous) })
    selectedRef.current = id
    setChoice(id)
    setRunConnection(null)
    setActionError(null)
    rememberSelection(id)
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

  function updateDraft(id: string | null, update: (current: Draft) => Draft): void {
    setDrafts((previous) => {
      const current = previous.get(id) ?? emptyDraft
      const value = update(current)
      if (value === current) return previous
      const next = new Map(previous)
      if (value.text || value.files.length) next.set(id, value)
      else next.delete(id)
      return next
    })
  }

  async function create({ draftFrom, ...request }: CreateOptions = {}): Promise<Conversation> {
    const conversation = await createConversation(request)
    if (draftFrom !== undefined) {
      setDrafts((previous) => {
        const value = previous.get(draftFrom)
        if (!value) return previous
        const next = new Map(previous)
        next.set(conversation.id, value)
        if (draftFrom === null) next.delete(null)
        return next
      })
    }
    await updateConversationList(conversation, true)
    if (alive.current) selectConversation(conversation.id)
    return conversation
  }

  const createAction = useMutation({ mutationFn: create })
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
        return create({ selection, draftFrom: id })
      }
      const detail = await selectConversationModel(id, selection)
      await client.cancelQueries({ queryKey: getGetConversationQueryKey(id) })
      client.setQueryData(getGetConversationQueryKey(id), detail)
      submissions.current.delete(id)
      await updateConversationList(detail.conversation)
      return detail.conversation
    },
    onSuccess: (_conversation, selection) => rememberModel(selection),
  })

  const submitAction = useMutation({
    mutationFn: async (intent: SubmissionIntent) => {
      const target = model?.target
      if (meta?.engine === 'pi' && !target) throw new Error('当前模型不可用，请重新选择。')
      const regenerate = 'regenerateFrom' in intent
      const id = regenerate
        ? intent.conversationId
        : (selectedRef.current ??
          (await create({ draftFrom: null, ...(target ? { selection: target } : {}) })).id)
      let attempt = submissions.current.get(id)
      // Reuse the whole POST after an uncertain write. File objects compare by identity.
      if (!attempt || replaceEqualDeep(attempt.intent, intent) !== attempt.intent) {
        const request = {
          requestId: crypto.randomUUID(),
          ...(target ? { expectedTarget: target } : {}),
        }
        if (regenerate)
          attempt = { intent, post: () => regenerateRun(intent.regenerateFrom, request) }
        else {
          const attachments = await Promise.all(intent.files.map(encodeAttachment))
          const body = {
            ...request,
            message: intent.message,
            ...(attachments.length ? { attachments } : {}),
          }
          attempt = { intent, post: () => startRun(id, body) }
        }
        submissions.current.set(id, attempt)
      }
      try {
        const accepted = await attempt.post()
        if (!regenerate && accepted.target) rememberModel(accepted.target)
      } catch (error) {
        if (!(error instanceof ApiRequestError)) throw error
        const modelChanged =
          error.code === 'engine_not_configured' ||
          error.code === 'connection_changed' ||
          error.code === 'attachment_unsupported'
        const staleReply =
          regenerate &&
          (error.code === 'reply_not_regenerable' || error.code === 'conversation_busy')
        if (!modelChanged && !staleReply) throw error
        if (submissions.current.get(id) === attempt) submissions.current.delete(id)
        const detail = await confirmSnapshot(id).catch(() => null)
        if (error.code === 'engine_not_configured' && detail?.model?.configured === false)
          return false
        throw error
      }
      const detail = await confirmSnapshot(id)
      if (submissions.current.get(id) === attempt) {
        submissions.current.delete(id)
        if (!regenerate)
          updateDraft(id, (current) => ({
            text: current.text.trim() === intent.message ? '' : current.text,
            files: current.files.filter((file) => !intent.files.includes(file)),
          }))
      }
      await updateConversationList(detail.conversation)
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

  const removeAction = useMutation({
    mutationFn: async (id: string) => {
      await deleteConversation(id)
      submissions.current.delete(id)
      updateDraft(id, () => emptyDraft)
      const remaining = await writeConversationList((list = []) =>
        list.filter((item) => item.id !== id),
      )
      client.removeQueries({ queryKey: getGetConversationQueryKey(id), exact: true })
      if (alive.current && selectedRef.current === id)
        selectConversation(remaining?.[0]?.id ?? null)
    },
  })

  const retryAction = useMutation({
    mutationFn: async () => {
      await client.fetchQuery(getGetMetaQueryOptions())
      await client.fetchQuery(getListConversationsQueryOptions())
      if (projectsEnabled) await client.fetchQuery(getListProjectsQueryOptions())
      const id = selectedRef.current
      if (id) await fetchSnapshot(id)
    },
    onError: (error) => setActionError(error.message),
  })

  const pending =
    createAction.isPending ||
    createProjectAction.isPending ||
    chooseAction.isPending ||
    submitAction.isPending ||
    cancelAction.isPending ||
    updateAction.isPending ||
    movePinAction.isPending ||
    removeAction.isPending ||
    retryAction.isPending
  const loading =
    !metaQuery.isError &&
    (metaQuery.isPending || listQuery.isPending || Boolean(selectedId && detailQuery.isPending))
  const text = draft.text.trim()
  const canSubmit = !pending && !loading && !active && Boolean(model?.configured)
  const attachmentsUnsupported = Boolean(
    model?.configured &&
    !model.supportsImages &&
    draft.files.some(({ mimeType }) => mimeType !== 'text/plain'),
  )
  const canSend = Boolean(text || draft.files.length) && canSubmit && !attachmentsUnsupported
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

  function submit(intent: SubmissionIntent): Promise<boolean> {
    if ('message' in intent ? !canSend : !canSubmit) return Promise.resolve(false)
    return execute(() => submitAction.mutateAsync(intent))
  }

  return {
    meta,
    model,
    conversations,
    projects: projectsEnabled ? (projectsQuery.data ?? []) : [],
    recentModelKeys,
    selectedId,
    pinned: selectedConversation?.pinned ?? false,
    pinOrderError: movePinAction.error?.message,
    snapshot,
    draft: draft.text,
    files: draft.files,
    setDraft: (text: string) => updateDraft(selectedId, (current) => ({ ...current, text })),
    addFiles: (files: FileList) => {
      try {
        const added = newAttachments(draft.files, files)
        if (added.length)
          updateDraft(selectedId, (current) => ({
            ...current,
            files: [...current.files, ...added],
          }))
        setActionError(null)
      } catch (error) {
        setActionError(error instanceof Error ? error.message : '无法添加附件。')
      }
    },
    removeFile: (index: number) =>
      updateDraft(selectedId, (current) => ({
        ...current,
        files: current.files.filter((_, position) => position !== index),
      })),
    attachmentsUnsupported,
    pending,
    active,
    loading,
    canSend,
    regenerateDisabled: !canSubmit,
    error:
      actionError ??
      connection?.error ??
      metaQuery.error?.message ??
      listQuery.error?.message ??
      (projectsEnabled ? projectsQuery.error?.message : null) ??
      (selectedId ? detailQuery.error?.message : null) ??
      null,
    reconnecting: !retryAction.isPending && connection?.status === 'reconnecting',
    selectConversation,
    createConversation: (options?: Omit<CreateOptions, 'selection'>) =>
      execute(() => createAction.mutateAsync(options)),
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
    send: () => submit({ message: text, files: draft.files }),
    regenerate: replyCanRegenerate
      ? () => submit({ conversationId: snapshot.conversation.id, regenerateFrom: run.id })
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
