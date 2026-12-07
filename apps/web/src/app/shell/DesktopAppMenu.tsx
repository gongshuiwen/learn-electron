import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { EllipsisVertical, Minus, Plus } from 'lucide-react'
import { useDismissableLayer } from '@/components'
import type { DesktopMenuAction, DesktopMenuBridge, DesktopMenuState } from '@/platform'

type FocusTarget = 'first' | 'last'

const MENU_ITEM_SELECTOR = '[role="menuitem"]:not(:disabled)'

function MenuItem({
  label,
  title,
  danger,
  onClick,
}: {
  label: string
  title?: string | undefined
  danger?: boolean | undefined
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={danger ? 'desktop-menu-item danger-action' : 'desktop-menu-item'}
      title={title}
      onClick={onClick}
    >
      <span className="desktop-menu-item-label">{label}</span>
    </button>
  )
}

export function DesktopAppMenu({
  desktopMenu,
  onStateChange,
}: {
  desktopMenu: DesktopMenuBridge
  onStateChange?: ((state: DesktopMenuState) => void) | undefined
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const requestSeq = useRef(0)
  const [open, setOpen] = useState(false)
  const [initialFocus, setInitialFocus] = useState<FocusTarget>('first')
  const [state, setState] = useState<DesktopMenuState | null>(null)

  const openMenu = useCallback(
    (target: FocusTarget = 'first') => {
      setInitialFocus(target)
      setOpen(true)
      const seq = ++requestSeq.current
      void desktopMenu
        .getState()
        .then((next) => {
          if (requestSeq.current !== seq) return
          setState(next)
          onStateChange?.(next)
        })
        .catch(() => {})
    },
    [desktopMenu, onStateChange],
  )

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const { onBlur } = useDismissableLayer({
    open,
    refs: [panelRef, triggerRef],
    onDismiss: (reason) => closeMenu(reason === 'escape'),
  })

  useLayoutEffect(() => {
    if (!open) return
    const panel = panelRef.current
    if (!panel) return
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>(MENU_ITEM_SELECTOR))
    const target = initialFocus === 'last' ? items.at(-1) : items[0]
    ;(target ?? panel).focus({ preventScroll: true })
  }, [open, initialFocus])

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Tab') {
      closeMenu(false)
      return
    }
    const panel = panelRef.current
    if (!panel) return
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>(MENU_ITEM_SELECTOR))
    if (!items.length) return
    const current = items.findIndex((item) => item === document.activeElement)
    let nextIndex: number | null = null
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = current < 0 ? 0 : (current + 1) % items.length
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = current <= 0 ? items.length - 1 : current - 1
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = items.length - 1
    }
    if (nextIndex === null) return
    event.preventDefault()
    items[nextIndex]?.focus({ preventScroll: true })
  }

  function invokeAction(action: DesktopMenuAction, keepOpen = false): void {
    if (!keepOpen) closeMenu(false)
    const seq = ++requestSeq.current
    void desktopMenu
      .runAction(action)
      .then((next) => {
        if (requestSeq.current !== seq) return
        onStateChange?.(next)
        if (keepOpen) setState(next)
      })
      .catch(() => {})
  }

  const zoomPercent = state?.zoomPercent ?? 100

  return (
    <div className="desktop-menu-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="icon-button desktop-menu-trigger"
        aria-label="应用菜单"
        title="应用菜单"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu('first'))}
        onKeyDown={(event) => {
          if (open) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
          }
        }}
      >
        <EllipsisVertical aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={menuId}
          ref={panelRef}
          tabIndex={-1}
          role="menu"
          aria-label="应用菜单"
          data-side="bottom"
          className="details-menu-panel desktop-menu-panel"
          onBlur={onBlur}
          onKeyDown={handleMenuKeyDown}
        >
          <div className="desktop-menu-zoom-row">
            <span className="desktop-menu-zoom-label">缩放</span>
            <div className="desktop-menu-zoom-group" role="group" aria-label="缩放控制">
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="desktop-menu-zoom-btn"
                aria-label="缩小"
                title="缩小 (Ctrl+-)"
                onClick={() => invokeAction('zoom-out', true)}
              >
                <Minus aria-hidden="true" />
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="desktop-menu-zoom-value"
                data-modified={zoomPercent !== 100 || undefined}
                aria-label={`重置缩放，当前 ${zoomPercent}%`}
                title="重置缩放 (Ctrl+0)"
                onClick={() => invokeAction('reset-zoom', true)}
              >
                {`${zoomPercent}%`}
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="desktop-menu-zoom-btn"
                aria-label="放大"
                title="放大 (Ctrl+=)"
                onClick={() => invokeAction('zoom-in', true)}
              >
                <Plus aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="desktop-menu-group">
            <MenuItem
              label={state?.fullScreen ? '退出全屏' : '进入全屏'}
              title="切换全屏 (F11)"
              onClick={() => invokeAction('toggle-fullscreen')}
            />
            <MenuItem label="恢复默认布局" onClick={() => invokeAction('reset-window-layout')} />
          </div>

          <hr className="menu-separator" />

          <div className="desktop-menu-group">
            <MenuItem
              label="重新加载"
              title="重新加载 (Ctrl+R)"
              onClick={() => invokeAction('reload')}
            />
            <MenuItem
              label="开发者工具"
              title="开发者工具 (Ctrl+Shift+I)"
              onClick={() => invokeAction('toggle-dev-tools')}
            />
          </div>

          <hr className="menu-separator" />

          <div className="desktop-menu-group">
            <MenuItem
              label="退出"
              title="退出应用 (Alt+F4)"
              danger
              onClick={() => invokeAction('quit')}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
