import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers2,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings2,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import type { Conversation } from '@/api/generated/schemas'
import { BrandWordmark } from '@/components/BrandMark'
import { ResizableSidebar } from '@/components/ResizableSidebar'
import { SearchField } from '@/components/ui/search-field'
import { PinnedConversationList } from '@/features/chat/PinnedConversationList'
import type { useChat } from '@/features/chat/use-chat'
import { settingsLabels, settingsRoutes, type SettingsSection } from '@/features/settings/routes'
import type { AppearanceControls } from '@/features/settings/use-appearance'
import { readScrollTop } from '@/lib/scroll-position'

const settingsLinks = [
  ['models', Layers2],
  ['accounts', UserRound],
  ['appearance', Sun],
] as const

function projectGroupId(projectId: string): string {
  return `project:${projectId}`
}

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

export function Sidebar({
  chat,
  section,
  appearance,
  narrow,
  visible,
  closeButtonRef,
  settingsSearch,
  onOpen,
  onClose,
  onNavigate,
}: {
  chat: ReturnType<typeof useChat>
  section: SettingsSection | null
  appearance: AppearanceControls
  narrow: boolean
  visible: boolean
  closeButtonRef: RefObject<HTMLButtonElement | null>
  settingsSearch: ReactNode
  onOpen: () => void
  onClose: () => void
  onNavigate: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const rail = useRef<HTMLElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const history = useRef<HTMLElement>(null)
  const historyScroll = useRef({ normal: 0, filtered: 0 })
  const projectToFocus = useRef<string | null>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const searching = query !== null
  const filter = query?.trim().toLocaleLowerCase() ?? ''
  const filtering = Boolean(filter)
  const historyVisible = visible && section === null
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
    const modal = dialog.current
    if (narrow && visible && modal && !modal.open) modal.showModal()
    if (!visible && modal?.open) modal.close()
  }, [narrow, visible])

  useLayoutEffect(() => {
    if (searching && historyVisible) searchField.current?.focus({ preventScroll: true })
  }, [searching, historyVisible, narrow])

  useLayoutEffect(() => {
    const list = history.current
    if (list && historyVisible)
      list.scrollTop = historyScroll.current[filter ? 'filtered' : 'normal']
  }, [filter, searching, historyVisible, narrow])

  useLayoutEffect(() => {
    const viewport = history.current
    const sidebar = rail.current
    if (!viewport || !sidebar) return

    const alignList = () => {
      const { offsetWidth, clientWidth } = viewport
      if (offsetWidth)
        sidebar.style.setProperty('--history-scrollbar', `${offsetWidth - clientWidth}px`)
    }
    alignList()
    const observer = new ResizeObserver(alignList)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [narrow])

  useLayoutEffect(() => {
    const id = projectToFocus.current
    if (!id || !historyVisible || actionsDisabled) return
    const target = history.current?.querySelector<HTMLButtonElement>(
      `[data-project-focus="${CSS.escape(id)}"]`,
    )
    if (target) {
      target.focus()
      projectToFocus.current = null
    }
  })

  function changeQuery(next: string | null): void {
    if ((next?.trim().toLocaleLowerCase() ?? '') !== filter) historyScroll.current.filtered = 0
    setQuery(next)
  }

  function closeSearch(): void {
    changeQuery(null)
    searchButton.current?.focus()
  }

  function clearSearch(): void {
    changeQuery('')
    searchField.current?.focus({ preventScroll: true })
  }

  function openChat(): void {
    showChat()
    onNavigate()
  }

  function revealProject(projectId: string): void {
    setCollapsed((current) => ({ ...current, projects: false, [projectGroupId(projectId)]: false }))
    changeQuery(null)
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

  function toggleGroup(id: string) {
    setCollapsed((current) => ({ ...current, [id]: !current[id] }))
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
          onClick={() => toggleGroup(id)}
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
      revealProject(id)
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
              onClick={() => toggleGroup(key)}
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

  const content = (
    <aside
      ref={rail}
      id="app-sidebar"
      className="sidebar"
      aria-label={section ? '设置侧栏' : '会话侧栏'}
    >
      <div className="sidebar-header">
        <BrandWordmark />
        <div className="sidebar-header-actions">
          {section ? (
            settingsSearch
          ) : (
            <button
              ref={searchButton}
              className="icon-button sidebar-search"
              type="button"
              aria-label="搜索对话"
              aria-expanded={searching}
              title="搜索对话"
              onClick={() => (searching ? closeSearch() : changeQuery(''))}
            >
              <Search aria-hidden="true" />
            </button>
          )}
          <button
            ref={closeButtonRef}
            className="icon-button"
            type="button"
            onClick={onClose}
            aria-label={narrow ? '关闭侧栏' : '收起侧栏'}
            title={narrow ? '关闭侧栏' : '收起侧栏'}
          >
            {narrow ? <X aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div className="sidebar-chat" hidden={section !== null}>
        {searching ? (
          <SearchField
            className="history-search"
            ref={searchField}
            aria-label={createProject ? '搜索对话或项目' : '搜索对话标题'}
            placeholder={createProject ? '搜索对话或项目' : '搜索对话'}
            value={query}
            clearLabel="清除搜索词"
            onClear={query ? clearSearch : undefined}
            onChange={(event) => changeQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.stopPropagation()
                closeSearch()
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
                    projectToFocus.current = id
                    revealProject(id)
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
              const key = filtering ? 'filtered' : 'normal'
              historyScroll.current[key] = readScrollTop(
                event.currentTarget,
                historyScroll.current[key],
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
      {section ? (
        <nav className="sidebar-navigation settings-navigation" aria-label="设置分类">
          {settingsLinks.map(([id, Icon]) => (
            <a
              className="sidebar-action"
              key={id}
              href={settingsRoutes[id]}
              aria-current={section === id ? 'page' : undefined}
              onClick={onNavigate}
            >
              <Icon aria-hidden="true" />
              {settingsLabels[id]}
            </a>
          ))}
        </nav>
      ) : null}
      <div className="sidebar-footer">
        {section ? (
          <a href="#/" className="sidebar-action" onClick={onNavigate}>
            <ArrowLeft aria-hidden="true" />
            返回聊天
          </a>
        ) : (
          <a href={settingsRoutes.models} className="sidebar-action" onClick={onNavigate}>
            <Settings2 aria-hidden="true" />
            设置
          </a>
        )}
        <button
          className="icon-button"
          type="button"
          aria-label={appearance.dark ? '切换为浅色' : '切换为深色'}
          title={appearance.dark ? '切换为浅色' : '切换为深色'}
          disabled={appearance.pending}
          onClick={() => void appearance.changeMode(appearance.dark ? 'light' : 'dark')}
        >
          {appearance.dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </button>
        {appearance.themeError && section !== 'appearance' ? (
          <p role="alert">{appearance.themeError}</p>
        ) : null}
      </div>
    </aside>
  )

  return narrow ? (
    <dialog
      ref={dialog}
      className="sidebar-drawer"
      aria-label={section ? '设置导航' : '会话导航'}
      inert={!visible}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      {content}
    </dialog>
  ) : (
    <ResizableSidebar visible={visible}>{content}</ResizableSidebar>
  )
}
