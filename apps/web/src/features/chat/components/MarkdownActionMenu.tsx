import { useLayoutEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { focusMenuItem, handleMenuKeyDown, useFloatingMenu } from '@/components'

export type MarkdownActionMenuItem = {
  id: string
  label: string
  disabled?: boolean
  onSelect: () => void | Promise<void>
}

export function MarkdownActionMenu({
  label,
  title,
  icon,
  buttonClassName,
  items,
  disabled = false,
}: {
  label: string
  title?: string | undefined
  icon: ReactNode
  buttonClassName?: string | undefined
  items: readonly MarkdownActionMenuItem[]
  disabled?: boolean | undefined
}) {
  const { open, menuId, triggerRef, menuRef, portalHost, initialFocus, openMenu, close, onBlur } =
    useFloatingMenu()

  useLayoutEffect(() => {
    if (open && menuRef.current) {
      focusMenuItem(menuRef.current, initialFocus)
    }
  }, [open, initialFocus, menuRef])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={buttonClassName ? `icon-button ${buttonClassName}` : 'icon-button'}
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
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
        {icon}
      </button>
      {open && portalHost
        ? createPortal(
            <div
              id={menuId}
              ref={menuRef}
              role="menu"
              aria-label={label}
              className="details-menu-panel ui-menu title-menu-items markdown-action-menu"
              tabIndex={-1}
              onBlur={onBlur}
              onKeyDown={(event) => handleMenuKeyDown(event, () => close(false))}
            >
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className="ui-menu-item"
                  disabled={item.disabled}
                  onClick={() => {
                    close(true)
                    void item.onSelect()
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            portalHost,
          )
        : null}
    </>
  )
}
