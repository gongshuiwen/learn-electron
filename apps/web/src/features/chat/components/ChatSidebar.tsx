import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Folder, FolderOpen, FolderPlus, Plus } from 'lucide-react'
import type { Conversation } from '@/api'
import { readScrollTop, shortcutLabel } from '@/lib'
import { groupRecentConversations } from '../state/conversation-groups'
import type { ChatController } from '../state/use-chat'
import { projectGroupId, type ChatSidebarState } from '../state/use-chat-sidebar'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationRowMenu } from './ConversationRowMenu'
import { PinnedConversationList } from './PinnedConversationList'

type ConversationRunStatus = 'running' | 'waiting_approval'

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

export function ChatSidebar({
  chat,
  sidebar,
  hidden,
  narrow,
  visible,
  onOpen,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  hidden: boolean
  narrow: boolean
  visible: boolean
  onOpen: () => void
  onNavigate: () => void
}) {
  const history = useRef<HTMLElement>(null)
  const handledPinFocus = useRef(0)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [pinFocusTicket, setPinFocusTicket] = useState<{ id: string; seq: number } | null>(null)
  const [dialogAction, setDialogAction] = useState<ConversationDialogAction | null>(null)
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false })
  const { collapsed, getHistoryScroll, focusPendingProject } = sidebar
  const historyVisible = visible && !hidden
  const createProject = chat.createProject
  const pinned: Conversation[] = []
  const recent: Conversation[] = []
  const nonemptyProjects = new Set<string>()
  const projectGroups = new Map(
    chat.projects.map(({ id, name }) => [id, { id, name, items: [] as Conversation[] }]),
  )
  for (const item of chat.conversations) {
    const project = item.agent && projectGroups.get(item.agent.projectId)
    if (project) nonemptyProjects.add(project.id)
    const items = item.pinned ? pinned : (project?.items ?? recent)
    items.push(item)
  }
  const projects = [...projectGroups.values()]
  const recentSections = groupRecentConversations(recent)
  const actionsDisabled = chat.loading || chat.pending
  const hasVisibleItems = pinned.length > 0 || projects.length > 0 || recent.length > 0
  const currentRunStatus: ConversationRunStatus | undefined = chat.selectedId
    ? chat.waitingApproval
      ? 'waiting_approval'
      : chat.active || chat.sending
        ? 'running'
        : undefined
    : undefined

  const syncScrollEdges = useCallback((element: HTMLElement | null) => {
    if (!element) return
    const top = element.scrollTop > 2
    const bottom = element.scrollTop + element.clientHeight < element.scrollHeight - 2
    setScrollEdges((current) =>
      current.top === top && current.bottom === bottom ? current : { top, bottom },
    )
  }, [])

  useLayoutEffect(() => {
    const list = history.current
    if (!list || !historyVisible) return
    list.scrollTop = getHistoryScroll()
    syncScrollEdges(list)
  }, [historyVisible, narrow, getHistoryScroll, syncScrollEdges])

  useEffect(() => {
    const list = history.current
    if (!list || !historyVisible) return
    syncScrollEdges(list)
    const observer = new ResizeObserver(() => syncScrollEdges(list))
    observer.observe(list)
    return () => observer.disconnect()
  }, [historyVisible, chat.conversations, chat.projects, collapsed, syncScrollEdges])

  useLayoutEffect(() => {
    if (historyVisible && !actionsDisabled) focusPendingProject(history.current)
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

  function renderConversation(conversation: Conversation, inProject = false) {
    const isCurrent = chat.selectedId === conversation.id
    const runStatus = isCurrent ? currentRunStatus : undefined
    const showProjectOrigin = Boolean(conversation.pinned && conversation.agent && !inProject)
    const baseTitle =
      conversation.agent && !inProject
        ? `${conversation.title} · ${conversation.agent.workspaceName}`
        : conversation.title
    const statusSuffix =
      runStatus === 'waiting_approval'
        ? '（等待审批）'
        : runStatus === 'running'
          ? '（生成中）'
          : ''
    const title = `${baseTitle}${statusSuffix}`
    const menuOpen = openMenuId === conversation.id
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
          <span className="conversation-item-main">
            {showProjectOrigin ? (
              <Folder className="conversation-project-icon" aria-hidden="true" />
            ) : null}
            <span className="conversation-title">{conversation.title}</span>
            {showProjectOrigin && conversation.agent ? (
              <span className="conversation-workspace" aria-hidden="true">
                {conversation.agent.workspaceName}
              </span>
            ) : null}
          </span>
          {runStatus ? (
            <span className="conversation-status" data-status={runStatus} aria-hidden="true" />
          ) : null}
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
    id: 'pinned' | 'projects' | 'recent',
    title: string,
    children: ReactNode,
    options: { hasCurrent: boolean; runStatus?: ConversationRunStatus | undefined },
  ) {
    const expanded = isExpanded(id)
    const containsCurrent = !expanded && options.hasCurrent
    const collapsedRunStatus = containsCurrent ? options.runStatus : undefined
    return (
      <div className="history-group">
        <button
          className="history-group-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls={`history-${id}`}
          aria-current={containsCurrent ? 'location' : undefined}
          data-run-status={collapsedRunStatus}
          onClick={() => sidebar.toggleGroup(id)}
        >
          <span className="history-group-label">{title}</span>
          <ChevronRight aria-hidden="true" />
        </button>
        <div id={`history-${id}`} className="history-group-items" hidden={!expanded}>
          {children}
        </div>
      </div>
    )
  }

  function renderProject({ id, name, items }: (typeof projects)[number]) {
    const key = projectGroupId(id)
    const empty = !nonemptyProjects.has(id)
    const expanded = empty || isExpanded(key)
    const draftCurrent = chat.draftProject?.id === id
    const hasCurrentItem = items.some((item) => item.id === chat.selectedId)
    const containsCurrent = !expanded && hasCurrentItem
    const collapsedRunStatus = containsCurrent ? currentRunStatus : undefined
    const addLabel = `在「${name}」中新建对话`
    const addConversation = () => {
      chat.openDraft({ id, name })
      sidebar.revealProject(id)
      openChat()
    }
    const Icon = expanded && items.length ? FolderOpen : Folder
    const label = (
      <>
        <Icon aria-hidden="true" />
        <span>{name}</span>
      </>
    )
    return (
      <div className="project-history" key={id} role="group" aria-label={name}>
        <div
          className="project-heading"
          data-draft-current={draftCurrent && !empty ? '' : undefined}
        >
          {items.length ? (
            <button
              type="button"
              className="project-toggle"
              title={name}
              data-project-focus={id}
              aria-expanded={expanded}
              aria-controls={key}
              aria-current={containsCurrent ? 'location' : undefined}
              data-run-status={collapsedRunStatus}
              onClick={() => sidebar.toggleGroup(key)}
            >
              {label}
              <ChevronRight className="project-chevron" aria-hidden="true" />
            </button>
          ) : (
            <span className="project-toggle" title={name}>
              {label}
            </span>
          )}
          {!empty ? (
            <button
              className="icon-button"
              type="button"
              title="新建对话"
              data-project-focus={items.length ? undefined : id}
              aria-label={addLabel}
              aria-current={draftCurrent ? 'page' : undefined}
              disabled={actionsDisabled}
              onClick={addConversation}
            >
              <Plus aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div id={key} className="project-conversations" hidden={!expanded}>
          {empty ? (
            <button
              type="button"
              className={
                draftCurrent
                  ? 'conversation-item project-start selected'
                  : 'conversation-item project-start'
              }
              aria-label={addLabel}
              aria-current={draftCurrent ? 'page' : undefined}
              data-project-focus={id}
              disabled={actionsDisabled}
              onClick={addConversation}
            >
              <Plus aria-hidden="true" />
              <span>新建对话</span>
            </button>
          ) : null}
          {items.map((item) => renderConversation(item, true))}
        </div>
      </div>
    )
  }

  const pinnedHasCurrent = pinned.some((item) => item.id === chat.selectedId)
  const projectsHasCurrentItem = projects.some((project) =>
    project.items.some((item) => item.id === chat.selectedId),
  )
  const projectsHasCurrent =
    projectsHasCurrentItem || projects.some((project) => chat.draftProject?.id === project.id)
  const recentHasCurrent = recent.some((item) => item.id === chat.selectedId)

  return (
    <div className="sidebar-chat" hidden={hidden}>
      <div className="sidebar-navigation">
        <button
          className={
            chat.selectedId || chat.draftProject ? 'sidebar-action' : 'sidebar-action selected'
          }
          type="button"
          title={`新建对话 (${shortcutLabel('N')})`}
          disabled={actionsDisabled}
          onClick={() => {
            openChat()
            chat.openDraft()
          }}
        >
          <Plus aria-hidden="true" />
          新建对话
        </button>
        {createProject ? (
          <button
            className="sidebar-action"
            type="button"
            disabled={actionsDisabled}
            onClick={() => {
              // Close the drawer before showing the system directory chooser.
              onNavigate()
              void createProject((id) => {
                sidebar.scheduleProjectFocus(id)
                sidebar.revealProject(id)
                if (narrow) onOpen()
              })
            }}
          >
            <FolderPlus aria-hidden="true" />
            新建项目
          </button>
        ) : null}
      </div>
      {chat.pinOrderError ? (
        <p className="pin-order-error" role="alert">
          {chat.pinOrderError}
        </p>
      ) : null}
      <nav
        ref={history}
        className="conversation-list"
        aria-label="对话列表"
        data-scrolled-top={scrollEdges.top || undefined}
        data-scrolled-bottom={scrollEdges.bottom || undefined}
        onScroll={(event) => {
          const list = event.currentTarget
          if (historyVisible) {
            sidebar.saveHistoryScroll(readScrollTop(list, sidebar.getHistoryScroll()))
            syncScrollEdges(list)
          }
        }}
      >
        {pinned.length
          ? renderHistoryGroup(
              'pinned',
              '置顶',
              historyVisible && isExpanded('pinned') && pinned.length > 1 ? (
                <PinnedConversationList
                  items={pinned}
                  viewport={history}
                  disabled={actionsDisabled}
                  renderConversation={renderConversation}
                  move={chat.movePinned}
                />
              ) : (
                pinned.map((item) => renderConversation(item))
              ),
              {
                hasCurrent: pinnedHasCurrent,
                runStatus: pinnedHasCurrent ? currentRunStatus : undefined,
              },
            )
          : null}
        {projects.length
          ? renderHistoryGroup('projects', '项目', projects.map(renderProject), {
              hasCurrent: projectsHasCurrent,
              runStatus: projectsHasCurrentItem ? currentRunStatus : undefined,
            })
          : null}
        {recent.length
          ? renderHistoryGroup(
              'recent',
              '对话',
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
              {
                hasCurrent: recentHasCurrent,
                runStatus: recentHasCurrent ? currentRunStatus : undefined,
              },
            )
          : null}
        {!chat.loading && !hasVisibleItems ? (
          <div className="history-empty">
            <p role="status">暂无对话</p>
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
