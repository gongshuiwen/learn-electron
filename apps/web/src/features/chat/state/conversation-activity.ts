import type {
  Conversation,
  ConversationActivity,
  ConversationActivityStatus,
  ConversationSnapshot,
} from '@/api'
import { toolLabels, type ToolStep } from '@/features/workbench'

const unreadStorageKey = 'ashore.conversation-unread'
const maxSavedUnreadOutcomes = 200

export type SidebarVisualStatus = 'waiting_approval' | 'failed' | 'running' | 'unread_done'
export type SidebarStatusFilter = 'all' | 'attention' | 'active'
export type UnreadOutcomeKind = 'done' | 'failed'

export interface UnreadOutcome {
  runId: string
  kind: UnreadOutcomeKind
}

export type UnreadOutcomeMap = Record<string, UnreadOutcome>

export interface CurrentConversationLiveState {
  selectedId: string | null
  snapshot: ConversationSnapshot | null
  active: boolean
  sending: boolean
  waitingApproval: boolean
  reconnecting: boolean
}

export interface ResolvedConversationStatus {
  status?: SidebarVisualStatus | undefined
  isBusy: boolean
  detail?: string | undefined
}

export interface ConversationStatusSummary {
  highest?: SidebarVisualStatus | undefined
  waitingApproval: number
  failed: number
  running: number
  unreadDone: number
  attentionCount: number
  activeCount: number
}

const statusPriority: Record<SidebarVisualStatus, number> = {
  waiting_approval: 4,
  failed: 3,
  running: 2,
  unread_done: 1,
}

export function isBusyActivityStatus(status: ConversationActivityStatus | undefined): boolean {
  return status === 'running' || status === 'waiting_approval' || status === 'cancelling'
}

export function isBusyActivity(activity: ConversationActivity | null | undefined): boolean {
  return isBusyActivityStatus(activity?.status)
}

export function sameConversationActivity(
  left: ConversationActivity | null | undefined,
  right: ConversationActivity | null | undefined,
): boolean {
  if (left === right) return true
  if (!left || !right) return false
  return (
    left.status === right.status &&
    left.runId === right.runId &&
    left.updatedAt === right.updatedAt &&
    left.tool === right.tool &&
    left.summary === right.summary
  )
}

export function readUnreadOutcomes(): UnreadOutcomeMap {
  try {
    const raw = localStorage.getItem(unreadStorageKey)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const restored: UnreadOutcomeMap = {}
    for (const [conversationId, value] of Object.entries(parsed).slice(-maxSavedUnreadOutcomes)) {
      if (
        conversationId.length === 0 ||
        conversationId.length > 160 ||
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value)
      ) {
        continue
      }
      const record = value as Record<string, unknown>
      const runId = record.runId
      const kind = record.kind
      if (
        typeof runId === 'string' &&
        runId.length > 0 &&
        runId.length <= 160 &&
        (kind === 'done' || kind === 'failed')
      ) {
        restored[conversationId] = { runId, kind }
      }
    }
    return restored
  } catch {
    return {}
  }
}

export function saveUnreadOutcomes(outcomes: UnreadOutcomeMap): void {
  try {
    const entries = Object.entries(outcomes).slice(-maxSavedUnreadOutcomes)
    if (entries.length) {
      localStorage.setItem(unreadStorageKey, JSON.stringify(Object.fromEntries(entries)))
    } else {
      localStorage.removeItem(unreadStorageKey)
    }
  } catch {
    // Storage is optional for unread indicators.
  }
}

function stepTargetSummary(step: ToolStep): string | undefined {
  if (step.tool === 'mcp_tool') {
    return step.mcp ? `${step.mcp.serverName}/${step.mcp.toolName}` : undefined
  }
  if (step.tool === 'acp_tool') {
    return step.acp?.title ?? step.acp?.toolName ?? step.path
  }
  if (step.tool === 'run_command') {
    const program =
      step.command?.program ??
      (step.approval && 'program' in step.approval ? step.approval.program : undefined)
    const raw = program ?? step.path
    return raw ? raw.split(/[/\\]/u).filter(Boolean).at(-1) : undefined
  }
  return step.path ? step.path.split(/[/\\]/u).filter(Boolean).at(-1) : undefined
}

export function formatActivityDetail(activity: {
  status: ConversationActivityStatus
  tool?: ConversationActivity['tool'] | undefined
  summary?: string | undefined
}): string {
  const toolName = activity.tool ? toolLabels[activity.tool] : undefined
  if (activity.status === 'waiting_approval') {
    if (toolName && activity.summary) return `等待审批 · ${toolName} ${activity.summary}`
    return toolName ? `等待审批 · ${toolName}` : '等待审批'
  }
  if (activity.status === 'cancelling') return '正在停止…'
  if (activity.status === 'running') {
    if (toolName && activity.summary) return `正在${toolName} ${activity.summary}`
    return toolName ? `正在${toolName}…` : '正在生成回复…'
  }
  if (activity.status === 'completed') return '已完成回复'
  if (activity.status === 'failed') return '上次执行失败'
  return '上次执行已中断'
}

function busyStatus(
  status: 'waiting_approval' | 'running',
  detail: string,
): ResolvedConversationStatus {
  return { status, isBusy: true, detail }
}

function resolveActivityRecord(activity: ConversationActivity): ResolvedConversationStatus {
  if (activity.status === 'waiting_approval') {
    return busyStatus('waiting_approval', formatActivityDetail(activity))
  }
  if (activity.status === 'cancelling' || activity.status === 'running') {
    return busyStatus('running', formatActivityDetail(activity))
  }
  return { isBusy: false }
}

function resolveCurrentLiveStatus(
  conversation: Conversation,
  live: CurrentConversationLiveState,
): ResolvedConversationStatus {
  const snapshotMatches = live.snapshot?.conversation.id === conversation.id
  const steps = snapshotMatches ? live.snapshot?.messages.at(-1)?.toolSteps : undefined

  if (live.waitingApproval) {
    const waitingStep = steps?.find((step) => step.status === 'waiting_approval')
    const detail = waitingStep
      ? formatActivityDetail({
          status: 'waiting_approval',
          tool: waitingStep.tool,
          summary: stepTargetSummary(waitingStep),
        })
      : conversation.activity?.status === 'waiting_approval'
        ? formatActivityDetail(conversation.activity)
        : '等待审批'
    return busyStatus('waiting_approval', detail)
  }

  if (live.active || live.sending) {
    if (live.reconnecting) return busyStatus('running', '正在重连…')
    if (snapshotMatches && live.snapshot?.run?.status === 'cancelling') {
      return busyStatus('running', '正在停止…')
    }
    const activeStep = steps
      ? [...steps].reverse().find((step) => step.status === 'running' || step.status === 'applying')
      : undefined
    const detail = activeStep
      ? formatActivityDetail({
          status: 'running',
          tool: activeStep.tool,
          summary: stepTargetSummary(activeStep),
        })
      : conversation.activity?.status === 'running'
        ? formatActivityDetail(conversation.activity)
        : '正在生成回复…'
    return busyStatus('running', detail)
  }

  // While switching to an active conversation before its detail snapshot finishes loading,
  // retain the list-level busy projection to avoid a brief blank flicker.
  if (!snapshotMatches && isBusyActivity(conversation.activity)) {
    return resolveActivityRecord(conversation.activity!)
  }

  return { isBusy: false }
}

export function resolveConversationStatus(
  conversation: Conversation,
  live: CurrentConversationLiveState,
  unreadOutcomes: UnreadOutcomeMap,
): ResolvedConversationStatus {
  if (live.selectedId === conversation.id) {
    return resolveCurrentLiveStatus(conversation, live)
  }

  if (isBusyActivity(conversation.activity)) {
    return resolveActivityRecord(conversation.activity!)
  }

  const unread = unreadOutcomes[conversation.id]
  if (unread && (!conversation.activity || conversation.activity.runId === unread.runId)) {
    if (unread.kind === 'failed') {
      return {
        status: 'failed',
        isBusy: false,
        detail: conversation.activity?.status === 'interrupted' ? '上次执行已中断' : '上次执行失败',
      }
    }
    return { status: 'unread_done', isBusy: false, detail: '已完成回复（未读）' }
  }

  return { isBusy: false }
}

export function matchesStatusFilter(
  status: SidebarVisualStatus | undefined,
  filter: SidebarStatusFilter,
): boolean {
  if (filter === 'all') return true
  if (filter === 'attention') {
    return status === 'waiting_approval' || status === 'failed' || status === 'unread_done'
  }
  return status === 'waiting_approval' || status === 'running'
}

export function aggregateConversationStatuses(
  conversations: readonly Conversation[],
  statuses: ReadonlyMap<string, ResolvedConversationStatus>,
): ConversationStatusSummary {
  let highest: SidebarVisualStatus | undefined
  let waitingApproval = 0
  let failed = 0
  let running = 0
  let unreadDone = 0

  for (const conversation of conversations) {
    const status = statuses.get(conversation.id)?.status
    if (!status) continue
    if (!highest || statusPriority[status] > statusPriority[highest]) {
      highest = status
    }
    if (status === 'waiting_approval') waitingApproval++
    else if (status === 'failed') failed++
    else if (status === 'running') running++
    else unreadDone++
  }

  return {
    ...(highest ? { highest } : {}),
    waitingApproval,
    failed,
    running,
    unreadDone,
    attentionCount: waitingApproval + failed + unreadDone,
    activeCount: waitingApproval + running,
  }
}

export function formatScopeStatusDetail(summary: ConversationStatusSummary): string | undefined {
  const parts: string[] = []
  if (summary.waitingApproval > 0) parts.push(`${summary.waitingApproval} 待审批`)
  if (summary.failed > 0) parts.push(`${summary.failed} 失败`)
  if (summary.running > 0) parts.push(`${summary.running} 进行中`)
  if (summary.unreadDone > 0) parts.push(`${summary.unreadDone} 新完成`)
  if (!parts.length) return undefined
  return parts.slice(0, 2).join(' · ')
}
