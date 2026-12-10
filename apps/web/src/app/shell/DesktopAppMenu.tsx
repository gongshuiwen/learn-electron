import { useCallback, useRef, useState } from 'react'
import { EllipsisVertical, Minus, Plus } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  iconButtonVariants,
} from '@/components'
import { cn } from '@/lib'
import type { DesktopMenuAction, DesktopMenuBridge, DesktopMenuState } from '@/platform'

const zoomStepItemClass =
  'grid size-[26px] min-h-0 w-auto place-items-center justify-center gap-0 rounded-sm p-0 text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground active:bg-foreground/10 [&_svg]:size-4'

export function DesktopAppMenu({
  desktopMenu,
  onStateChange,
}: {
  desktopMenu: DesktopMenuBridge
  onStateChange?: ((state: DesktopMenuState) => void) | undefined
}) {
  const requestSeq = useRef(0)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<DesktopMenuState | null>(null)

  const syncState = useCallback(() => {
    const seq = ++requestSeq.current
    void desktopMenu
      .getState()
      .then((next) => {
        if (requestSeq.current !== seq) return
        setState(next)
        onStateChange?.(next)
      })
      .catch(() => {})
  }, [desktopMenu, onStateChange])

  function invokeAction(action: DesktopMenuAction, keepOpen = false): void {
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
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) syncState()
        }}
      >
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={cn(
                iconButtonVariants({ size: 'xs' }),
                'desktop-menu-trigger rounded-md aria-expanded:bg-accent aria-expanded:text-foreground',
              )}
              aria-label="应用菜单"
              title="应用菜单"
            />
          }
        >
          <EllipsisVertical aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          aria-label="应用菜单"
          align="end"
          sideOffset={2}
          className="desktop-menu-panel thin-scroll max-h-[calc(100dvh-52px)] w-[212px] overflow-y-auto"
        >
          <div className="flex min-h-8 items-center justify-between gap-2 py-0.5 ps-2.5 pe-1">
            <span className="text-sm text-foreground">缩放</span>
            <div className="inline-flex items-center gap-0.5" role="group" aria-label="缩放控制">
              <DropdownMenuItem
                closeOnClick={false}
                className={zoomStepItemClass}
                aria-label="缩小"
                title="缩小 (Ctrl+-)"
                onClick={() => invokeAction('zoom-out', true)}
              >
                <Minus aria-hidden="true" />
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                className="min-h-[26px] w-auto min-w-11 justify-center gap-0 rounded-sm px-1 text-center font-mono text-xs text-muted-foreground tabular-nums transition-colors duration-100 hover:bg-accent hover:text-foreground data-[modified]:font-semibold data-[modified]:text-primary-text"
                data-modified={zoomPercent !== 100 || undefined}
                aria-label={`重置缩放，当前 ${zoomPercent}%`}
                title="重置缩放 (Ctrl+0)"
                onClick={() => invokeAction('reset-zoom', true)}
              >
                {`${zoomPercent}%`}
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                className={zoomStepItemClass}
                aria-label="放大"
                title="放大 (Ctrl+=)"
                onClick={() => invokeAction('zoom-in', true)}
              >
                <Plus aria-hidden="true" />
              </DropdownMenuItem>
            </div>
          </div>

          <DropdownMenuGroup>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              title="切换全屏 (F11)"
              onClick={() => invokeAction('toggle-fullscreen')}
            >
              <span className="min-w-0 flex-1 truncate">
                {state?.fullScreen ? '退出全屏' : '进入全屏'}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              onClick={() => invokeAction('reset-window-layout')}
            >
              <span className="min-w-0 flex-1 truncate">恢复默认布局</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>

          <DropdownMenuSeparator />

          <DropdownMenuGroup>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              title="重新加载 (Ctrl+R)"
              onClick={() => invokeAction('reload')}
            >
              <span className="min-w-0 flex-1 truncate">重新加载</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              title="开发者工具 (Ctrl+Shift+I)"
              onClick={() => invokeAction('toggle-dev-tools')}
            >
              <span className="min-w-0 flex-1 truncate">开发者工具</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>

          <DropdownMenuSeparator />

          <DropdownMenuGroup>
            <DropdownMenuItem
              variant="destructive"
              className="min-h-8 px-2.5"
              title="退出应用 (Alt+F4)"
              onClick={() => invokeAction('quit')}
            >
              <span className="min-w-0 flex-1 truncate">退出</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
