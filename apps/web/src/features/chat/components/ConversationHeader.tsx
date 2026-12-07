import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useDismissableLayer } from '@/components'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationMenuItems, type MenuFocusTarget } from './ConversationMenuItems'

export function ConversationHeader({
  chat,
  narrow,
  sidebarToggle,
  leadingAction,
  headerAction,
  home,
  showProjectContext,
  projectName,
  projectBadge,
  onRevealProject,
}: {
  chat: ChatController
  narrow: boolean
  sidebarToggle: ReactNode
  leadingAction?: ReactNode
  headerAction?: ReactNode
  home: boolean
  showProjectContext: boolean
  projectName?: string | undefined
  projectBadge?: ResolvedProjectBadge | undefined
  onRevealProject?: ((projectId: string) => void) | undefined
}) {
  const conversation = chat.snapshot?.conversation
  const title = conversation?.title ?? '新的开始'
  const agent = chat.agent
  const resolvedProjectName = projectName ?? agent?.workspaceName
  const fallbackBadge = useMemo(
    () =>
      agent && !projectBadge
        ? computeSmartProjectBadges([
            {
              id: agent.projectId,
              name: resolvedProjectName ?? agent.workspaceName,
            },
          ]).get(agent.projectId)
        : undefined,
    [agent, projectBadge, resolvedProjectName],
  )
  const badge = projectBadge ?? fallbackBadge
  const menuPanelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const [initialFocus, setInitialFocus] = useState<MenuFocusTarget>('first')
  const [action, setAction] = useState<ConversationDialogAction | null>(null)

  const openMenu = useCallback((focusTarget: MenuFocusTarget = 'first') => {
    setInitialFocus(focusTarget)
    setOpen(true)
  }, [])

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const { onBlur: onMenuBlur } = useDismissableLayer({
    open,
    refs: [menuPanelRef, triggerRef],
    onDismiss: (reason) => closeMenu(reason === 'escape'),
  })

  function closeDialog(): void {
    setAction(null)
  }

  function focusActiveSidebarRow(): void {
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLButtonElement>(
        '#app-sidebar .conversation-item[aria-current="page"]',
      )
      if (!row || !row.getClientRects().length) return
      row.scrollIntoView({ block: 'nearest' })
      row.focus({ preventScroll: true })
    })
  }

  const showDraftLabel = narrow || showProjectContext

  return (
    <>
      <header
        className={agent ? 'chat-header main-header project-header' : 'chat-header main-header'}
        data-home={home}
      >
        <div className="header-title">
          {sidebarToggle}
          {leadingAction}
          <div className="chat-header-content">
            {showProjectContext && agent && resolvedProjectName ? (
              <>
                {onRevealProject ? (
                  <button
                    type="button"
                    className={
                      narrow
                        ? 'project-context-chip project-context-chip-compact'
                        : 'project-context-chip'
                    }
                    title={`当前对话所属项目：${resolvedProjectName}，点击在侧栏定位`}
                    aria-label={`定位项目「${resolvedProjectName}」`}
                    onClick={() => onRevealProject(agent.projectId)}
                  >
                    {badge ? (
                      <span
                        className="project-badge project-badge-xs"
                        data-hue={badge.hue}
                        aria-hidden="true"
                      >
                        {badge.abbr}
                      </span>
                    ) : null}
                    {!narrow ? (
                      <span className="project-context-name">{resolvedProjectName}</span>
                    ) : null}
                  </button>
                ) : (
                  <span
                    className={
                      narrow
                        ? 'project-context-chip project-context-chip-compact'
                        : 'project-context-chip'
                    }
                    title={resolvedProjectName}
                  >
                    {badge ? (
                      <span
                        className="project-badge project-badge-xs"
                        data-hue={badge.hue}
                        aria-hidden="true"
                      >
                        {badge.abbr}
                      </span>
                    ) : null}
                    {!narrow ? (
                      <span className="project-context-name">{resolvedProjectName}</span>
                    ) : null}
                  </span>
                )}
                {!narrow ? (
                  <span className="project-context-sep" aria-hidden="true">
                    /
                  </span>
                ) : null}
              </>
            ) : null}
            {conversation ? (
              <h1 className="chat-title" aria-labelledby="conversation-title-text">
                <div className="title-menu">
                  <button
                    ref={triggerRef}
                    type="button"
                    className="chat-title-trigger"
                    aria-label={`${title}，对话操作`}
                    aria-expanded={open}
                    aria-haspopup="menu"
                    aria-controls={open ? menuId : undefined}
                    title={title}
                    onClick={() => {
                      if (open) closeMenu(false)
                      else openMenu('first')
                    }}
                    onKeyDown={(event) => {
                      if (open) return
                      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault()
                        openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
                      }
                    }}
                  >
                    <span id="conversation-title-text" className="chat-title-text">
                      {title}
                    </span>
                    <ChevronDown aria-hidden="true" />
                  </button>
                  {open ? (
                    <ConversationMenuItems
                      id={menuId}
                      menuRef={menuPanelRef}
                      className="details-menu-panel title-menu-items"
                      side="bottom"
                      title={title}
                      showTitle
                      pinned={chat.pinned}
                      disabled={chat.pending}
                      deleteDisabled={chat.active || chat.pending}
                      deleteDisabledReason={chat.active ? '生成期间无法删除对话' : undefined}
                      initialFocus={initialFocus}
                      onBlur={onMenuBlur}
                      onTabOut={() => closeMenu(false)}
                      onRename={() => {
                        closeMenu(true)
                        setAction({ kind: 'rename', id: conversation.id, title })
                      }}
                      onTogglePin={() => {
                        closeMenu(false)
                        void chat.setPinned(!chat.pinned).then(() => focusActiveSidebarRow())
                      }}
                      onDelete={() => {
                        closeMenu(true)
                        setAction({ kind: 'delete', id: conversation.id, title })
                      }}
                    />
                  ) : null}
                </div>
              </h1>
            ) : (
              <h1 className={showDraftLabel ? 'chat-home-brand' : 'chat-home-brand sr-only'}>
                {agent ? '新项目对话' : '新对话'}
              </h1>
            )}
            {agent && chat.model ? (
              <span className="sr-only">{`${chat.model.model.provider} / ${chat.model.model.id}`}</span>
            ) : null}
          </div>
        </div>
        {headerAction ? <div className="chat-header-trailing">{headerAction}</div> : null}
      </header>
      {action ? (
        <ConversationActionDialog
          action={action}
          pending={chat.pending}
          error={chat.error}
          onRename={chat.rename}
          onDelete={chat.remove}
          onClose={closeDialog}
        />
      ) : null}
    </>
  )
}
