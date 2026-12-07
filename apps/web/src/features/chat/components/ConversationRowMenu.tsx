import { createPortal } from 'react-dom'
import type { Conversation } from '@/api'
import { SidebarMoreIcon, useFloatingMenu } from '@/components'
import { ConversationMenuItems } from './ConversationMenuItems'

export function ConversationRowMenu({
  conversation,
  disabled,
  deleteDisabled,
  deleteDisabledReason,
  onOpenChange,
  onRename,
  onTogglePin,
  onDelete,
}: {
  conversation: Conversation
  disabled: boolean
  deleteDisabled: boolean
  deleteDisabledReason?: string | undefined
  onOpenChange: (open: boolean) => void
  onRename: () => void
  onTogglePin: () => void
  onDelete: () => void
}) {
  const { open, menuId, triggerRef, menuRef, portalHost, initialFocus, openMenu, close, onBlur } =
    useFloatingMenu({ onOpenChange })

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="icon-button conversation-row-menu-trigger"
        aria-label={`更多操作：${conversation.title}`}
        title="更多操作"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={(event) => {
          if (open || disabled) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
          }
        }}
      >
        <SidebarMoreIcon />
      </button>
      {open && portalHost
        ? createPortal(
            <ConversationMenuItems
              id={menuId}
              menuRef={menuRef}
              className="details-menu-panel title-menu-items sidebar-conversation-menu"
              title={conversation.title}
              pinned={Boolean(conversation.pinned)}
              disabled={disabled}
              deleteDisabled={deleteDisabled}
              deleteDisabledReason={deleteDisabledReason}
              initialFocus={initialFocus}
              onBlur={onBlur}
              onTabOut={() => close(false)}
              onRename={() => {
                // 打开弹窗前先把焦点交回触发按钮，确保原生 <dialog> 关闭时恢复到行内触发器
                close(true)
                onRename()
              }}
              onTogglePin={() => {
                close(false)
                onTogglePin()
              }}
              onDelete={() => {
                close(true)
                onDelete()
              }}
            />,
            portalHost,
          )
        : null}
    </>
  )
}
