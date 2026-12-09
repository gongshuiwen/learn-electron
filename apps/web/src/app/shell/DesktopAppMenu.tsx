import { useCallback, useRef, useState } from 'react'
import { EllipsisVertical, Minus, Plus } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components'
import type { DesktopMenuAction, DesktopMenuBridge, DesktopMenuState } from '@/platform'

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
              className="icon-button desktop-menu-trigger"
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
          <div className="desktop-menu-zoom-row">
            <span className="desktop-menu-zoom-label">缩放</span>
            <div className="desktop-menu-zoom-group" role="group" aria-label="缩放控制">
              <DropdownMenuItem
                closeOnClick={false}
                className="desktop-menu-zoom-btn min-h-0 w-auto justify-center gap-0 p-0"
                aria-label="缩小"
                title="缩小 (Ctrl+-)"
                onClick={() => invokeAction('zoom-out', true)}
              >
                <Minus aria-hidden="true" />
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                className="desktop-menu-zoom-value min-h-[26px] w-auto justify-center gap-0"
                data-modified={zoomPercent !== 100 || undefined}
                aria-label={`重置缩放，当前 ${zoomPercent}%`}
                title="重置缩放 (Ctrl+0)"
                onClick={() => invokeAction('reset-zoom', true)}
              >
                {`${zoomPercent}%`}
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                className="desktop-menu-zoom-btn min-h-0 w-auto justify-center gap-0 p-0"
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
              <span className="desktop-menu-item-label">
                {state?.fullScreen ? '退出全屏' : '进入全屏'}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              onClick={() => invokeAction('reset-window-layout')}
            >
              <span className="desktop-menu-item-label">恢复默认布局</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>

          <DropdownMenuSeparator />

          <DropdownMenuGroup>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              title="重新加载 (Ctrl+R)"
              onClick={() => invokeAction('reload')}
            >
              <span className="desktop-menu-item-label">重新加载</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="min-h-8 px-2.5"
              title="开发者工具 (Ctrl+Shift+I)"
              onClick={() => invokeAction('toggle-dev-tools')}
            >
              <span className="desktop-menu-item-label">开发者工具</span>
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
              <span className="desktop-menu-item-label">退出</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
