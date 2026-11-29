import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { ChevronRight, EllipsisVertical, ExternalLink, Minus, Plus } from 'lucide-react'
import { useDismissableLayer } from '@/components'
import type { DesktopMenuAction, DesktopMenuBridge, DesktopMenuState } from '@/platform'

type FocusTarget = 'first' | 'last'

const menuItemSelector =
  '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'

function SwitchPill({ checked }: { checked: boolean }) {
  return (
    <span className="desktop-menu-switch" data-checked={checked} aria-hidden="true">
      <span className="desktop-menu-switch-thumb" />
    </span>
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
  const [busyToggle, setBusyToggle] = useState<'launch' | 'wake' | null>(null)

  const refreshState = useCallback(() => {
    const seq = ++requestSeq.current
    void desktopMenu
      .getState()
      .then((next) => {
        if (requestSeq.current === seq) setState(next)
      })
      .catch(() => {})
  }, [desktopMenu])

  const openMenu = useCallback(
    (target: FocusTarget = 'first') => {
      setInitialFocus(target)
      setMoreOpen(false)
      setOpen(true)
      refreshState()
    },
    [refreshState],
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

  useEffect(() => {
    if (!open) return
    const onResize = () => refreshState()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open, refreshState])

  useLayoutEffect(() => {
    if (!open) return
    const panel = panelRef.current
    if (!panel) return
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>(menuItemSelector))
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
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>(menuItemSelector))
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
    if (!keepOpen) closeMenu(false)
    void desktopMenu
      .runAction(action)
      .then(() => {
        if (keepOpen) refreshState()
      })
      .catch(() => {})
  }

  function handleToggleLaunchAtLogin(): void {
    if (!state?.launchAtLogin.available || busyToggle) return
    const next = !state.launchAtLogin.enabled
    setBusyToggle('launch')
    void desktopMenu
      .setLaunchAtLogin(next)
      .then((actual) => {
        setState((prev) =>
          prev ? { ...prev, launchAtLogin: { ...prev.launchAtLogin, enabled: actual } } : prev,
        )
      })
      .catch(() => {})
      .finally(() => setBusyToggle(null))
  }

  function handleToggleWakeShortcut(): void {
    if (!state?.wakeShortcut.available || busyToggle) return
    const next = !state.wakeShortcut.enabled
    setBusyToggle('wake')
    void desktopMenu
      .setWakeShortcut(next)
      .then((actual) => {
        setState((prev) =>
          prev ? { ...prev, wakeShortcut: { ...prev.wakeShortcut, enabled: actual } } : prev,
        )
      })
      .catch(() => {})
      .finally(() => setBusyToggle(null))
  }

  const zoomPercent = state?.zoomPercent ?? 100
  const showLaunchAtLogin = Boolean(state?.launchAtLogin.available)
  const showWakeShortcut = Boolean(state?.wakeShortcut.available)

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
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="desktop-menu-item"
              title="切换全屏 (F11)"
              onClick={() => invokeAction('toggle-fullscreen')}
            >
              <span className="desktop-menu-item-label">
                {state?.fullScreen ? '退出全屏' : '进入全屏'}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="desktop-menu-item"
              onClick={() => invokeAction('reset-window-layout')}
            >
              <span className="desktop-menu-item-label">恢复默认布局</span>
            </button>
          </div>

          <hr className="menu-separator" />

          <div className="desktop-menu-group">
            {showLaunchAtLogin ? (
              <button
                type="button"
                role="menuitemcheckbox"
                tabIndex={-1}
                className="desktop-menu-item"
                aria-checked={state?.launchAtLogin.enabled ?? false}
                disabled={busyToggle === 'launch'}
                onClick={handleToggleLaunchAtLogin}
              >
                <span className="desktop-menu-item-label">开机启动</span>
                <SwitchPill checked={state?.launchAtLogin.enabled ?? false} />
              </button>
            ) : null}
            {showWakeShortcut ? (
              <button
                type="button"
                role="menuitemcheckbox"
                tabIndex={-1}
                className="desktop-menu-item"
                aria-checked={state?.wakeShortcut.enabled ?? false}
                disabled={busyToggle === 'wake'}
                title={`全局快捷键唤起窗口 (${state?.wakeShortcut.accelerator ?? 'Ctrl+Alt+E'})`}
                onClick={handleToggleWakeShortcut}
              >
                <span className="desktop-menu-item-label">全局唤起</span>
                <SwitchPill checked={state?.wakeShortcut.enabled ?? false} />
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="desktop-menu-item"
              onClick={() => invokeAction('check-for-updates')}
            >
              <span className="desktop-menu-item-label">检查更新…</span>
            </button>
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
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  onClick={() => invokeAction('open-logs')}
                >
                  <span className="desktop-menu-item-label">打开日志目录</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  onClick={() => invokeAction('open-config')}
                >
                  <span className="desktop-menu-item-label">打开配置目录</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  title="重新加载 (Ctrl+R)"
                  onClick={() => invokeAction('reload')}
                >
                  <span className="desktop-menu-item-label">重新加载</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  title="开发者工具 (Ctrl+Shift+I)"
                  onClick={() => invokeAction('toggle-dev-tools')}
                >
                  <span className="desktop-menu-item-label">开发者工具</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  onClick={() => invokeAction('open-homepage')}
                >
                  <span className="desktop-menu-item-label">项目主页</span>
                  <ExternalLink className="desktop-menu-ext-icon" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  onClick={() => invokeAction('report-issue')}
                >
                  <span className="desktop-menu-item-label">问题反馈</span>
                  <ExternalLink className="desktop-menu-ext-icon" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="desktop-menu-item"
                  onClick={() => invokeAction('about')}
                >
                  <span className="desktop-menu-item-label">关于 Athena</span>
                  {state?.version ? (
                    <span className="desktop-menu-meta">{`v${state.version}`}</span>
                  ) : null}
                </button>
              </div>
            ) : null}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="desktop-menu-item danger-action"
              title="退出应用 (Alt+F4)"
              onClick={() => invokeAction('quit')}
            >
              <span className="desktop-menu-item-label">退出</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
