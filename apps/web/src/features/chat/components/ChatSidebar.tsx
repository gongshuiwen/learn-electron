import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Conversation, Project } from '@/api'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  SidebarChevronRightIcon,
  SidebarComposeIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components'
import { cn, newConversationShortcutLabel, readScrollTop, shortcutLabel } from '@/lib'
import { platform } from '@/platform'
import {
  aggregateConversationStatuses,
  matchesStatusFilter,
  type ResolvedConversationStatus,
  type SidebarStatusFilter,
  type SidebarVisualStatus,
} from '../state/conversation-activity'
import { groupRecentConversations } from '../state/conversation-groups'
import type { ChatController } from '../state/use-chat'
import {
  deriveSidebarContext,
  filterConversationsByScope,
  type ChatSidebarState,
} from '../state/use-chat-sidebar'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationRowMenu } from './ConversationRowMenu'
import { ConversationStatusGlyph } from './ConversationStatusGlyph'
import { PinnedConversationList } from './PinnedConversationList'

const emptyStatuses: ReadonlyMap<string, ResolvedConversationStatus> = new Map()

const conversationWorkspaceClass =
  'conversation-workspace max-w-[36%] shrink-0 truncate text-xs leading-4 font-normal text-muted-foreground transition-opacity duration-100'

const activeFilterUnderlineClass =
  'underline decoration-foreground/45 decoration-[1.5px] underline-offset-[5px]'

const collapsedGroupDotClass =
  'size-1.5 shrink-0 rounded-full data-[status=waiting_approval]:bg-warning data-[status=failed]:bg-destructive-text data-[status=running]:bg-primary-text data-[status=unread_done]:bg-success motion-safe:data-[status=waiting_approval]:animate-status-pulse motion-safe:data-[status=running]:animate-status-pulse forced-colors:border forced-colors:border-[CanvasText]'

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

export function ChatSidebar({
  chat,
  sidebar,
  hidden,
  narrow,
  visible,
  onOpenDraft,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  hidden: boolean
  narrow: boolean
  visible: boolean
  onOpenDraft?: ((project?: Project) => void) | undefined
  onNavigate: () => void
}) {
  const history = useRef<HTMLElement>(null)
  const handledPinFocus = useRef(0)
  const descPrefix = useId()
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [pinFocusTicket, setPinFocusTicket] = useState<{ id: string; seq: number } | null>(null)
  const [dialogAction, setDialogAction] = useState<ConversationDialogAction | null>(null)
  const { collapsed, getHistoryScroll, focusPendingProject, statusFilter, setStatusFilter } =
    sidebar
  const historyVisible = visible && !hidden
  const { activeScope, activeProjectId, activeProject } = deriveSidebarContext(chat, sidebar.scope)
  const statuses = chat.conversationStatuses ?? emptyStatuses
  const projectNames = new Map(chat.projects.map(({ id, name }) => [id, name]))

  const scopedConversations = useMemo(
    () => filterConversationsByScope(chat.conversations, activeScope, activeProjectId),
    [chat.conversations, activeScope, activeProjectId],
  )

  const scopedSummary = useMemo(
    () => aggregateConversationStatuses(scopedConversations, statuses),
    [scopedConversations, statuses],
  )
  const hasFilterableStatus = scopedSummary.attentionCount > 0 || scopedSummary.activeCount > 0
  const effectiveFilter: SidebarStatusFilter = hasFilterableStatus ? statusFilter : 'all'

  useEffect(() => {
    if (!hasFilterableStatus && statusFilter !== 'all') {
      setStatusFilter('all')
    }
  }, [hasFilterableStatus, statusFilter, setStatusFilter])

  const filteredConversations = useMemo(
    () =>
      effectiveFilter === 'all'
        ? scopedConversations
        : scopedConversations.filter((item) =>
            matchesStatusFilter(statuses.get(item.id)?.status, effectiveFilter),
          ),
    [scopedConversations, effectiveFilter, statuses],
  )

  const pinned: Conversation[] = []
  const recent: Conversation[] = []
  for (const item of filteredConversations) {
    if (item.pinned) pinned.push(item)
    else recent.push(item)
  }

  const recentSections = groupRecentConversations(recent)
  const actionsDisabled = chat.loading || chat.pending
  const hasVisibleItems = Boolean(pinned.length > 0 || recent.length > 0)
  const scopedDrafts =
    effectiveFilter === 'all'
      ? (chat.unsentNewDrafts ?? []).filter((entry) => {
          if (activeScope === 'pinned') return false
          if (activeScope === 'all') return true
          if (activeScope === 'general') return !entry.projectId
          return entry.projectId === activeProjectId
        })
      : []

  useLayoutEffect(() => {
    const list = history.current
    if (!list || !historyVisible) return
    list.scrollTop = getHistoryScroll(activeScope)
  }, [historyVisible, narrow, activeScope, getHistoryScroll])

  useLayoutEffect(() => {
    if (historyVisible && !actionsDisabled)
      focusPendingProject(
        history.current?.closest<HTMLElement>('.sidebar-shell') ??
          history.current?.closest<HTMLElement>('.sidebar') ??
          history.current?.parentElement ??
          null,
      )
  })

  useEffect(() => {
    if (
      !pinFocusTicket ||
      pinFocusTicket.seq === handledPinFocus.current ||
      !historyVisible ||
      actionsDisabled
    ) {
      return
    }
    handledPinFocus.current = pinFocusTicket.seq
    const list = history.current
    if (!list) return
    const active = document.activeElement
    if (active && active !== document.body && !list.contains(active)) return
    const row = Array.from(list.querySelectorAll<HTMLElement>('.conversation-row'))
      .find((element) => element.dataset.conversationId === pinFocusTicket.id)
      ?.querySelector<HTMLButtonElement>(':scope > .conversation-item')
    if (!row || row.disabled || !row.getClientRects().length) return
    row.scrollIntoView({ block: 'nearest' })
    row.focus({ preventScroll: true })
  }, [pinFocusTicket, historyVisible, actionsDisabled])

  function openChat(): void {
    showChat()
    onNavigate()
  }

  function renderConversation(conversation: Conversation) {
    const isCurrent = chat.selectedId === conversation.id
    const resolvedStatus = statuses.get(conversation.id)
    const visualStatus = resolvedStatus?.status
    const isBusy = Boolean(resolvedStatus?.isBusy)
    const showProjectOrigin = Boolean(
      conversation.agent && activeScope !== `project:${conversation.agent.projectId}`,
    )
    const projectName =
      showProjectOrigin && conversation.agent
        ? (projectNames.get(conversation.agent.projectId) ?? conversation.agent.workspaceName)
        : undefined
    const baseTitle = projectName ? `${conversation.title} · ${projectName}` : conversation.title
    const menuOpen = openMenuId === conversation.id
    const statusDescId = resolvedStatus?.detail ? `${descPrefix}-${conversation.id}` : undefined

    const button = (
      <button
        type="button"
        className={cn(
          'conversation-item flex w-full min-w-0 items-center gap-1.5 rounded-lg text-start leading-normal transition-[background-color,color,box-shadow] duration-100',
          (visualStatus === 'waiting_approval' || visualStatus === 'unread_done') &&
            'text-foreground',
        )}
        title={resolvedStatus?.detail ? undefined : baseTitle}
        disabled={chat.pending}
        aria-current={isCurrent ? 'page' : undefined}
        aria-description={conversation.pinned ? '已置顶' : undefined}
        aria-describedby={statusDescId}
        onClick={() => {
          chat.selectConversation(conversation.id)
          openChat()
        }}
      >
        <span className="conversation-item-content flex min-w-0 flex-1 items-center gap-2">
          <span data-slot="conversation-title" className="min-w-0 flex-1 truncate">
            {conversation.title}
          </span>
          {visualStatus ? (
            <span className="conversation-status-slot inline-flex shrink-0 items-center justify-center transition-opacity duration-100">
              <ConversationStatusGlyph status={visualStatus} />
            </span>
          ) : projectName ? (
            <span className={conversationWorkspaceClass} aria-hidden="true">
              {projectName}
            </span>
          ) : null}
        </span>
      </button>
    )

    return (
      <div
        key={conversation.id}
        className="conversation-row relative min-w-0"
        data-conversation-id={conversation.id}
        data-menu-open={menuOpen || undefined}
        data-run-status={visualStatus}
      >
        {resolvedStatus?.detail ? (
          <Tooltip disabled={menuOpen}>
            <TooltipTrigger render={button} />
            <TooltipContent side="right" sideOffset={8} data-slot="conversation-status-tooltip">
              <span className="line-clamp-2 leading-4 font-medium wrap-anywhere">
                {conversation.title}
              </span>
              <span className="truncate text-xs leading-4 opacity-80">
                {projectName ? `${resolvedStatus.detail} · ${projectName}` : resolvedStatus.detail}
              </span>
            </TooltipContent>
          </Tooltip>
        ) : (
          button
        )}
        {statusDescId && resolvedStatus?.detail ? (
          <span id={statusDescId} className="sr-only">
            {resolvedStatus.detail}
          </span>
        ) : null}
        <ConversationRowMenu
          conversation={conversation}
          disabled={chat.pending}
          deleteDisabled={chat.pending || isBusy}
          deleteDisabledReason={isBusy ? '生成期间无法删除对话' : undefined}
          onOpenChange={(open) =>
            setOpenMenuId((current) =>
              open ? conversation.id : current === conversation.id ? null : current,
            )
          }
          onRename={() =>
            setDialogAction({ kind: 'rename', id: conversation.id, title: conversation.title })
          }
          onTogglePin={() => {
            void chat.setPinned(!conversation.pinned, conversation.id).then((ok) => {
              if (ok) {
                setPinFocusTicket((current) => ({
                  id: conversation.id,
                  seq: (current?.seq ?? 0) + 1,
                }))
              }
            })
          }}
          onDelete={() =>
            setDialogAction({ kind: 'delete', id: conversation.id, title: conversation.title })
          }
        />
      </div>
    )
  }

  function isExpanded(id: string): boolean {
    return !collapsed[id]
  }

  function renderHistoryGroup(
    id: 'pinned' | 'recent',
    title: string,
    count: number,
    children: ReactNode,
    hasCurrent: boolean,
    groupStatus: SidebarVisualStatus | undefined,
  ) {
    const expanded = isExpanded(id)
    const containsCurrent = !expanded && hasCurrent
    const collapsedStatus = !expanded ? groupStatus : undefined
    return (
      <Collapsible
        open={expanded}
        onOpenChange={() => sidebar.toggleGroup(id)}
        data-slot="history-group"
        className="space-y-0.5"
      >
        <CollapsibleTrigger
          className="history-group-toggle flex min-h-(--history-heading-height) w-full min-w-0 items-center justify-between rounded-md ps-(--sidebar-row-inset) pe-2 text-start text-xs font-medium tracking-[0.02em] text-muted-foreground transition-colors duration-100 enabled:hover:bg-foreground/5 enabled:hover:text-foreground [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:opacity-75 [&>svg]:transition-transform [&>svg]:duration-100 aria-expanded:[&>svg]:rotate-90"
          aria-current={containsCurrent ? 'location' : undefined}
          data-group-status={collapsedStatus}
        >
          <span className="history-group-label inline-flex min-w-0 items-center gap-1.5">
            <span>{title}</span>
            <span
              className="history-group-count shrink-0 text-xs leading-4 font-medium tracking-normal text-muted-foreground tabular-nums"
              aria-hidden="true"
            >
              {count}
            </span>
            {collapsedStatus ? (
              <span
                className={collapsedGroupDotClass}
                data-status={collapsedStatus}
                aria-hidden="true"
              />
            ) : null}
          </span>
          <SidebarChevronRightIcon />
        </CollapsibleTrigger>
        <CollapsibleContent id={`history-${id}`} className="grid grid-cols-1 gap-0.5">
          {children}
        </CollapsibleContent>
      </Collapsible>
    )
  }

  const pinnedHasCurrent = pinned.some((item) => item.id === chat.selectedId)
  const recentHasCurrent = recent.some((item) => item.id === chat.selectedId)
  const pinnedGroupStatus = aggregateConversationStatuses(pinned, statuses).highest
  const recentGroupStatus = aggregateConversationStatuses(recent, statuses).highest
  const pinnedListNode =
    effectiveFilter === 'all' &&
    historyVisible &&
    (activeScope === 'pinned' || isExpanded('pinned')) &&
    pinned.length > 1 ? (
      <PinnedConversationList
        items={pinned}
        viewport={history}
        disabled={actionsDisabled}
        renderConversation={(item) => renderConversation(item)}
        move={chat.movePinned}
      />
    ) : (
      pinned.map((item) => renderConversation(item))
    )

  const composeShortcut = newConversationShortcutLabel(platform.kind === 'desktop')
  const searchShortcut = shortcutLabel('K')
  const emptyMessage =
    activeScope === 'pinned'
      ? '暂无置顶对话'
      : activeProject
        ? '此项目暂无对话'
        : activeScope === 'general'
          ? '暂无普通对话'
          : '暂无对话'
  const emptyHint =
    activeScope === 'pinned'
      ? '在会话菜单中可将常用对话置顶'
      : activeProject
        ? `按 ${composeShortcut} 在此项目新建对话`
        : `按 ${composeShortcut} 新建对话，或按 ${searchShortcut} 检索历史`

  const filterOptions: Array<{
    value: SidebarStatusFilter
    label: string
    count?: number
    warningDot?: boolean
  }> = [
    { value: 'all', label: '全部' },
    ...(scopedSummary.attentionCount > 0 || effectiveFilter === 'attention'
      ? [
          {
            value: 'attention' as const,
            label: '待关注',
            count: scopedSummary.attentionCount,
            warningDot: scopedSummary.waitingApproval > 0,
          },
        ]
      : []),
    ...(scopedSummary.activeCount > 0 || effectiveFilter === 'active'
      ? [{ value: 'active' as const, label: '进行中', count: scopedSummary.activeCount }]
      : []),
  ]

  return (
    <div className="sidebar-chat flex min-h-0 flex-1 flex-col" hidden={hidden}>
      {chat.pinOrderError ? (
        <p className="px-3 py-2 text-xs text-destructive-text" role="alert">
          {chat.pinOrderError}
        </p>
      ) : null}
      <span className="sr-only" role="status" aria-live="polite">
        {chat.statusAnnouncement ?? ''}
      </span>
      {hasFilterableStatus ? (
        <div
          role="group"
          aria-label="按会话状态筛选"
          data-slot="sidebar-status-filter"
          className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-[calc(var(--sidebar-edge-inset)+var(--sidebar-row-inset))] pt-2 pb-1 text-xs leading-4 select-none"
        >
          {filterOptions.map((option, index) => {
            const selected = effectiveFilter === option.value
            return (
              <span key={option.value} className="contents">
                {index > 0 ? (
                  <span className="text-muted-foreground/45" aria-hidden="true">
                    ·
                  </span>
                ) : null}
                <button
                  type="button"
                  data-filter={option.value}
                  aria-pressed={selected}
                  className={cn(
                    '-my-1 inline-flex shrink-0 items-center gap-1 rounded-xs py-1 transition-colors duration-100 pointer-coarse:-my-1 pointer-coarse:py-2',
                    selected
                      ? 'font-medium text-foreground'
                      : 'font-normal text-muted-foreground hover:text-foreground',
                  )}
                  onClick={() => setStatusFilter(option.value)}
                >
                  {option.warningDot ? (
                    <span
                      className="size-[5px] shrink-0 rounded-full bg-warning"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={cn(
                      'inline-flex items-center gap-1',
                      selected && activeFilterUnderlineClass,
                    )}
                  >
                    <span>{option.label}</span>
                    {option.count !== undefined ? (
                      <span className={cn('tabular-nums', selected ? 'opacity-90' : 'opacity-75')}>
                        {option.count}
                      </span>
                    ) : null}
                  </span>
                </button>
              </span>
            )
          })}
        </div>
      ) : null}
      <nav
        ref={history}
        className={cn(
          'conversation-list scroll-fade-y relative min-h-0 flex-1 space-y-3 overflow-y-auto',
          hasFilterableStatus && 'mt-0.5',
        )}
        aria-label="对话列表"
        onScroll={(event) => {
          const list = event.currentTarget
          if (historyVisible) {
            sidebar.saveHistoryScroll(
              readScrollTop(list, sidebar.getHistoryScroll(activeScope)),
              activeScope,
            )
          }
        }}
      >
        {scopedDrafts.length > 0 ? (
          <section className="space-y-1 pb-1" aria-label="未发送草稿">
            <div
              className="px-(--sidebar-row-inset) text-xs leading-4 font-medium tracking-[0.02em] text-primary-text opacity-85 select-none"
              aria-hidden="true"
            >
              未发送草稿
            </div>
            <div className="grid grid-cols-1 gap-1">
              {scopedDrafts.map((entry) => {
                const project = entry.projectId
                  ? chat.projects.find((item) => item.id === entry.projectId)
                  : undefined
                const isCurrentDraft =
                  !chat.selectedId &&
                  (entry.projectId ? chat.draftProject?.id === entry.projectId : !chat.draftProject)
                const preview =
                  entry.text.trim().split(/\r?\n/u, 1)[0] || `待发送附件（${entry.fileCount}）`
                const scopeTag =
                  activeScope === 'all'
                    ? (project?.name ?? (chat.projects.length > 0 ? '普通对话' : undefined))
                    : undefined
                const label = project ? `草稿（${project.name}）：${preview}` : `草稿：${preview}`
                return (
                  <div
                    key={entry.scope}
                    className="sidebar-draft-row relative min-w-0"
                    data-draft-scope={entry.scope}
                  >
                    <button
                      type="button"
                      className="sidebar-draft-item relative flex w-full min-w-0 items-center rounded-lg text-start leading-normal text-foreground transition-[background-color,border-color,box-shadow] duration-100"
                      aria-label={label}
                      aria-current={isCurrentDraft ? 'page' : undefined}
                      title={scopeTag ? `${preview} · ${scopeTag}` : preview}
                      disabled={actionsDisabled}
                      onClick={() => {
                        if (onOpenDraft) onOpenDraft(project)
                        else chat.openDraft(project)
                        openChat()
                      }}
                    >
                      <span className="sidebar-draft-content flex min-w-0 flex-1 items-center gap-1.5">
                        <SidebarComposeIcon className="size-[15px] shrink-0 text-primary-text" />
                        <span className="min-w-0 flex-1 truncate">{preview}</span>
                        {scopeTag ? (
                          <span className={conversationWorkspaceClass} aria-hidden="true">
                            {scopeTag}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="sidebar-draft-discard text-muted-foreground transition-[opacity,background-color,color] enabled:hover:bg-foreground/8 enabled:active:bg-foreground/[12.5%]"
                      aria-label={project ? `清空「${project.name}」的草稿` : '清空普通对话草稿'}
                      title="清空草稿"
                      disabled={actionsDisabled || chat.sending}
                      onClick={() => void chat.discardNewDraft(entry.projectId)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}
        {activeScope === 'pinned' ? (
          pinned.length ? (
            <div className="grid grid-cols-1 gap-0.5">{pinnedListNode}</div>
          ) : null
        ) : (
          <>
            {pinned.length
              ? renderHistoryGroup(
                  'pinned',
                  '置顶',
                  pinned.length,
                  pinnedListNode,
                  pinnedHasCurrent,
                  pinnedGroupStatus,
                )
              : null}
            {recent.length
              ? renderHistoryGroup(
                  'recent',
                  activeProject ? '项目对话' : '对话',
                  recent.length,
                  recentSections.map((section) =>
                    section.label ? (
                      <div
                        key={section.id}
                        className="history-time-section"
                        role="group"
                        aria-label={section.label}
                      >
                        <div
                          className="px-(--sidebar-row-inset) pt-px pb-1 text-xs leading-4 text-muted-foreground select-none"
                          aria-hidden="true"
                        >
                          {section.label}
                        </div>
                        <div className="grid grid-cols-1 gap-0.5">
                          {section.items.map((item) => renderConversation(item))}
                        </div>
                      </div>
                    ) : (
                      section.items.map((item) => renderConversation(item))
                    ),
                  ),
                  recentHasCurrent,
                  recentGroupStatus,
                )
              : null}
          </>
        )}

        {!chat.loading && !hasVisibleItems ? (
          effectiveFilter !== 'all' ? (
            <div className="px-(--sidebar-row-inset) pt-2.5 pb-[18px] text-sm leading-[1.7] text-muted-foreground">
              <p role="status">
                {effectiveFilter === 'attention' ? '当前没有待关注的对话' : '当前没有进行中的对话'}
              </p>
              <button
                type="button"
                className="mt-1 text-xs leading-5 font-medium text-primary-text transition-opacity duration-100 hover:opacity-80"
                onClick={() => setStatusFilter('all')}
              >
                查看全部
              </button>
            </div>
          ) : (
            <div className="px-(--sidebar-row-inset) pt-2.5 pb-[18px] text-sm leading-[1.7] text-muted-foreground">
              <p role="status">{emptyMessage}</p>
              <p className="mt-1 text-xs leading-[1.6] text-muted-foreground">{emptyHint}</p>
            </div>
          )
        ) : null}
      </nav>
      {dialogAction ? (
        <ConversationActionDialog
          action={dialogAction}
          pending={chat.pending}
          error={chat.error}
          onRename={chat.rename}
          onDelete={chat.remove}
          onClose={() => setDialogAction(null)}
        />
      ) : null}
    </div>
  )
}
