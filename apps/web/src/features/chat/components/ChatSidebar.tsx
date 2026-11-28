import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Folder, FolderOpen, FolderPlus, Plus } from 'lucide-react'
import type { Conversation } from '@/api'
import { readScrollTop, shortcutLabel } from '@/lib'
import type { ChatController } from '../state/use-chat'
import { projectGroupId, type ChatSidebarState } from '../state/use-chat-sidebar'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationRowMenu } from './ConversationRowMenu'
import { PinnedConversationList } from './PinnedConversationList'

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
  const actionsDisabled = chat.loading || chat.pending
  const hasVisibleItems = pinned.length > 0 || projects.length > 0 || recent.length > 0

  useLayoutEffect(() => {
    const list = history.current
    if (list && historyVisible) list.scrollTop = getHistoryScroll()
  }, [historyVisible, narrow, getHistoryScroll])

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
    const title =
      conversation.agent && !inProject
        ? `${conversation.title} · ${conversation.agent.workspaceName}`
        : conversation.title
    const isCurrent = chat.selectedId === conversation.id
    const menuOpen = openMenuId === conversation.id
    return (
      <div
        key={conversation.id}
        className="conversation-row"
        data-conversation-id={conversation.id}
        data-menu-open={menuOpen || undefined}
      >
        <button
          type="button"
          className="conversation-item"
          data-indicator={inProject ? undefined : ''}
          title={title}
          disabled={chat.pending}
          aria-current={isCurrent ? 'page' : undefined}
          aria-description={conversation.pinned ? '已置顶' : undefined}
          onClick={() => {
            chat.selectConversation(conversation.id)
            openChat()
          }}
        >
          <span>{conversation.title}</span>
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
    canToggle = true,
  ) {
    const expanded = isExpanded(id)
    return (
      <div className="history-group">
        {canToggle ? (
          <button
            className="history-group-toggle"
            type="button"
            aria-expanded={expanded}
            aria-controls={`history-${id}`}
            onClick={() => sidebar.toggleGroup(id)}
          >
            {title}
            <ChevronRight aria-hidden="true" />
          </button>
        ) : (
          <span className="history-group-label">{title}</span>
        )}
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
    const containsCurrent = !expanded && items.some((item) => item.id === chat.selectedId)
    const addLabel = `在「${name}」中新建对话`
    const addConversation = () => {
      chat.openDraft({ id, name })
      sidebar.revealProject(id)
      openChat()
    }
    const draftCurrent = chat.draftProject?.id === id
    const Icon = expanded && items.length ? FolderOpen : Folder
    const label = (
      <>
        <Icon aria-hidden="true" />
        <span>{name}</span>
      </>
    )
    return (
      <div className="project-history" key={id} role="group" aria-label={name}>
        <div className="project-heading">
          {items.length ? (
            <button
              type="button"
              className="project-toggle"
              title={name}
              data-project-focus={id}
              aria-expanded={expanded}
              aria-controls={key}
              aria-current={containsCurrent ? 'location' : undefined}
              onClick={() => sidebar.toggleGroup(key)}
            >
              {label}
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
        onScroll={(event) => {
          if (historyVisible) {
            sidebar.saveHistoryScroll(
              readScrollTop(event.currentTarget, sidebar.getHistoryScroll()),
            )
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
            )
          : null}
        {projects.length
          ? renderHistoryGroup('projects', '项目', projects.map(renderProject))
          : null}
        {recent.length || (!chat.loading && !pinned.length && !projects.length)
          ? renderHistoryGroup(
              'recent',
              '对话',
              recent.map((item) => renderConversation(item)),
              recent.length > 0,
            )
          : null}
      </nav>
      {!chat.loading && !hasVisibleItems ? (
        <div className="history-empty">
          <p role="status">暂无对话</p>
        </div>
      ) : null}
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
