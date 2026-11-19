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

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

export function Sidebar({
  chat,
  section,
  appearance,
  narrow,
  visible,
  onClose,
  onNavigate,
}: {
  chat: ReturnType<typeof useChat>
  section: SettingsSection | null
  appearance: AppearanceControls
  narrow: boolean
  visible: boolean
  onClose: () => void
  onNavigate: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const history = useRef<HTMLElement>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState({ pinned: false, recent: false })
  const searching = query !== null
  const filter = query?.trim().toLocaleLowerCase() ?? ''
  const createAgent = chat.createReadOnlyAgent
  const items = chat.conversations.filter(({ title, agent }) =>
    `${title} ${agent?.workspaceName ?? ''}`.toLocaleLowerCase().includes(filter),
  )
  const groups = [
    { id: 'pinned', title: '置顶', items: items.filter((item) => item.pinned) },
    { id: 'recent', title: '对话', items: items.filter((item) => !item.pinned) },
  ] as const

  useLayoutEffect(() => {
    const modal = dialog.current
    if (narrow && visible && modal && !modal.open) modal.showModal()
    if (!visible && modal?.open) modal.close()
  }, [narrow, visible])

  useLayoutEffect(() => {
    if (searching && visible && !section) searchField.current?.focus()
  }, [searching, visible, section])

  function closeSearch(): void {
    setQuery(null)
    searchButton.current?.focus()
  }

  function openChat(): void {
    showChat()
    onNavigate()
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
            disabled={chat.loading || chat.pending}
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
        {createAgent ? (
          <button
            className="sidebar-action agent-action"
            type="button"
            disabled={chat.loading || chat.pending}
            onClick={() => {
              // Close the drawer before showing the system directory chooser.
              onNavigate()
              void createAgent().then((created) => {
                if (created) showChat()
              })
            }}
          >
            <FolderPlus aria-hidden="true" />
            {chat.meta?.capabilities.editFiles ? '新建 Agent' : '新建只读 Agent'}
          </button>
        ) : null}
        {searching ? (
          <SearchField
            className="history-search"
            ref={searchField}
            aria-label="搜索对话标题"
            placeholder="搜索对话"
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
          {groups.map((group) => {
            if (!group.items.length) return null
            const expanded = Boolean(filter) || !collapsed[group.id]
            const sortable =
              visible && !section && !filter && group.id === 'pinned' && group.items.length > 1
            return (
              <div className="history-group" key={group.id}>
                <button
                  className="history-group-toggle"
                  type="button"
                  aria-expanded={expanded}
                  disabled={Boolean(filter)}
                  onClick={() =>
                    setCollapsed((current) => ({ ...current, [group.id]: !current[group.id] }))
                  }
                >
                  {group.title}
                  <ChevronDown aria-hidden="true" />
                </button>
                {expanded &&
                  (sortable ? (
                    <PinnedConversationList
                      items={group.items}
                      viewport={history}
                      disabled={chat.loading || chat.pending}
                      renderConversation={renderConversation}
                      move={chat.movePinned}
                    />
                  ) : (
                    group.items.map(renderConversation)
                  ))}
              </div>
            )
          })}
          {!chat.loading && !items.length ? (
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
