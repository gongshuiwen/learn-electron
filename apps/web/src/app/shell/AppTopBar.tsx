import { useEffect, useState, type ReactNode } from 'react'
import { Pin } from 'lucide-react'
import { iconButtonVariants, Toggle, Tooltip, TooltipContent, TooltipTrigger } from '@/components'
import { cn, shortcutLabel } from '@/lib'
import { platform, type DesktopMenuAction, type DesktopMenuState } from '@/platform'
import { DesktopAppMenu } from './DesktopAppMenu'

type DesktopTopBarState = {
  fullScreen: boolean
  alwaysOnTop: boolean
  zoomPercent: number
  busyAction: DesktopMenuAction | null
  runAction: (action: DesktopMenuAction) => Promise<void>
  applyState: (state: DesktopMenuState) => void
}

export function AppTopBar({
  windowChrome,
  desktop,
  leading,
  center,
  trailing,
}: {
  windowChrome?: 'inset' | 'overlay' | undefined
  desktop?: DesktopTopBarState | undefined
  leading?: ReactNode
  center?: ReactNode
  trailing?: ReactNode
}) {
  const [focused, setFocused] = useState(true)

  useEffect(() => {
    if (!windowChrome) return
    const onFocus = () => setFocused(true)
    const onBlur = () => setFocused(false)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
    }
  }, [windowChrome])

  const desktopMenu = windowChrome ? platform.desktopMenu : undefined

  return (
    <header
      data-slot="app-topbar"
      className="app-topbar"
      data-window-focused={windowChrome && !focused ? 'false' : undefined}
    >
      <div className="app-topbar-inner">
        <div data-slot="app-topbar-leading" className="app-topbar-leading">
          {leading}
        </div>
        <div data-slot="app-topbar-center" className="app-topbar-center">
          {center}
        </div>
        <div data-slot="app-topbar-trailing" className="app-topbar-trailing">
          {windowChrome && desktop ? (
            <>
              {desktop.zoomPercent !== 100 ? (
                <button
                  type="button"
                  className="desktop-bar-zoom-reset inline-flex h-[22px] shrink-0 items-center rounded-md bg-primary-soft px-1.5 font-mono text-xs leading-none font-medium text-primary-text tabular-nums transition-colors duration-100 disabled:opacity-50"
                  aria-label={`重置缩放，当前 ${desktop.zoomPercent}%`}
                  title={`当前缩放 ${desktop.zoomPercent}%，点击重置 (${shortcutLabel('0')})`}
                  disabled={desktop.busyAction === 'reset-zoom'}
                  onClick={() => void desktop.runAction('reset-zoom')}
                >
                  {`${desktop.zoomPercent}%`}
                </button>
              ) : null}
              {!desktop.fullScreen && desktopMenu ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toggle
                        size="sm"
                        pressed={desktop.alwaysOnTop}
                        className={cn(
                          iconButtonVariants({ size: 'topbar' }),
                          'min-w-0 p-0 data-pressed:bg-selected data-pressed:text-foreground',
                        )}
                        aria-label={desktop.alwaysOnTop ? '取消窗口置顶' : '窗口置顶'}
                        disabled={desktop.busyAction === 'toggle-always-on-top'}
                        onPressedChange={() => void desktop.runAction('toggle-always-on-top')}
                      />
                    }
                  >
                    <Pin
                      strokeWidth={1.7}
                      className={cn(
                        'transition-transform duration-150',
                        desktop.alwaysOnTop ? 'rotate-0' : 'rotate-[32deg]',
                      )}
                      aria-hidden="true"
                    />
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {desktop.alwaysOnTop ? '取消窗口置顶' : '窗口置顶'}
                  </TooltipContent>
                </Tooltip>
              ) : null}
              {windowChrome === 'overlay' && desktopMenu ? (
                <DesktopAppMenu desktopMenu={desktopMenu} onStateChange={desktop.applyState} />
              ) : null}
            </>
          ) : null}
          {trailing}
        </div>
      </div>
    </header>
  )
}
