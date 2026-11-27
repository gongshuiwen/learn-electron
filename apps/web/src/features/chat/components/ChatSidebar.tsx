import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { ChevronDown, Folder, FolderOpen, FolderPlus, Plus } from 'lucide-react'
import type { Conversation } from '@/api'
import { SearchField } from '@/components'
import { readScrollTop } from '@/lib'
import type { ChatController } from '../state/use-chat'
import { projectGroupId, type ChatSidebarState } from '../state/use-chat-sidebar'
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
  railRef,
  onOpen,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  hidden: boolean
  narrow: boolean
  visible: boolean
  railRef: RefObject<HTMLElement | null>
  onOpen: () => void
  onNavigate: () => void
}) {
  const searchField = useRef<HTMLInputElement>(null)
  const history = useRef<HTMLElement>(null)
  const { query, searching, filter, filtering, collapsed, getHistoryScroll, focusPendingProject } =
    sidebar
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
    if (
      filtering &&
      !`${item.title} ${item.agent?.workspaceName ?? ''}`.toLocaleLowerCase().includes(filter)
    )
      continue
    const items = item.pinned ? pinned : (project?.items ?? recent)
    items.push(item)
  }
  const projects = [...projectGroups.values()].filter(
    ({ name, items }) => !filtering || items.length || name.toLocaleLowerCase().includes(filter),
  )
  const actionsDisabled = chat.loading || chat.pending

  useLayoutEffect(() => {
    if (searching && historyVisible) searchField.current?.focus({ preventScroll: true })
  }, [searching, historyVisible, narrow])

  useLayoutEffect(() => {
    const list = history.current
    if (list && historyVisible) list.scrollTop = getHistoryScroll(Boolean(filter))
  }, [filter, searching, historyVisible, narrow, getHistoryScroll])

  useLayoutEffect(() => {
    const viewport = history.current
    const rail = railRef.current
    if (!viewport || !rail) return

    const alignList = () => {
      const { offsetWidth, clientWidth } = viewport
      if (offsetWidth)
        rail.style.setProperty('--history-scrollbar', `${offsetWidth - clientWidth}px`)
    }
    alignList()
    const observer = new ResizeObserver(alignList)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [narrow, railRef])

  useLayoutEffect(() => {
    if (historyVisible && !actionsDisabled) focusPendingProject(history.current)
  })

  function clearSearch(): void {
    sidebar.changeQuery('')
    searchField.current?.focus({ preventScroll: true })
  }

  function openChat(): void {
    showChat()
    onNavigate()
  }

  function renderConversation(conversation: Conversation, inProject = false) {
    return (
      <button
        key={conversation.id}
        type="button"
        className="conversation-item"
        title={conversation.title}
        disabled={chat.pending}
        aria-current={chat.selectedId === conversation.id ? 'page' : undefined}
        aria-description={conversation.pinned ? '已置顶' : undefined}
        onClick={() => {
          chat.selectConversation(conversation.id)
          openChat()
        }}
      >
        {conversation.agent && !inProject ? <Folder aria-hidden="true" /> : null}
        <span>{conversation.title}</span>
      </button>
    )
  }

  function isExpanded(id: string): boolean {
    return filtering || !collapsed[id]
  }

  function renderHistoryGroup(
    id: 'pinned' | 'projects' | 'recent',
    title: string,
    children: ReactNode,
  ) {
    const expanded = isExpanded(id)
    return (
      <div className="history-group">
        <button
          className="history-group-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls={`history-${id}`}
          disabled={filtering}
          onClick={() => sidebar.toggleGroup(id)}
        >
          {title}
          <ChevronDown aria-hidden="true" />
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
    const containsCurrent = !expanded && items.some((item) => item.id === chat.selectedId)
    const addLabel = `在 ${name} 中新建会话`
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
          {items.length && !filtering ? (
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
          {!filtering && !empty ? (
            <button
              className="icon-button"
              type="button"
              title="新建会话"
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
          {empty && !filtering ? (
            <button
              type="button"
              className={
                draftCurrent
                  ? 'sidebar-action project-start selected'
                  : 'sidebar-action project-start'
              }
              aria-label={addLabel}
              aria-current={draftCurrent ? 'page' : undefined}
              data-project-focus={id}
              disabled={actionsDisabled}
              onClick={addConversation}
            >
              <Plus aria-hidden="true" />
              新建会话
            </button>
          ) : null}
          {items.map((item) => renderConversation(item, true))}
        </div>
      </div>
    )
  }

  return (
    <div className="sidebar-chat" hidden={hidden}>
      {searching ? (
        <SearchField
          className="history-search"
          ref={searchField}
          aria-label={createProject ? '搜索对话或项目' : '搜索对话标题'}
          placeholder={createProject ? '搜索对话或项目' : '搜索对话'}
          value={query ?? ''}
          clearLabel="清除搜索词"
          onClear={query ? clearSearch : undefined}
          onChange={(event) => sidebar.changeQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.stopPropagation()
              sidebar.closeSearch()
            }
          }}
        />
      ) : null}
      {!filtering ? (
        <div className="sidebar-navigation">
          <button
            className={
              chat.selectedId || chat.draftProject ? 'sidebar-action' : 'sidebar-action selected'
            }
            type="button"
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
      ) : null}
      {chat.pinOrderError ? (
        <p className="pin-order-error" role="alert">
          {chat.pinOrderError}
        </p>
      ) : null}
      <nav
        ref={history}
        className="conversation-list"
        data-filtering={filtering || undefined}
        aria-label="对话列表"
        onScroll={(event) => {
          if (historyVisible) {
            sidebar.saveHistoryScroll(
              filtering,
              readScrollTop(event.currentTarget, sidebar.getHistoryScroll(filtering)),
            )
          }
        }}
      >
        {pinned.length
          ? renderHistoryGroup(
              'pinned',
              '置顶',
              historyVisible && !filtering && isExpanded('pinned') && pinned.length > 1 ? (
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
        {recent.length
          ? renderHistoryGroup(
              'recent',
              '对话',
              recent.map((item) => renderConversation(item)),
            )
          : null}
        {!chat.loading && !pinned.length && !projects.length && !recent.length ? (
          <div className="history-empty">
            <p role="status">{filtering ? '没有匹配的对话' : '还没有对话'}</p>
            {filtering ? (
              <button type="button" className="recovery-action" onClick={clearSearch}>
                清除搜索
              </button>
            ) : null}
          </div>
        ) : null}
      </nav>
    </div>
  )
}
