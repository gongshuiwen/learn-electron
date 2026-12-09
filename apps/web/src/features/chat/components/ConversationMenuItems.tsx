import { useLayoutEffect, type FocusEvent, type RefObject } from 'react'
import { Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { focusMenuItem, handleMenuKeyDown, type FloatingMenuFocus } from '@/components'

export type MenuFocusTarget = FloatingMenuFocus

/** 顶栏与侧栏会话操作菜单共用的菜单面板与键盘焦点漫游实现 */
export function ConversationMenuItems({
  id,
  menuRef,
  className,
  side,
  title,
  pinned,
  disabled,
  deleteDisabled,
  deleteDisabledReason,
  initialFocus = 'first',
  onBlur,
  onTabOut,
  onRename,
  onTogglePin,
  onDelete,
}: {
  id: string
  menuRef: RefObject<HTMLDivElement | null>
  className?: string | undefined
  side?: 'top' | 'bottom' | undefined
  title: string
  pinned: boolean
  disabled: boolean
  deleteDisabled: boolean
  deleteDisabledReason?: string | undefined
  initialFocus?: MenuFocusTarget | undefined
  onBlur: (event: FocusEvent<HTMLDivElement>) => void
  onTabOut?: (() => void) | undefined
  onRename: () => void
  onTogglePin: () => void
  onDelete: () => void
}) {
  useLayoutEffect(() => {
    if (menuRef.current) focusMenuItem(menuRef.current, initialFocus)
  }, [menuRef, initialFocus])

  return (
    <div
      id={id}
      ref={menuRef}
      tabIndex={-1}
      className={
        className
          ? `details-menu-panel ui-menu title-menu-items ${className}`
          : 'details-menu-panel ui-menu title-menu-items'
      }
      data-side={side}
      role="menu"
      aria-label={`「${title}」的操作`}
      onBlur={onBlur}
      onKeyDown={(event) => handleMenuKeyDown(event, onTabOut)}
    >
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="ui-menu-item"
        disabled={disabled}
        onClick={onRename}
      >
        <Pencil aria-hidden="true" />
        重命名
      </button>
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="ui-menu-item"
        disabled={disabled}
        onClick={onTogglePin}
      >
        {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        {pinned ? '取消置顶' : '置顶会话'}
      </button>
      <hr className="menu-separator" />
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="ui-menu-item danger-action"
        disabled={deleteDisabled}
        title={deleteDisabled ? deleteDisabledReason : undefined}
        onClick={onDelete}
      >
        <Trash2 aria-hidden="true" />
        删除对话
      </button>
    </div>
  )
}
