import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { replaceEqualDeep, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ApiRequestError,
  ProtocolError,
  cancelRun,
  commitRunSteers,
  createRunSteer,
  decideApproval,
  deleteConversation,
  deleteProject,
  deleteRunSteer,
  getConversation,
  getGetAcpAgentsQueryKey,
  getGetConversationQueryKey,
  getGetConversationQueryOptions,
  getGetMcpServersQueryKey,
  getGetMetaQueryOptions,
  getGetModelStatusQueryKey,
  getGetModelStatusQueryOptions,
  getListConversationsQueryKey,
  getListConversationsQueryOptions,
  movePinnedConversation,
  regenerateRun,
  selectConversationModel,
  setConversationOption,
  updateConversation,
  updateRunSteer,
  useGetAcpAgents,
  useGetConversation,
  useGetMeta,
  useGetModelStatus,
  useListConversations,
  useListProjects,
  type AcpAgentView,
  type ApprovalRequest,
  type Conversation,
  type ConversationSnapshot,
  type ExecutionMode,
  type ModelRef,
  type MovePinnedConversationRequest,
  type PendingSteer,
  type Project,
  type SetConversationOptionRequest,
  type ThinkingLevel,
  type UpdateConversationRequest,
} from '@/api'
import { BUILTIN_PI_AGENT_ID, isAcpAgentId, normalizeAgentId, type AgentId } from '@/lib'
import {
  clampThinkingLevel,
  modelKey,
  recentModelLimit,
  rememberThinkingLevel,
  savedThinkingLevel,
} from '@/features/models'
import { platform } from '@/platform'
import { isActiveRun, pendingToolApproval } from '../run-events'
import { newAttachments, type NewAttachmentOptions } from '../storage/attachments'
import {
  draftProjectId,
  draftScope,
  draftStorage,
  emptyDraft,
  hasDraftContent,
  isNewDraftScope,
  type DraftContents,
  type StoredDraft,
} from '../storage/draft-storage'
import {
  isBusyActivity,
  readUnreadOutcomes,
  resolveConversationStatus,
  saveUnreadOutcomes,
  type ResolvedConversationStatus,
  type UnreadOutcome,
  type UnreadOutcomeMap,
} from './conversation-activity'
import { listSupportedExecutionModes, resolveExecutionMode } from './execution-mode'
import { projectListOptions, removeProjectFromCache } from './project-queries'
import { rememberSelection, savedSelection, type ProjectRef } from './selection-storage'
import { emptySessionOptions, resolveSessionState } from './session-state'
import { useChatSend } from './use-chat-send'
import { useConversationActivityStream } from './use-conversation-activity-stream'
import { useDrafts } from './use-drafts'
import { latestSnapshot, useRunStream } from './use-run-stream'

const detailMeta = { domain: 'conversation' }
const listKey = getListConversationsQueryKey()
const noModelSelection: ModelRef = { instanceId: '', modelId: '' }
const emptyConversations: Conversation[] = []
const emptyProjects: Project[] = []
const emptyMcpIds: readonly string[] = []
const emptyPendingSteers: PendingSteer[] = []
const emptyAcpProfiles: readonly AcpAgentView[] = []

export interface UnsentNewDraft {
  scope: string
  projectId?: string | undefined
  text: string
  fileCount: number
}

function approvalUnavailable(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'approval_unavailable'
}

export function useChat() {
  const client = useQueryClient()
  const metaQuery = useGetMeta()
  const meta = metaQuery.data ?? null
  const projectsEnabled = Boolean(meta?.capabilities.tools && platform.projects)
  const projectsQuery = useListProjects({
    query: { ...projectListOptions, enabled: projectsEnabled },
  })
  const projects = (projectsEnabled ? projectsQuery.data : undefined) ?? emptyProjects
  const listQuery = useListConversations({ query: { enabled: metaQuery.isSuccess } })
  const conversations = listQuery.data ?? emptyConversations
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
  const [preferredThinkingLevel, setPreferredThinkingLevel] =
    useState<ThinkingLevel>(savedThinkingLevel)
  const draftProject =
    !selectedId && projectForDraft
      ? (projects.find(({ id }) => id === projectForDraft.id) ??
        (projectsQuery.isSuccess ? undefined : projectForDraft))
      : undefined
  const draftKey = draftScope(selectedId, draftProject?.id)
  const activeScope = useRef(draftKey)
  const drafts = useDrafts(draftKey)
  const storedDraft = drafts.draft
  const draft = storedDraft ?? emptyDraft
  const draftProjectRecord = draftProject
    ? projects.find(({ id }) => id === draftProject.id)
    : undefined
  const draftAgentId: AgentId =
    !selectedId && draftProject
      ? normalizeAgentId(draft.agentId ?? draftProjectRecord?.defaultAgentId)
      : BUILTIN_PI_AGENT_ID
  const draftIsAcp = isAcpAgentId(draftAgentId)
  const draftSessionOptions = !selectedId && draftIsAcp ? draft.sessionOptions : undefined
  const draftSelection = selectedId || draftIsAcp ? undefined : draft.selection
  const [actionError, setActionError] = useState<string | null>(null)
  const [unreadOutcomes, setUnreadOutcomes] = useState<UnreadOutcomeMap>(readUnreadOutcomes)
  const [statusAnnouncement, setStatusAnnouncement] = useState('')
  const hasMountedUnread = useRef(false)
  const quickSendTarget = useRef<{ scope: string; text: string } | null>(null)
  const regenerations = useRef(
    new Map<
      string,
      {
        runId: string
        requestId: string
        expectedTarget?: ModelRef
        thinkingLevel?: ThinkingLevel
      }
    >(),
  )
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
  const thinkingLevels = model?.thinkingLevels ?? []
  const thinkingLevel = thinkingLevels.length
    ? clampThinkingLevel(
        thinkingLevels,
        draft.thinkingLevel ?? snapshot?.run?.thinkingLevel ?? preferredThinkingLevel,
      )
    : undefined
  const agent =
    snapshot?.conversation.agent ??
    (draftProject && { projectId: draftProject.id, workspaceName: draftProject.workspaceName })
  const acpEnabled = Boolean(meta?.capabilities.acp)
  const acpQuery = useGetAcpAgents({
    query: {
      enabled:
        acpEnabled &&
        (Boolean(agent) ||
          isAcpAgentId(snapshot?.conversation.agentId) ||
          isAcpAgentId(selectedConversation?.agentId)),
    },
  })
  const acpProfiles = (acpEnabled ? acpQuery.data?.profiles : undefined) ?? emptyAcpProfiles
  const mcpEnabled = Boolean(meta?.capabilities.mcp)
  const mcpStdioEnabled = Boolean(meta?.capabilities.mcpStdio)
  const hasAgent = Boolean(agent)
  const session = useMemo(
    () =>
      resolveSessionState({
        selectedId,
        selectedConversation,
        snapshot,
        meta,
        model,
        hasAgent,
        draftAgentId,
        draftSessionOptions,
        acpEnabled,
        acpProfiles,
        acpLoaded: acpQuery.isSuccess,
        mcpEnabled,
        mcpStdioEnabled,
      }),
    [
      acpEnabled,
      acpProfiles,
      acpQuery.isSuccess,
      draftAgentId,
      draftSessionOptions,
      hasAgent,
      mcpEnabled,
      mcpStdioEnabled,
      meta,
      model,
      selectedConversation,
      selectedId,
      snapshot,
    ],
  )
  const isAcpSession = session.agent.kind === 'acp'
  const sessionOptions = session.options ?? emptySessionOptions
  const agentProject = agent ? projects.find(({ id }) => id === agent.projectId) : undefined
  const projectDefaultAgentId: AgentId | undefined = agentProject?.defaultAgentId
    ? normalizeAgentId(agentProject.defaultAgentId)
    : undefined
  const projectDefaultMcpServerIds =
    agent && agentProject ? (agentProject.mcpServerIds ?? emptyMcpIds) : undefined
  const mcpServerIds = !mcpEnabled
    ? emptyMcpIds
    : selectedId
      ? (snapshot?.conversation.mcpServerIds ?? emptyMcpIds)
      : draft.mcpServerIds !== undefined
        ? draft.mcpServerIds
        : (projectDefaultMcpServerIds ?? emptyMcpIds)
  const supportedExecutionModes = listSupportedExecutionModes(meta?.capabilities)
  const projectDefaultExecutionMode =
    agent && agentProject?.executionMode
      ? resolveExecutionMode(agentProject.executionMode, meta?.capabilities)
      : undefined
  const executionMode = agent
    ? resolveExecutionMode(
        selectedId
          ? snapshot?.conversation.agent?.executionMode
          : (draft.executionMode ?? agentProject?.executionMode),
        meta?.capabilities,
      )
    : undefined
  const run = snapshot?.run
  const active = isActiveRun(run)
  const runId = run?.id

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

  const fetchSnapshot = useCallback(
    (id: string) =>
      client.fetchQuery({
        ...getGetConversationQueryOptions(id),
        meta: detailMeta,
        structuralSharing: latestSnapshot,
      }),
    [client],
  )

  const retryAction = useMutation({
    mutationFn: async () => {
      if (storedDraft && drafts.error) await drafts.flush(storedDraft).catch(() => undefined)
      await client.fetchQuery(getGetMetaQueryOptions())
      await client.fetchQuery(getListConversationsQueryOptions())
      if (projectsEnabled) await client.fetchQuery(projectListOptions)
      const id = selectedRef.current
      if (id) await fetchSnapshot(id)
      if (draftSelection) await client.fetchQuery(getGetModelStatusQueryOptions(draftSelection))
    },
    onError: (error) => setActionError(error.message),
  })

  const clearUnreadOutcomes = useCallback((ids: readonly string[]) => {
    if (!ids.length) return
    setUnreadOutcomes((current) => {
      let changed = false
      const next = { ...current }
      for (const id of ids) {
        if (Object.hasOwn(next, id)) {
          delete next[id]
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [])

  const recordUnreadOutcome = useCallback((id: string, outcome: UnreadOutcome) => {
    setUnreadOutcomes((current) => {
      const existing = current[id]
      if (existing && existing.runId === outcome.runId && existing.kind === outcome.kind) {
        return current
      }
      return { ...current, [id]: outcome }
    })
  }, [])

  const effectiveUnreadOutcomes = useMemo<UnreadOutcomeMap>(() => {
    const keys = Object.keys(unreadOutcomes)
    if (!keys.length) return unreadOutcomes
    const byId = listQuery.isSuccess ? new Map(conversations.map((item) => [item.id, item])) : null
    let changed = false
    const next: UnreadOutcomeMap = {}
    for (const id of keys) {
      const entry = unreadOutcomes[id]!
      if (id === selectedId) {
        changed = true
        continue
      }
      if (byId) {
        const item = byId.get(id)
        if (
          !item ||
          isBusyActivity(item.activity) ||
          (item.activity && item.activity.runId !== entry.runId)
        ) {
          changed = true
          continue
        }
      }
      next[id] = entry
    }
    return changed ? next : unreadOutcomes
  }, [conversations, listQuery.isSuccess, selectedId, unreadOutcomes])

  useEffect(() => {
    if (!hasMountedUnread.current) {
      hasMountedUnread.current = true
      if (effectiveUnreadOutcomes === unreadOutcomes) return
    }
    saveUnreadOutcomes(effectiveUnreadOutcomes)
  }, [effectiveUnreadOutcomes, unreadOutcomes])

  const { connection, reconnect, resetConnection } = useRunStream({
    runId,
    active,
    selectedId,
    selectedRef,
    paused: retryAction.isPending,
  })

  useConversationActivityStream({
    enabled: metaQuery.isSuccess,
    paused: retryAction.isPending,
    onActivityUpdate: (conversationId, activity, previousStatus) => {
      if (!activity) {
        clearUnreadOutcomes([conversationId])
        return
      }
      const list = client.getQueryData<Conversation[]>(listKey)
      const title = list?.find((item) => item.id === conversationId)?.title
      if (isBusyActivity(activity)) {
        clearUnreadOutcomes([conversationId])
        if (
          activity.status === 'waiting_approval' &&
          conversationId !== selectedRef.current &&
          previousStatus !== 'waiting_approval'
        ) {
          setStatusAnnouncement(title ? `「${title}」等待审批` : '有后台对话等待审批')
        }
        return
      }
      if (conversationId === selectedRef.current) return
      if (activity.status === 'completed') {
        recordUnreadOutcome(conversationId, { runId: activity.runId, kind: 'done' })
        setStatusAnnouncement(title ? `「${title}」已完成回复` : '有后台对话已完成回复')
      } else if (activity.status === 'failed' || activity.status === 'interrupted') {
        recordUnreadOutcome(conversationId, { runId: activity.runId, kind: 'failed' })
        setStatusAnnouncement(
          activity.status === 'failed'
            ? title
              ? `「${title}」执行失败`
              : '有后台对话执行失败'
            : title
              ? `「${title}」执行已中断`
              : '有后台对话执行已中断',
        )
      }
    },
  })

  function selectConversation(id: string | null, project?: ProjectRef): void {
    if (id !== null && id === selectedRef.current) return
    const previous = selectedRef.current
    if (previous) void client.cancelQueries({ queryKey: getGetConversationQueryKey(previous) })
    selectedRef.current = id
    activeScope.current = draftScope(id, project?.id)
    setChoice(id)
    setProjectForDraft(project)
    if (id !== null) clearUnreadOutcomes([id])
    resetConnection()
    setActionError(null)
    rememberSelection(id, project)
  }

  async function readConfirmedSnapshot(
    id: string,
    signal?: AbortSignal,
  ): Promise<ConversationSnapshot> {
    const queryKey = getGetConversationQueryKey(id)
    await client.cancelQueries({ queryKey, exact: true })
    // A cancelled Query can resolve with old cache data. The mutation must await
    // its own generated GET response before acknowledging the write.
    return getConversation(id, signal ? { signal } : undefined)
  }

  async function confirmSnapshot(id: string, signal?: AbortSignal): Promise<ConversationSnapshot> {
    const snapshot = await readConfirmedSnapshot(id, signal)
    client.setQueryData(getGetConversationQueryKey(id), snapshot)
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
      client.invalidateQueries({ queryKey: getGetMcpServersQueryKey() }),
      client.invalidateQueries({ queryKey: getGetAcpAgentsQueryKey() }),
    ])
  }, [client, fetchSnapshot])

  function mergeConversationList(
    current: Conversation[] | undefined,
    conversation: Conversation,
    prepend = false,
  ): Conversation[] {
    const list = current ?? []
    const index = list.findIndex((entry) => entry.id === conversation.id)
    if (index < 0 && !prepend) return list
    const next = [...list]
    if (index < 0) next.unshift(conversation)
    else if (conversation.pinned && !list[index]?.pinned) {
      next.splice(index, 1)
      next.unshift(conversation)
    } else next[index] = conversation
    // Pinned rows retain their server order across metadata and activity updates.
    return next.sort(
      (left, right) =>
        Number(right.pinned ?? false) - Number(left.pinned ?? false) ||
        (left.pinned ? 0 : right.updatedAt.localeCompare(left.updatedAt)),
    )
  }

  async function writeConversationList(
    update: Conversation[] | ((current: Conversation[] | undefined) => Conversation[]),
  ) {
    await client.cancelQueries({ queryKey: listKey, exact: true })
    return client.setQueryData<Conversation[]>(listKey, update)
  }

  function updateConversationList(conversation: Conversation, prepend = false) {
    return writeConversationList((current) => mergeConversationList(current, conversation, prepend))
  }

  async function commitConfirmedSend(
    detail: ConversationSnapshot,
    prepend: boolean,
    onCommit: () => void,
  ): Promise<void> {
    const detailKey = getGetConversationQueryKey(detail.conversation.id)
    await Promise.all([
      client.cancelQueries({ queryKey: detailKey, exact: true }),
      client.cancelQueries({ queryKey: listKey, exact: true }),
    ])
    // Commit snapshot, list, and cleared draft in one synchronous turn.
    client.setQueryData<ConversationSnapshot>(
      detailKey,
      (current) => latestSnapshot(current, detail) as ConversationSnapshot,
    )
    client.setQueryData<Conversation[]>(listKey, (current) =>
      mergeConversationList(current, detail.conversation, prepend),
    )
    onCommit()
  }

  function openDraft(project?: ProjectRef, draftFrom?: string, selection?: ModelRef): void {
    const scope = draftScope(null, project?.id)
    quickSendTarget.current = null
    selectConversation(null, project)
    void drafts.load(scope, true).then((current) => {
      const source = draftFrom ? drafts.get(draftScope(draftFrom)) : undefined
      if (!source && !selection) return
      const content = source && !current.text && !current.files.length ? source : current
      drafts.edit(current, {
        text: content.text,
        files: content.files,
        selection: selection ?? current.selection,
        thinkingLevel: content.thinkingLevel ?? current.thinkingLevel,
        pendingRequestId: undefined,
      })
    })
  }

  function openDraftWithText(incomingText: string, project?: ProjectRef): void {
    const trimmed = incomingText.trim()
    if (!trimmed) {
      openDraft(project)
      return
    }
    const scope = draftScope(null, project?.id)
    quickSendTarget.current = null
    selectConversation(null, project)
    void drafts.load(scope, true).then((current) => {
      const nextText = current.text.trim() ? `${current.text.trimEnd()}\n\n${trimmed}` : trimmed
      drafts.edit(current, { text: nextText, pendingRequestId: undefined })
    })
  }

  function quickSend(incomingText: string, project?: ProjectRef): void {
    const trimmed = incomingText.trim()
    if (!trimmed) return
    const scope = draftScope(null, project?.id)
    selectConversation(null, project)
    quickSendTarget.current = { scope, text: trimmed }
    void drafts.load(scope, true).then((current) => {
      if (hasDraftContent(current)) {
        // Never overwrite an existing unsent draft; merge and let the user review before sending.
        quickSendTarget.current = null
        const nextText = current.text.trim() ? `${current.text.trimEnd()}\n\n${trimmed}` : trimmed
        drafts.edit(current, { text: nextText, pendingRequestId: undefined })
        return
      }
      drafts.edit(current, { text: trimmed, pendingRequestId: undefined })
    })
  }

  function editDraft(source: StoredDraft, change: Partial<DraftContents>): void {
    if (!selectedId && choice !== null) selectConversation(null, draftProject)
    drafts.edit(source, { ...change, pendingRequestId: undefined })
  }

  async function discardNewDraft(projectId?: string): Promise<void> {
    if (pending || sending) return
    quickSendTarget.current = null
    await drafts.discard(draftScope(null, projectId))
  }

  async function carryDraftText(fromScope: string, textToCarry: string): Promise<void> {
    if (selectedId || !storedDraft || !textToCarry.trim()) return
    editDraft(storedDraft, { text: textToCarry })
    const source = drafts.get(fromScope)
    if (!source || fromScope === draftKey) return
    if (source.files.length > 0) {
      drafts.edit(source, { text: '', pendingRequestId: undefined })
    } else {
      await drafts.discard(fromScope)
    }
  }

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
        replaceEqualDeep(request.expectedTarget, target) !== request.expectedTarget ||
        request.thinkingLevel !== thinkingLevel
      ) {
        request = {
          runId,
          requestId: crypto.randomUUID(),
          ...(target ? { expectedTarget: target } : {}),
          ...(thinkingLevel ? { thinkingLevel } : {}),
        }
        regenerations.current.set(id, request)
      }
      try {
        await regenerateRun(runId, {
          requestId: request.requestId,
          ...(request.expectedTarget ? { expectedTarget: request.expectedTarget } : {}),
          ...(request.thinkingLevel ? { thinkingLevel: request.thinkingLevel } : {}),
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
      // Refresh immediately if SSE hasn't cleared the pending step yet.
      if (pendingToolApproval(current?.messages.at(-1))?.id === request.approvalId) {
        await confirmSnapshot(id).catch(() => null)
      }
    },
  })

  const patchPendingSteers = (
    conversationId: string,
    targetRunId: string,
    update: (current: readonly PendingSteer[]) => PendingSteer[],
  ) => {
    client.setQueryData<ConversationSnapshot>(
      getGetConversationQueryKey(conversationId),
      (current) => {
        if (!current || current.run?.id !== targetRunId) return current
        const next = update(current.pendingSteers ?? [])
        const { pendingSteers: _oldSteers, ...rest } = current
        return { ...rest, ...(next.length ? { pendingSteers: next } : {}) }
      },
    )
  }

  const steerAction = useMutation({
    mutationFn: async ({
      conversationId,
      targetRunId,
      steerText,
      source,
    }: {
      conversationId: string
      targetRunId: string
      steerText: string
      source: StoredDraft
    }) => {
      const response = await createRunSteer(targetRunId, {
        text: steerText,
        requestId: crypto.randomUUID(),
        mode: 'auto',
      })
      const flushedId = await drafts.flush(source)
      const cleared = await draftStorage.edit(flushedId, {
        text: '',
        files: [],
        pendingRequestId: undefined,
      })
      if (cleared) drafts.publish(cleared)
      patchPendingSteers(conversationId, targetRunId, () => response.pendingSteers)
      return response
    },
  })

  type PendingSteerMutation =
    | { kind: 'edit'; conversationId: string; targetRunId: string; steerId: string; text: string }
    | { kind: 'withdraw'; conversationId: string; targetRunId: string; steerId: string }
    | { kind: 'commit'; conversationId: string; targetRunId: string; steerId?: string }

  const pendingSteerAction = useMutation({
    mutationFn: async (input: PendingSteerMutation) => {
      try {
        if (input.kind === 'edit') {
          const updated = await updateRunSteer(input.targetRunId, input.steerId, {
            text: input.text,
          })
          patchPendingSteers(input.conversationId, input.targetRunId, (list) =>
            list.map((item) => (item.id === input.steerId ? updated : item)),
          )
        } else if (input.kind === 'withdraw') {
          await deleteRunSteer(input.targetRunId, input.steerId)
          patchPendingSteers(input.conversationId, input.targetRunId, (list) =>
            list.filter((item) => item.id !== input.steerId),
          )
        } else {
          const response = await commitRunSteers(
            input.targetRunId,
            input.steerId ? { steerId: input.steerId } : undefined,
          )
          patchPendingSteers(input.conversationId, input.targetRunId, () => response.pendingSteers)
        }
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 'steer_already_committed') {
          await confirmSnapshot(input.conversationId).catch(() => {})
        }
        throw error
      }
    },
  })

  const sessionOptionAction = useMutation({
    mutationFn: async ({ id, request }: { id: string; request: SetConversationOptionRequest }) => {
      const updated = await setConversationOption(id, request)
      await client.cancelQueries({ queryKey: getGetConversationQueryKey(id), exact: true })
      client.setQueryData(getGetConversationQueryKey(id), updated)
      await updateConversationList(updated.conversation)
      void client.invalidateQueries({ queryKey: getGetAcpAgentsQueryKey() })
    },
  })

  const updateAction = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: UpdateConversationRequest }) => {
      const conversation = await updateConversation(id, changes)
      if (
        changes.title !== undefined ||
        changes.executionMode !== undefined ||
        changes.mcpServerIds !== undefined
      ) {
        // Metadata updates do not advance the stream sequence. Discard pre-write streams for the active view.
        if (id === selectedRef.current) reconnect(id)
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
    clearUnreadOutcomes([id])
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

  const removeProjectAction = useMutation({
    mutationFn: async (projectId: string) => {
      await deleteProject(projectId)
      const removedConversationIds = (client.getQueryData<Conversation[]>(listKey) ?? conversations)
        .filter((item) => item.agent?.projectId === projectId)
        .map((item) => item.id)
      const viewingRemovedConversation = Boolean(
        selectedRef.current && removedConversationIds.includes(selectedRef.current),
      )
      const viewingRemovedDraft = !selectedRef.current && projectForDraft?.id === projectId
      const remaining = await writeConversationList((list = []) =>
        list.filter((item) => item.agent?.projectId !== projectId),
      )
      for (const conversationId of removedConversationIds) {
        regenerations.current.delete(conversationId)
        client.removeQueries({ queryKey: getGetConversationQueryKey(conversationId), exact: true })
      }
      clearUnreadOutcomes(removedConversationIds)
      await removeProjectFromCache(client, projectId)
      if (alive.current && (viewingRemovedConversation || viewingRemovedDraft)) {
        selectConversation(remaining?.[0]?.id ?? null)
      }
      const removedDrafts = await drafts.purge([
        draftScope(null, projectId),
        ...removedConversationIds.map((conversationId) => draftScope(conversationId)),
      ])
      void client.invalidateQueries({ queryKey: listKey, exact: true })
      if (!removedDrafts && alive.current) setActionError('项目已移除，本地草稿暂未清理。')
    },
  })

  const text = draft.text.trim()
  const { sending, submit } = useChatSend({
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
  })

  const pending =
    chooseAction.isPending ||
    sending ||
    steerAction.isPending ||
    regenerateAction.isPending ||
    cancelAction.isPending ||
    sessionOptionAction.isPending ||
    updateAction.isPending ||
    movePinAction.isPending ||
    removeAction.isPending ||
    removeProjectAction.isPending ||
    retryAction.isPending
  const loading =
    !metaQuery.isError &&
    (metaQuery.isPending ||
      listQuery.isPending ||
      Boolean(selectedId && detailQuery.isPending) ||
      Boolean(draftSelection && draftModel.isPending) ||
      Boolean(!selectedId && draftIsAcp && acpEnabled && acpQuery.isPending))
  const latestAssistant = snapshot?.messages.at(-1)
  const stepApplying = Boolean(
    active && latestAssistant?.toolSteps?.some((step) => step.status === 'applying'),
  )
  const hasStreamingProse = Boolean(
    active &&
    latestAssistant?.role === 'assistant' &&
    latestAssistant.status === 'streaming' &&
    latestAssistant.content.trim().length > 0,
  )
  const pendingSteers = active
    ? (snapshot?.pendingSteers ?? emptyPendingSteers)
    : emptyPendingSteers
  const reconnecting = !retryAction.isPending && connection?.status === 'reconnecting'
  const canSubmit = !pending && !loading && !active && session.ready
  const canSteerInTurn = Boolean(
    selectedId &&
    active &&
    run?.status === 'running' &&
    !hasStreamingProse &&
    !reconnecting &&
    !pending &&
    !loading &&
    !isAcpSession &&
    session.ready &&
    draft.files.length === 0,
  )
  const canDirectFollowUp = Boolean(
    selectedId &&
    active &&
    run?.status === 'running' &&
    !stepApplying &&
    !reconnecting &&
    !pending &&
    !loading &&
    session.ready,
  )
  const attachmentsUnsupported = Boolean(
    session.ready &&
    !session.capabilities.supportsImages &&
    draft.files.some(({ mimeType }) => mimeType !== 'text/plain'),
  )
  const canSend =
    Boolean(storedDraft && (text || draft.files.length)) &&
    (canSubmit || canSteerInTurn || canDirectFollowUp) &&
    !attachmentsUnsupported

  const triggerQuickSend = useEffectEvent(() => {
    void submit()
  })

  useEffect(() => {
    const target = quickSendTarget.current
    if (!target) return
    if (draftKey !== target.scope) {
      quickSendTarget.current = null
      return
    }
    if (!storedDraft || storedDraft.text !== target.text) return
    if (loading || pending) return
    quickSendTarget.current = null
    if (canSend) triggerQuickSend()
  }, [draftKey, storedDraft, loading, pending, canSend])

  const unsentNewDrafts = useMemo<UnsentNewDraft[]>(() => {
    const projectOrder = new Map(projects.map((project, index) => [project.id, index]))
    const entries: UnsentNewDraft[] = []
    for (const entry of drafts.all.values()) {
      if (!isNewDraftScope(entry.scope) || !hasDraftContent(entry)) continue
      const projectId = draftProjectId(entry.scope)
      if (projectId) {
        if (!projectsEnabled) continue
        if (projectsQuery.isSuccess && !projectOrder.has(projectId)) continue
      }
      entries.push({
        scope: entry.scope,
        ...(projectId ? { projectId } : {}),
        text: entry.text,
        fileCount: entry.files.length,
      })
    }
    return entries.sort((left, right) => {
      if (!left.projectId && right.projectId) return -1
      if (left.projectId && !right.projectId) return 1
      if (left.projectId && right.projectId) {
        return (
          (projectOrder.get(left.projectId) ?? Number.MAX_SAFE_INTEGER) -
          (projectOrder.get(right.projectId) ?? Number.MAX_SAFE_INTEGER)
        )
      }
      return 0
    })
  }, [drafts.all, projects, projectsEnabled, projectsQuery.isSuccess])
  const approvalId = pendingToolApproval(snapshot?.messages.at(-1))?.id
  const unavailableApprovalId =
    approvalAction.isSuccess || approvalUnavailable(approvalAction.error)
      ? approvalAction.variables?.request.approvalId
      : undefined
  const waitingApproval = Boolean(active && approvalId && approvalId !== unavailableApprovalId)
  const sendingNow = sending || steerAction.isPending
  const conversationStatuses = useMemo<ReadonlyMap<string, ResolvedConversationStatus>>(() => {
    const live = {
      selectedId,
      snapshot,
      active,
      sending: sendingNow,
      waitingApproval,
      reconnecting,
    }
    const map = new Map<string, ResolvedConversationStatus>()
    for (const conversation of conversations) {
      map.set(
        conversation.id,
        resolveConversationStatus(conversation, live, effectiveUnreadOutcomes),
      )
    }
    return map
  }, [
    active,
    conversations,
    effectiveUnreadOutcomes,
    reconnecting,
    selectedId,
    sendingNow,
    snapshot,
    waitingApproval,
  ])
  const replyCanRegenerate =
    snapshot &&
    session.capabilities.supportsRegenerate &&
    !snapshot.messages.at(-1)?.toolSteps?.length &&
    run &&
    (run.status === 'completed' || run.status === 'cancelled' || run.status === 'failed')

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

  return {
    meta,
    model,
    thinkingLevels,
    thinkingLevel,
    setThinkingLevel: (level: ThinkingLevel) => {
      setPreferredThinkingLevel(level)
      rememberThinkingLevel(level)
      if (storedDraft) editDraft(storedDraft, { thinkingLevel: level })
    },
    conversations,
    conversationStatuses,
    statusAnnouncement,
    projects,
    projectsEnabled,
    recentModelKeys,
    selectedId,
    draftProject,
    agent,
    session,
    acpEnabled,
    acpProfiles,
    acpProfilesPending: acpQuery.isPending,
    acpProfilesError: acpQuery.isError,
    projectDefaultAgentId,
    sessionOptions,
    isAcpSession,
    setAgentId: (nextAgentId: AgentId) => {
      if (selectedId || !draftProject || !acpEnabled || pending || active || loading) return
      if (!storedDraft) return
      const effectiveDefault = normalizeAgentId(projectDefaultAgentId)
      const nextStored = nextAgentId === effectiveDefault ? undefined : nextAgentId
      editDraft(storedDraft, {
        agentId: nextStored,
        ...(nextAgentId !== session.agent.id ? { sessionOptions: undefined } : {}),
      })
    },
    setSessionOption: (optionId: string, value: string) => {
      if (!isAcpSession || pending || active || loading) return Promise.resolve(false)
      if (!selectedId) {
        if (storedDraft) {
          editDraft(storedDraft, {
            sessionOptions: { ...(draft.sessionOptions ?? {}), [optionId]: value },
          })
        }
        return Promise.resolve(true)
      }
      return execute(() =>
        sessionOptionAction.mutateAsync({ id: selectedId, request: { optionId, value } }),
      )
    },
    mcpEnabled,
    mcpServerIds,
    projectDefaultMcpServerIds,
    setMcpServerIds: (ids: readonly string[]) => {
      if (!session.capabilities.supportsMcp || pending || active || loading)
        return Promise.resolve(false)
      const unique = [...new Set(ids.filter(Boolean))]
      if (!selectedId) {
        if (storedDraft) editDraft(storedDraft, { mcpServerIds: unique })
        return Promise.resolve(true)
      }
      return execute(() =>
        updateAction.mutateAsync({ id: selectedId, changes: { mcpServerIds: unique } }),
      )
    },
    executionMode,
    projectDefaultExecutionMode,
    supportedExecutionModes,
    setExecutionMode: (mode: ExecutionMode) => {
      if (!agent || pending || active || loading) return Promise.resolve(false)
      if (!selectedId) {
        if (storedDraft) editDraft(storedDraft, { executionMode: mode })
        return Promise.resolve(true)
      }
      if (mode === executionMode) return Promise.resolve(true)
      return execute(() =>
        updateAction.mutateAsync({ id: selectedId, changes: { executionMode: mode } }),
      )
    },
    pinned: selectedConversation?.pinned ?? false,
    pinOrderError: movePinAction.error?.message,
    snapshot,
    draft: draft.text,
    files: draft.files,
    unsentNewDrafts,
    draftReady: Boolean(storedDraft) && !(metaQuery.error instanceof ProtocolError),
    setDraft: (text: string) => {
      if (storedDraft && text !== storedDraft.text) editDraft(storedDraft, { text })
    },
    addFiles: (files: FileList | readonly File[], options?: NewAttachmentOptions) => {
      try {
        const current = drafts.get(draftKey) ?? storedDraft
        const currentFiles = current?.files ?? draft.files
        const added = newAttachments(currentFiles, files, options)
        if (added.length && current) editDraft(current, { files: [...currentFiles, ...added] })
        setActionError(null)
      } catch (error) {
        setActionError(error instanceof Error ? error.message : '无法添加附件。')
      }
    },
    removeFile: (index: number) => {
      const current = drafts.get(draftKey) ?? storedDraft
      if (current)
        editDraft(current, { files: current.files.filter((_, position) => position !== index) })
    },
    attachmentsUnsupported,
    sending: sendingNow,
    pending,
    active,
    stepApplying,
    hasStreamingProse,
    pendingSteers,
    canSteerInTurn,
    canDirectFollowUp,
    waitingApproval,
    loading,
    canSend,
    regenerateDisabled: !canSubmit,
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
    reconnecting,
    selectConversation,
    openDraft,
    openDraftWithText,
    quickSend,
    discardNewDraft,
    carryDraftText,
    chooseModel: (selection: ModelRef) =>
      pending || active
        ? Promise.resolve(false)
        : execute(() => chooseAction.mutateAsync(selection)),
    send: async () => {
      if (!canSend) return false
      if (canSteerInTurn && selectedId && run && storedDraft && text) {
        setActionError(null)
        try {
          await steerAction.mutateAsync({
            conversationId: selectedId,
            targetRunId: run.id,
            steerText: text,
            source: storedDraft,
          })
          return true
        } catch (error) {
          // If prose started streaming just as the user hit Enter, seamlessly fall back to cross-turn smooth steer.
          if (error instanceof ApiRequestError && error.code === 'prose_already_streaming') {
            return submit(run.id)
          }
          if (alive.current)
            setActionError(error instanceof Error ? error.message : '插话发送失败，请重试。')
          return false
        }
      }
      return submit(canDirectFollowUp ? run?.id : undefined)
    },
    editPendingSteer:
      selectedId && run?.status === 'running' && !pendingSteerAction.isPending
        ? (steerId: string, text: string) =>
            execute(() =>
              pendingSteerAction.mutateAsync({
                kind: 'edit',
                conversationId: selectedId,
                targetRunId: run.id,
                steerId,
                text,
              }),
            )
        : undefined,
    withdrawPendingSteer:
      selectedId && run?.status === 'running' && !pendingSteerAction.isPending
        ? (steerId: string) =>
            execute(() =>
              pendingSteerAction.mutateAsync({
                kind: 'withdraw',
                conversationId: selectedId,
                targetRunId: run.id,
                steerId,
              }),
            )
        : undefined,
    commitPendingSteers:
      selectedId && run?.status === 'running' && !pendingSteerAction.isPending
        ? (steerId?: string) =>
            execute(() =>
              pendingSteerAction.mutateAsync({
                kind: 'commit',
                conversationId: selectedId,
                targetRunId: run.id,
                ...(steerId ? { steerId } : {}),
              }),
            )
        : undefined,
    regenerate: replyCanRegenerate
      ? () =>
          canSubmit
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
        ? (decision: ApprovalRequest['decision'], optionId?: string) =>
            execute(() =>
              approvalAction.mutateAsync({
                id: selectedId,
                runId: run.id,
                request: {
                  approvalId,
                  decision,
                  ...(optionId ? { optionId } : {}),
                },
              }),
            )
        : undefined,
    rename: (title: string, targetId = selectedId) =>
      targetId && title.trim()
        ? execute(() => updateAction.mutateAsync({ id: targetId, changes: { title } }))
        : Promise.resolve(false),
    setPinned: (pinned: boolean, targetId = selectedId) => {
      if (!targetId || pending) return Promise.resolve(false)
      if (selectedId) setChoice(selectedId)
      return execute(() => updateAction.mutateAsync({ id: targetId, changes: { pinned } }))
    },
    movePinned: (id: string, request: MovePinnedConversationRequest) => {
      if (pending || loading) return Promise.resolve(0)
      setChoice(selectedId)
      return movePinAction.mutateAsync({ id, request }).catch(() => 0)
    },
    remove: (targetId = selectedId) =>
      targetId ? execute(() => removeAction.mutateAsync(targetId)) : Promise.resolve(false),
    removeProject: (projectId: string) => removeProjectAction.mutateAsync(projectId),
    retry: () => {
      setActionError(null)
      resetConnection()
      retryAction.mutate()
    },
    reconnect,
    refreshMeta,
  }
}

export type ChatController = ReturnType<typeof useChat>
