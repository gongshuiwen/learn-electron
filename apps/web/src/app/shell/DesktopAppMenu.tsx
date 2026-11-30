import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { ChevronRight, EllipsisVertical, ExternalLink, Minus, Plus } from 'lucide-react'
import { useDismissableLayer } from '@/components'
import type { DesktopMenuAction, DesktopMenuBridge, DesktopMenuState } from '@/platform'

type FocusTarget = 'first' | 'last'

const MENU_ITEM_SELECTOR =
  '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'

const MORE_ITEMS: readonly {
  action: DesktopMenuAction
  label: string
  title?: string
  external?: boolean
}[] = [
  { action: 'open-logs', label: '打开日志目录' },
  { action: 'open-config', label: '打开配置目录' },
  { action: 'reload', label: '重新加载', title: '重新加载 (Ctrl+R)' },
  { action: 'toggle-dev-tools', label: '开发者工具', title: '开发者工具 (Ctrl+Shift+I)' },
  { action: 'open-homepage', label: '项目主页', external: true },
  { action: 'report-issue', label: '问题反馈', external: true },
]

function MenuItem({
  label,
  title,
  danger,
  trailing,
  onClick,
}: {
  label: string
  title?: string | undefined
  danger?: boolean | undefined
  trailing?: ReactNode | undefined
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
      {trailing}
    </button>
  )
}

function ToggleItem({
  label,
  checked,
  disabled,
  title,
  onClick,
}: {
  label: string
  checked: boolean
  disabled: boolean
  title?: string | undefined
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      tabIndex={-1}
      className="desktop-menu-item"
      aria-checked={checked}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <span className="desktop-menu-item-label">{label}</span>
      <span className="desktop-menu-switch" data-checked={checked} aria-hidden="true">
        <span className="desktop-menu-switch-thumb" />
      </span>
    </button>
  )
}

export function DesktopAppMenu({ desktopMenu }: { desktopMenu: DesktopMenuBridge }) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const moreId = useId()
  const requestSeq = useRef(0)
  const [open, setOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [initialFocus, setInitialFocus] = useState<FocusTarget>('first')
  const [state, setState] = useState<DesktopMenuState | null>(null)
  const [busyAction, setBusyAction] = useState<DesktopMenuAction | null>(null)

  const openMenu = useCallback(
    (target: FocusTarget = 'first') => {
      setInitialFocus(target)
      setMoreOpen(false)
      setOpen(true)
      const seq = ++requestSeq.current
      void desktopMenu
        .getState()
        .then((next) => {
          if (requestSeq.current === seq) setState(next)
        })
        .catch(() => {})
    },
    [desktopMenu],
  )

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    setMoreOpen(false)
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
    const active = document.activeElement
    if (active === moreButtonRef.current) {
      if (event.key === 'ArrowRight' && !moreOpen) {
        event.preventDefault()
        setMoreOpen(true)
        return
      }
      if (event.key === 'ArrowLeft' && moreOpen) {
        event.preventDefault()
        setMoreOpen(false)
        return
      }
    }
    const panel = panelRef.current
    if (!panel) return
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>(MENU_ITEM_SELECTOR))
    if (!items.length) return
    const current = items.findIndex((item) => item === active)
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
    if (keepOpen && busyAction === action) return
    if (!keepOpen) closeMenu(false)
    else setBusyAction(action)
    const seq = ++requestSeq.current
    void desktopMenu
      .runAction(action)
      .then((next) => {
        if (keepOpen && requestSeq.current === seq) setState(next)
      })
      .catch(() => {})
      .finally(() => {
        if (keepOpen) setBusyAction((current) => (current === action ? null : current))
      })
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
            {state?.launchAtLogin.available ? (
              <ToggleItem
                label="开机启动"
                checked={state.launchAtLogin.enabled}
                disabled={busyAction === 'toggle-launch-at-login'}
                onClick={() => invokeAction('toggle-launch-at-login', true)}
              />
            ) : null}
            {state?.wakeShortcut.available ? (
              <ToggleItem
                label="全局唤起"
                checked={state.wakeShortcut.enabled}
                disabled={busyAction === 'toggle-wake-shortcut'}
                title={`全局快捷键唤起窗口 (${state.wakeShortcut.accelerator})`}
                onClick={() => invokeAction('toggle-wake-shortcut', true)}
              />
            ) : null}
            <MenuItem label="检查更新…" onClick={() => invokeAction('check-for-updates')} />
          </div>

          <hr className="menu-separator" />

          <div className="desktop-menu-group">
            <button
              ref={moreButtonRef}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="desktop-menu-item"
              aria-expanded={moreOpen}
              aria-controls={moreId}
              onClick={() => setMoreOpen((prev) => !prev)}
            >
              <span className="desktop-menu-item-label">更多</span>
              <ChevronRight className="desktop-menu-subtoggle-chevron" aria-hidden="true" />
            </button>
            {moreOpen ? (
              <div id={moreId} role="group" aria-label="更多操作" className="desktop-menu-sublist">
                {MORE_ITEMS.map((item) => (
                  <MenuItem
                    key={item.action}
                    label={item.label}
                    title={item.title}
                    trailing={
                      item.external ? (
                        <ExternalLink className="desktop-menu-ext-icon" aria-hidden="true" />
                      ) : undefined
                    }
                    onClick={() => invokeAction(item.action)}
                  />
                ))}
                <MenuItem
                  label="关于 Ashore"
                  trailing={
                    state?.version ? (
                      <span className="desktop-menu-meta">{`v${state.version}`}</span>
                    ) : undefined
                  }
                  onClick={() => invokeAction('about')}
                />
              </div>
            ) : null}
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
