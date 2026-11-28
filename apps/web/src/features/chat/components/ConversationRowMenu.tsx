import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ellipsis } from 'lucide-react'
import type { Conversation } from '@/api'
import { useDismissableLayer } from '@/components'
import { ConversationMenuItems, type MenuFocusTarget } from './ConversationMenuItems'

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
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const [initialFocus, setInitialFocus] = useState<MenuFocusTarget>('first')
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)

  const openMenu = useCallback(
    (focusTarget: MenuFocusTarget = 'first') => {
      setPortalHost(triggerRef.current?.closest('dialog') ?? document.body)
      setInitialFocus(focusTarget)
      setOpen(true)
      onOpenChange(true)
    },
    [onOpenChange],
  )

  const close = useCallback(
    (restoreFocus = false) => {
      setOpen(false)
      setPortalHost(null)
      onOpenChange(false)
      if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
    },
    [onOpenChange],
  )

  useLayoutEffect(() => {
    if (!open) return
    const menu = menuRef.current
    if (!menu) return
    const updatePosition = () => {
      const button = triggerRef.current
      if (!button) return
      const gap = 4
      const margin = 8
      const triggerRect = button.getBoundingClientRect()
      const menuWidth = menu.offsetWidth
      const menuHeight = menu.offsetHeight
      const spaceBelow = window.innerHeight - triggerRect.bottom - margin
      const spaceAbove = triggerRect.top - margin
      const openUpward = spaceBelow < menuHeight + gap && spaceAbove > spaceBelow
      const left = Math.max(
        margin,
        Math.min(triggerRect.right - menuWidth, window.innerWidth - menuWidth - margin),
      )
      const top = openUpward
        ? Math.max(margin, triggerRect.top - menuHeight - gap)
        : Math.min(window.innerHeight - menuHeight - margin, triggerRect.bottom + gap)
      menu.style.left = `${Math.round(left)}px`
      menu.style.top = `${Math.round(top)}px`
      menu.dataset.side = openUpward ? 'top' : 'bottom'
    }
    updatePosition()
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      close(false)
    }
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, close])

  const { onBlur } = useDismissableLayer({
    open,
    refs: [menuRef, triggerRef],
    onDismiss: (reason) => close(reason === 'escape'),
  })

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
        onClick={() => {
          if (open) close(false)
          else openMenu('first')
        }}
        onKeyDown={(event) => {
          if (open || disabled) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
          }
        }}
      >
        <Ellipsis aria-hidden="true" />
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
