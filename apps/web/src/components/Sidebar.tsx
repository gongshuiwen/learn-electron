import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Folder,
  FolderPlus,
  Layers2,
  Moon,
  PanelLeftClose,
  Pin,
  Plus,
  Search,
  Settings2,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import type { Conversation } from '@/api/generated/schemas'
import { SearchField } from '@/components/ui/search-field'
import { PinnedConversationList } from '@/features/chat/PinnedConversationList'
import type { useChat } from '@/features/chat/use-chat'
import { settingsRoutes, type SettingsSection } from '@/features/settings/routes'
import type { AppearanceControls } from '@/features/settings/use-appearance'

const settingsLinks = [
  ['models', Layers2, '模型'],
  ['accounts', UserRound, '账户'],
  ['appearance', Sun, '外观'],
] as const

type HistoryGroup = { title: string; items: Conversation[]; projectId?: string }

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
  onOpen,
  onClose,
  onNavigate,
}: {
  chat: ReturnType<typeof useChat>
  section: SettingsSection | null
  appearance: AppearanceControls
  narrow: boolean
  visible: boolean
  onOpen: () => void
  onClose: () => void
  onNavigate: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const history = useRef<HTMLElement>(null)
  const projectToFocus = useRef<string | null>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const searching = query !== null
  const filter = query?.trim().toLocaleLowerCase() ?? ''
  const createProject = chat.createProject
  const historyGroups = new Map<string, HistoryGroup>([['pinned', { title: '置顶', items: [] }]])
  for (const { id, name } of chat.projects)
    historyGroups.set(projectGroupId(id), { projectId: id, title: name, items: [] })
  const recent: HistoryGroup = { title: '对话', items: [] }
  historyGroups.set('recent', recent)
  for (const item of chat.conversations) {
    if (!`${item.title} ${item.agent?.workspaceName ?? ''}`.toLocaleLowerCase().includes(filter))
      continue
    const id = item.pinned ? 'pinned' : item.agent ? projectGroupId(item.agent.projectId) : 'recent'
    const group = historyGroups.get(id) ?? recent
    group.items.push(item)
  }
  const groups = [...historyGroups].filter(
    ([, { items, projectId, title }]) =>
      items.length || (projectId && (!filter || title.toLocaleLowerCase().includes(filter))),
  )
  const actionsDisabled = chat.loading || chat.pending

  useLayoutEffect(() => {
    const modal = dialog.current
    if (narrow && visible && modal && !modal.open) modal.showModal()
    if (!visible && modal?.open) modal.close()
  }, [narrow, visible])

  useLayoutEffect(() => {
    if (searching && visible && !section) searchField.current?.focus()
  }, [searching, visible, section])

  useLayoutEffect(() => {
    const id = projectToFocus.current
    if (!id || !visible || section) return
    const toggle = history.current?.querySelector<HTMLButtonElement>(
      `[data-project-toggle="${CSS.escape(id)}"]`,
    )
    if (toggle && !toggle.disabled) {
      toggle.focus()
      projectToFocus.current = null
    }
  })

  function closeSearch(): void {
    setQuery(null)
    searchButton.current?.focus()
  }

  function openChat(): void {
    showChat()
    onNavigate()
  }

  function revealProject(projectId: string): void {
    setCollapsed((current) => ({ ...current, [projectGroupId(projectId)]: false }))
    setQuery(null)
  }

  async function openProjectConversation(projectId: string): Promise<void> {
    if (await chat.createConversation({ projectId })) {
      revealProject(projectId)
      openChat()
    }
  }

  function renderConversation(conversation: Conversation) {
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
        {conversation.agent ? (
          <Folder aria-hidden="true" />
        ) : conversation.pinned ? (
          <Pin aria-hidden="true" />
        ) : null}
        <span>{conversation.title}</span>
      </button>
    )
  }

  const content = (
    <aside
      className="sidebar"
      aria-label={section ? '设置侧栏' : '会话侧栏'}
      hidden={!narrow && !visible}
    >
      <div className="sidebar-header">
        <strong>Athena</strong>
        <button
          className="icon-button"
          type="button"
          onClick={onClose}
          aria-label={narrow ? '关闭侧栏' : '收起侧栏'}
          title={narrow ? '关闭侧栏' : '收起侧栏'}
        >
          {narrow ? <X aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </button>
      </div>
      <div className="sidebar-chat" hidden={section !== null}>
        <div className="new-conversation-row">
          <button
            className={chat.selectedId ? 'sidebar-action' : 'sidebar-action selected'}
            type="button"
            disabled={actionsDisabled}
            onClick={() => {
              openChat()
              void chat.createConversation()
            }}
          >
            <Plus aria-hidden="true" />
            新建对话
          </button>
          <button
            ref={searchButton}
            className="icon-button"
            type="button"
            aria-label="搜索对话"
            aria-expanded={searching}
            title="搜索对话"
            onClick={() => (searching ? closeSearch() : setQuery(''))}
          >
            <Search aria-hidden="true" />
          </button>
        </div>
        {createProject ? (
          <button
            className="sidebar-action project-action"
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
        {searching ? (
          <SearchField
            className="history-search"
            ref={searchField}
            aria-label={createProject ? '搜索对话或项目' : '搜索对话标题'}
            placeholder={createProject ? '搜索对话或项目' : '搜索对话'}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                closeSearch()
              }
            }}
          />
        ) : null}
        {chat.pinOrderError ? (
          <p className="pin-order-error" role="alert">
            {chat.pinOrderError}
          </p>
        ) : null}
        <nav ref={history} className="conversation-list" aria-label="对话列表">
          {groups.map(([id, { title, items, projectId }]) => {
            const expanded = Boolean(filter) || !collapsed[id]
            const sortable = visible && !section && !filter && id === 'pinned' && items.length > 1
            return (
              <div
                className="history-group"
                key={id}
                role={projectId ? 'group' : undefined}
                aria-label={projectId ? title : undefined}
              >
                <div className="history-group-heading">
                  <button
                    className="history-group-toggle"
                    type="button"
                    title={projectId ? title : undefined}
                    data-project-toggle={projectId}
                    aria-expanded={expanded}
                    disabled={Boolean(filter)}
                    onClick={() => setCollapsed((current) => ({ ...current, [id]: !current[id] }))}
                  >
                    {projectId ? <Folder className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                    <span className="flex-1 truncate text-start">{title}</span>
                    <ChevronDown className="history-group-chevron" aria-hidden="true" />
                  </button>
                  {projectId ? (
                    <button
                      className="icon-button project-add"
                      type="button"
                      title="新建会话"
                      aria-label={`在 ${title} 中新建会话`}
                      disabled={actionsDisabled}
                      onClick={() => void openProjectConversation(projectId)}
                    >
                      <Plus aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                {expanded &&
                  (sortable ? (
                    <PinnedConversationList
                      items={items}
                      viewport={history}
                      disabled={actionsDisabled}
                      renderConversation={renderConversation}
                      move={chat.movePinned}
                    />
                  ) : (
                    items.map(renderConversation)
                  ))}
              </div>
            )
          })}
          {!chat.loading && !groups.length ? (
            <p className="history-empty" role="status">
              {filter ? '没有匹配的对话' : '还没有对话'}
            </p>
          ) : null}
        </nav>
      </div>
      {section ? (
        <nav className="settings-navigation" aria-label="设置分类">
          <a href="#/" className="sidebar-action sidebar-back" onClick={onNavigate}>
            <ArrowLeft aria-hidden="true" />
            返回聊天
          </a>
          {settingsLinks.map(([id, Icon, label]) => (
            <a
              className="sidebar-action"
              key={id}
              href={settingsRoutes[id]}
              aria-current={section === id ? 'page' : undefined}
              onClick={onNavigate}
            >
              <Icon aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>
      ) : null}
      <div className="sidebar-footer">
        {section ? null : (
          <a href={settingsRoutes.models} className="sidebar-action" onClick={onNavigate}>
            <Settings2 aria-hidden="true" />
            设置
          </a>
        )}
        <button
          className="icon-button theme-toggle"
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
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      {content}
    </dialog>
  ) : (
    content
  )
}
