import { useLayoutEffect, type FocusEvent, type KeyboardEvent, type RefObject } from 'react'
import { Pencil, Pin, PinOff, Trash2 } from 'lucide-react'

export type MenuFocusTarget = 'first' | 'last'

/** 顶栏与侧栏会话操作菜单共用的菜单面板与键盘焦点漫游实现 */
export function ConversationMenuItems({
  id,
  menuRef,
  className,
  side,
  title,
  showTitle = false,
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
  className: string
  side?: 'top' | 'bottom' | undefined
  title: string
  showTitle?: boolean | undefined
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
    const menu = menuRef.current
    if (!menu) return
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    )
    const target = initialFocus === 'last' ? items.at(-1) : items[0]
    ;(target ?? menu).focus({ preventScroll: true })
  }, [menuRef, initialFocus])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Tab') {
      onTabOut?.()
      return
    }
    const menu = menuRef.current
    if (!menu) return
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    )
    if (!items.length) return
    const current = items.findIndex((item) => item === document.activeElement)
    let nextIndex: number | null = null
    if (event.key === 'ArrowDown') nextIndex = current < 0 ? 0 : (current + 1) % items.length
    else if (event.key === 'ArrowUp') nextIndex = current <= 0 ? items.length - 1 : current - 1
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = items.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    items[nextIndex]?.focus({ preventScroll: true })
  }

  return (
    <div
      id={id}
      ref={menuRef}
      tabIndex={-1}
      className={className}
      data-side={side}
      role="menu"
      aria-label={`「${title}」的操作`}
      onBlur={onBlur}
      onKeyDown={handleKeyDown}
    >
      {showTitle ? <div className="conversation-menu-title">{title}</div> : null}
      <button type="button" role="menuitem" tabIndex={-1} disabled={disabled} onClick={onRename}>
        <Pencil aria-hidden="true" />
        重命名
      </button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={disabled} onClick={onTogglePin}>
        {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        {pinned ? '取消置顶' : '置顶会话'}
      </button>
      <hr className="menu-separator" />
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="danger-action"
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
