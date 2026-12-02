import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, FolderOpen } from 'lucide-react'
import { useDismissableLayer } from '@/components'
import type { ChatController } from '../state/use-chat'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationMenuItems, type MenuFocusTarget } from './ConversationMenuItems'

export function ConversationHeader({
  chat,
  sidebarToggle,
  headerAction,
  desktopMenu,
  home,
}: {
  chat: ChatController
  sidebarToggle: ReactNode
  headerAction?: ReactNode
  desktopMenu?: ReactNode
  home: boolean
}) {
  const conversation = chat.snapshot?.conversation
  const title = conversation?.title ?? '新的开始'
  const agent = chat.agent
  const menuPanelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const [initialFocus, setInitialFocus] = useState<MenuFocusTarget>('first')
  const [action, setAction] = useState<ConversationDialogAction | null>(null)
  const editFiles = chat.meta?.capabilities.editFiles
  const runCommands = chat.meta?.capabilities.runCommands
  const permissionLabel = runCommands ? '写入与执行需审批' : editFiles ? '写入需审批' : '只读工作区'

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

  return (
    <>
      <header
        className={agent ? 'chat-header main-header project-header' : 'chat-header main-header'}
        data-home={home}
      >
        <div className="header-title">
          {sidebarToggle}
          <div className="chat-header-content">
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
              <h1 className="chat-home-brand">新对话</h1>
            )}
            {agent ? (
              <p className="project-context" title={`${agent.workspaceName} · ${permissionLabel}`}>
                <FolderOpen aria-hidden="true" />
                <span className="project-workspace-name">{agent.workspaceName}</span>
                <span className="project-permission">{permissionLabel}</span>
                {chat.model ? (
                  <span className="sr-only">{`${chat.model.model.provider} / ${chat.model.model.id}`}</span>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>
        {headerAction || desktopMenu ? (
          <div className="chat-header-trailing">
            {headerAction}
            {desktopMenu}
          </div>
        ) : null}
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
