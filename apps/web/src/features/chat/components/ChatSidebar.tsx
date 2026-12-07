import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Conversation, Project } from '@/api'
import { SidebarChevronRightIcon, SidebarComposeIcon } from '@/components'
import { newConversationShortcutLabel, readScrollTop, shortcutLabel } from '@/lib'
import { platform } from '@/platform'
import { toolLabels } from '../state/artifacts'
import { groupRecentConversations } from '../state/conversation-groups'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import {
  deriveSidebarContext,
  filterConversationsByScope,
  useScrollEdges,
  type ChatSidebarState,
  type SidebarRunStatus,
} from '../state/use-chat-sidebar'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationRowMenu } from './ConversationRowMenu'
import { PinnedConversationList } from './PinnedConversationList'

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

function liveStatusSummary(chat: ChatController, status: SidebarRunStatus): string {
  const latestMessage = chat.snapshot?.messages.at(-1)
  if (status === 'waiting_approval') {
    const step = latestMessage?.toolSteps?.find((item) => item.status === 'waiting_approval')
    return step ? `等待审批 · ${toolLabels[step.tool]}` : '等待审批'
  }
  const latestStep = latestMessage?.toolSteps?.at(-1)
  if (latestStep && (latestStep.status === 'running' || latestStep.status === 'applying')) {
    return `正在${toolLabels[latestStep.tool]}…`
  }
  return '正在生成回复…'
}

export function ChatSidebar({
  chat,
  sidebar,
  projectBadges,
  hidden,
  narrow,
  visible,
  onOpenDraft,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  hidden: boolean
  narrow: boolean
  visible: boolean
  onOpenDraft?: ((project?: Project) => void) | undefined
  onNavigate: () => void
}) {
  const history = useRef<HTMLElement>(null)
  const handledPinFocus = useRef(0)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [pinFocusTicket, setPinFocusTicket] = useState<{ id: string; seq: number } | null>(null)
  const [dialogAction, setDialogAction] = useState<ConversationDialogAction | null>(null)
  const { collapsed, getHistoryScroll, focusPendingProject } = sidebar
  const historyVisible = visible && !hidden
  const {
    activeScope,
    activeProjectId,
    activeProject,
    runStatus: currentRunStatus,
  } = deriveSidebarContext(chat, sidebar.scope)
  const badges = useMemo(
    () => projectBadges ?? computeSmartProjectBadges(chat.projects),
    [projectBadges, chat.projects],
  )
  const projectNames = new Map(chat.projects.map(({ id, name }) => [id, name]))

  const scopedConversations = filterConversationsByScope(
    chat.conversations,
    activeScope,
    activeProjectId,
  )

  const pinned: Conversation[] = []
  const recent: Conversation[] = []
  for (const item of scopedConversations) {
    if (item.pinned) pinned.push(item)
    else recent.push(item)
  }

  const recentSections = groupRecentConversations(recent)
  const actionsDisabled = chat.loading || chat.pending
  const hasVisibleItems = Boolean(pinned.length > 0 || recent.length > 0)
  const scopedDrafts = (chat.unsentNewDrafts ?? []).filter((entry) => {
    if (activeScope === 'pinned') return false
    if (activeScope === 'all') return true
    if (activeScope === 'general') return !entry.projectId
    return entry.projectId === activeProjectId
  })

  const collapsedCount = Object.values(collapsed).filter(Boolean).length
  const { edges: scrollEdges, sync: syncScrollEdges } = useScrollEdges(
    history,
    historyVisible,
    `${activeScope}:${scopedConversations.length}:${scopedDrafts.length}:${collapsedCount}`,
  )

  useLayoutEffect(() => {
    const list = history.current
    if (!list || !historyVisible) return
    list.scrollTop = getHistoryScroll(activeScope)
    syncScrollEdges(list)
  }, [historyVisible, narrow, activeScope, getHistoryScroll, syncScrollEdges])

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
    const runStatus = isCurrent ? currentRunStatus : undefined
    const showProjectOrigin = Boolean(
      conversation.agent && activeScope !== `project:${conversation.agent.projectId}`,
    )
    const projectName =
      showProjectOrigin && conversation.agent
        ? (projectNames.get(conversation.agent.projectId) ?? conversation.agent.workspaceName)
        : undefined
    const projectHue =
      showProjectOrigin && conversation.agent
        ? badges.get(conversation.agent.projectId)?.hue
        : undefined
    const baseTitle = projectName ? `${conversation.title} · ${projectName}` : conversation.title
    const statusSuffix =
      runStatus === 'waiting_approval'
        ? '（等待审批）'
        : runStatus === 'running'
          ? '（生成中）'
          : ''
    const title = `${baseTitle}${statusSuffix}`
    const menuOpen = openMenuId === conversation.id
    const summary = runStatus ? liveStatusSummary(chat, runStatus) : null

    return (
      <div
        key={conversation.id}
        className="conversation-row"
        data-conversation-id={conversation.id}
        data-menu-open={menuOpen || undefined}
        data-run-status={runStatus}
      >
        <button
          type="button"
          className="conversation-item"
          title={title}
          disabled={chat.pending}
          aria-current={isCurrent ? 'page' : undefined}
          aria-description={conversation.pinned ? '已置顶' : undefined}
          onClick={() => {
            chat.selectConversation(conversation.id)
            openChat()
          }}
        >
          <span className="conversation-item-content">
            <span className="conversation-item-main">
              {runStatus ? (
                <span className="conversation-status" data-status={runStatus} aria-hidden="true" />
              ) : null}
              <span className="conversation-title">{conversation.title}</span>
              {!summary && projectName ? (
                <span className="conversation-workspace" data-hue={projectHue} aria-hidden="true">
                  {projectName}
                </span>
              ) : null}
            </span>
            {summary ? (
              <span className="conversation-live-meta" aria-hidden="true">
                <span className="conversation-live-summary" data-status={runStatus}>
                  {summary}
                </span>
                {projectName ? (
                  <span className="conversation-workspace" data-hue={projectHue}>
                    {projectName}
                  </span>
                ) : null}
              </span>
            ) : null}
          </span>
        </button>
        <ConversationRowMenu
          conversation={conversation}
          disabled={chat.pending}
          deleteDisabled={chat.pending || (isCurrent && chat.active)}
          deleteDisabledReason={isCurrent && chat.active ? '生成期间无法删除对话' : undefined}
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
  ) {
    const expanded = isExpanded(id)
    const containsCurrent = !expanded && hasCurrent
    return (
      <div className="history-group">
        <button
          className="history-group-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls={`history-${id}`}
          aria-current={containsCurrent ? 'location' : undefined}
          onClick={() => sidebar.toggleGroup(id)}
        >
          <span className="history-group-label">
            <span>{title}</span>
            <span className="history-group-count" aria-hidden="true">
              {count}
            </span>
          </span>
          <SidebarChevronRightIcon />
        </button>
        <div id={`history-${id}`} className="history-group-items" hidden={!expanded}>
          {children}
        </div>
      </div>
    )
  }

  const pinnedHasCurrent = pinned.some((item) => item.id === chat.selectedId)
  const recentHasCurrent = recent.some((item) => item.id === chat.selectedId)
  const pinnedListNode =
    historyVisible && (activeScope === 'pinned' || isExpanded('pinned')) && pinned.length > 1 ? (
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

  return (
    <div className="sidebar-chat" hidden={hidden}>
      {chat.pinOrderError ? (
        <p className="pin-order-error" role="alert">
          {chat.pinOrderError}
        </p>
      ) : null}
      <nav
        ref={history}
        className="conversation-list scroll-fade-y"
        aria-label="对话列表"
        data-scrolled-top={scrollEdges.top || undefined}
        data-scrolled-bottom={scrollEdges.bottom || undefined}
        onScroll={(event) => {
          const list = event.currentTarget
          if (historyVisible) {
            sidebar.saveHistoryScroll(
              readScrollTop(list, sidebar.getHistoryScroll(activeScope)),
              activeScope,
            )
            syncScrollEdges(list)
          }
        }}
      >
        {scopedDrafts.length > 0 ? (
          <section className="sidebar-drafts" aria-label="未发送草稿">
            <div className="sidebar-drafts-heading" aria-hidden="true">
              未发送草稿
            </div>
            <div className="sidebar-draft-items">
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
                    className="sidebar-draft-row"
                    data-draft-scope={entry.scope}
                  >
                    <button
                      type="button"
                      className="sidebar-draft-item"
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
                      <span className="sidebar-draft-content">
                        <SidebarComposeIcon className="sidebar-draft-icon" />
                        <span className="sidebar-draft-preview">{preview}</span>
                        {scopeTag ? (
                          <span
                            className="conversation-workspace"
                            data-hue={project ? badges.get(project.id)?.hue : undefined}
                            aria-hidden="true"
                          >
                            {scopeTag}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-button sidebar-draft-discard"
                      aria-label={project ? `清空「${project.name}」的草稿` : '清空普通对话草稿'}
                      title="清空草稿"
                      disabled={actionsDisabled || chat.sending}
                      onClick={() => void chat.discardNewDraft(entry.projectId)}
                    >
                      <X aria-hidden="true" />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}
        {activeScope === 'pinned' ? (
          pinned.length ? (
            <div className="history-group-items">{pinnedListNode}</div>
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
                        <div className="history-time-label" aria-hidden="true">
                          {section.label}
                        </div>
                        <div className="history-time-items">
                          {section.items.map((item) => renderConversation(item))}
                        </div>
                      </div>
                    ) : (
                      section.items.map((item) => renderConversation(item))
                    ),
                  ),
                  recentHasCurrent,
                )
              : null}
          </>
        )}

        {!chat.loading && !hasVisibleItems ? (
          <div className="history-empty">
            <p role="status">{emptyMessage}</p>
            <p className="history-empty-hint">{emptyHint}</p>
          </div>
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
