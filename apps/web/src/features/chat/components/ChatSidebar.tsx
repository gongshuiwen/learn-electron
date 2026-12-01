import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Conversation, ToolSteps } from '@/api'
import { SidebarChevronRightIcon, SidebarPinIcon, SidebarPlusIcon } from '@/components'
import { readScrollTop, shortcutLabel } from '@/lib'
import { groupRecentConversations } from '../state/conversation-groups'
import type { ChatController } from '../state/use-chat'
import {
  deriveSidebarContext,
  type ChatSidebarState,
  type SidebarRunStatus,
} from '../state/use-chat-sidebar'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationRowMenu } from './ConversationRowMenu'
import { PinnedConversationList } from './PinnedConversationList'

const liveToolLabels: Record<ToolSteps[number]['tool'], string> = {
  list_files: '列目录',
  search_text: '搜索文本',
  read_file: '读文件',
  edit_file: '修改文件',
  create_file: '创建文件',
  delete_file: '删除文件',
  run_command: '执行命令',
}

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

function liveStatusSummary(chat: ChatController, status: SidebarRunStatus): string {
  const latestMessage = chat.snapshot?.messages.at(-1)
  if (status === 'waiting_approval') {
    const step = latestMessage?.toolSteps?.find((item) => item.status === 'waiting_approval')
    return step ? `等待审批 · ${liveToolLabels[step.tool]}` : '等待审批'
  }
  const latestStep = latestMessage?.toolSteps?.at(-1)
  if (latestStep && (latestStep.status === 'running' || latestStep.status === 'applying')) {
    return `正在${liveToolLabels[latestStep.tool]}…`
  }
  return '正在生成回复…'
}

export function ChatSidebar({
  chat,
  sidebar,
  hidden,
  narrow,
  visible,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  hidden: boolean
  narrow: boolean
  visible: boolean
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
  const {
    activeScope,
    activeProjectId,
    activeProject,
    runStatus: currentRunStatus,
  } = deriveSidebarContext(chat, sidebar.scope)
  const projectNames = new Map(chat.projects.map(({ id, name }) => [id, name]))

  const scopedConversations = chat.conversations.filter((item) => {
    if (activeScope === 'all') return true
    if (activeScope === 'general') return !item.agent
    if (activeScope === 'pinned') return Boolean(item.pinned)
    return item.agent?.projectId === activeProjectId
  })

  const liveConversation =
    currentRunStatus && chat.selectedId
      ? scopedConversations.find((item) => item.id === chat.selectedId)
      : undefined

  const pinned: Conversation[] = []
  const recent: Conversation[] = []
  for (const item of scopedConversations) {
    if (liveConversation && item.id === liveConversation.id) continue
    if (item.pinned) pinned.push(item)
    else recent.push(item)
  }

  const recentSections = groupRecentConversations(recent)
  const actionsDisabled = chat.loading || chat.pending
  const hasVisibleItems = Boolean(liveConversation || pinned.length > 0 || recent.length > 0)
  const isDraftCurrent = activeProject
    ? !chat.selectedId && chat.draftProject?.id === activeProject.id
    : !chat.selectedId && !chat.draftProject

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
    list.scrollTop = getHistoryScroll(activeScope)
    syncScrollEdges(list)
  }, [historyVisible, narrow, activeScope, getHistoryScroll, syncScrollEdges])

  useEffect(() => {
    const list = history.current
    if (!list || !historyVisible) return
    syncScrollEdges(list)
    const observer = new ResizeObserver(() => syncScrollEdges(list))
    observer.observe(list)
    return () => observer.disconnect()
  }, [historyVisible, scopedConversations.length, collapsed, activeScope, syncScrollEdges])

  useLayoutEffect(() => {
    if (historyVisible && !actionsDisabled)
      focusPendingProject(history.current?.parentElement ?? null)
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

  function renderConversation(conversation: Conversation, options: { live?: boolean } = {}) {
    const isCurrent = chat.selectedId === conversation.id
    const runStatus = isCurrent ? currentRunStatus : undefined
    const showProjectOrigin = Boolean(
      conversation.agent && activeScope !== `project:${conversation.agent.projectId}`,
    )
    const projectName =
      showProjectOrigin && conversation.agent
        ? (projectNames.get(conversation.agent.projectId) ?? conversation.agent.workspaceName)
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
    const summary = options.live && runStatus ? liveStatusSummary(chat, runStatus) : null

    return (
      <div
        key={conversation.id}
        className={options.live ? 'conversation-row conversation-row-live' : 'conversation-row'}
        data-conversation-id={conversation.id}
        data-menu-open={menuOpen || undefined}
        data-run-status={runStatus}
      >
        <button
          type="button"
          className={
            options.live ? 'conversation-item conversation-item-live' : 'conversation-item'
          }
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
              {options.live && runStatus ? (
                <span className="conversation-status" data-status={runStatus} aria-hidden="true" />
              ) : null}
              <span className="conversation-title">{conversation.title}</span>
              {options.live && conversation.pinned ? (
                <SidebarPinIcon className="conversation-pin-indicator" />
              ) : null}
              {!options.live && projectName ? (
                <span className="conversation-workspace" aria-hidden="true">
                  {projectName}
                </span>
              ) : null}
            </span>
            {summary ? (
              <span className="conversation-live-meta" aria-hidden="true">
                <span className="conversation-live-summary" data-status={runStatus}>
                  {summary}
                </span>
                {projectName ? <span className="conversation-workspace">{projectName}</span> : null}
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
          <span className="history-group-label">{title}</span>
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

  const emptyMessage =
    activeScope === 'pinned'
      ? '暂无置顶对话'
      : activeProject
        ? '此项目暂无对话'
        : activeScope === 'general'
          ? '暂无普通对话'
          : '暂无对话'

  return (
    <div className="sidebar-chat" hidden={hidden}>
      <div className="sidebar-navigation">
        <button
          className={
            isDraftCurrent
              ? 'sidebar-action sidebar-primary-action selected'
              : 'sidebar-action sidebar-primary-action'
          }
          type="button"
          aria-label={activeProject ? `在「${activeProject.name}」中新建对话` : undefined}
          aria-current={activeProject && isDraftCurrent ? 'page' : undefined}
          data-project-focus={activeProject?.id}
          title={
            activeProject
              ? `在「${activeProject.name}」中新建对话`
              : `新建对话 (${shortcutLabel('N')})`
          }
          disabled={actionsDisabled}
          onClick={() => {
            if (activeProject) {
              chat.openDraft(activeProject)
              openChat()
            } else {
              openChat()
              chat.openDraft()
            }
          }}
        >
          <SidebarPlusIcon />
          <span>{activeProject ? '新建项目对话' : '新建对话'}</span>
        </button>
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
            sidebar.saveHistoryScroll(
              readScrollTop(list, sidebar.getHistoryScroll(activeScope)),
              activeScope,
            )
            syncScrollEdges(list)
          }
        }}
      >
        {liveConversation ? (
          <section className="sidebar-live-section" aria-label="进行中">
            <div className="sidebar-live-heading" aria-hidden="true">
              进行中
            </div>
            <div className="sidebar-live-items">
              {renderConversation(liveConversation, { live: true })}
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
              ? renderHistoryGroup('pinned', '置顶', pinnedListNode, pinnedHasCurrent)
              : null}
            {recent.length
              ? renderHistoryGroup(
                  'recent',
                  activeProject ? '项目对话' : '对话',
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
