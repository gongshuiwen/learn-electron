import { createElement, useLayoutEffect, useMemo, useState, type ComponentType } from 'react'

const DEFAULT_COLLISION_PADDING = 8

type SidePadding = Partial<Record<'top' | 'right' | 'bottom' | 'left', number | undefined>>
type ChromeCollisionPadding = number | SidePadding

function readChromeTopInset(): number {
  if (typeof window === 'undefined') return 0
  const value = Number.parseFloat(
    window.getComputedStyle(document.documentElement).getPropertyValue('--chrome-top'),
  )
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : 0
}

function useChromeCollisionPadding(
  padding: ChromeCollisionPadding = DEFAULT_COLLISION_PADDING,
): ChromeCollisionPadding {
  const chromeTop = readChromeTopInset()
  return useMemo<ChromeCollisionPadding>(() => {
    if (chromeTop <= 0) return padding
    if (typeof padding === 'number') {
      return { top: chromeTop + padding, right: padding, bottom: padding, left: padding }
    }
    return { ...padding, top: chromeTop + (padding.top ?? DEFAULT_COLLISION_PADDING) }
  }, [chromeTop, padding])
}

/**
 * 为非模态定位浮层叠加桌面顶部 `--chrome-top` 安全区；置于 `Portal` 内以便每次打开读取最新值。
 */
export function ChromeSafePositioner<
  Props extends { collisionPadding?: ChromeCollisionPadding | undefined },
>({
  as,
  collisionPadding = DEFAULT_COLLISION_PADDING,
  ...props
}: {
  as: ComponentType<Props>
  collisionPadding?: ChromeCollisionPadding | undefined
} & Omit<Props, 'as' | 'collisionPadding'>) {
  const safeCollisionPadding = useChromeCollisionPadding(collisionPadding)
  return createElement(as, {
    ...props,
    collisionPadding: safeCollisionPadding,
  } as unknown as Props)
}

const openOverlayStack: symbol[] = []
const consumedEscapeEvents = new WeakSet<Event>()

interface EscapeChangeDetails {
  reason: string
  event?: Event | undefined
  cancel: () => void
  allowPropagation: () => void
}

function registerOverlay(id: symbol): void {
  const existing = openOverlayStack.indexOf(id)
  if (existing !== -1) openOverlayStack.splice(existing, 1)
  openOverlayStack.push(id)
}

function unregisterOverlay(id: symbol): void {
  const index = openOverlayStack.indexOf(id)
  if (index !== -1) openOverlayStack.splice(index, 1)
}

function shouldBlockEscape(id: symbol, event: Event | undefined): boolean {
  if (event && consumedEscapeEvents.has(event)) return true
  if (openOverlayStack.length > 0 && openOverlayStack[openOverlayStack.length - 1] !== id) {
    return true
  }
  if (event) consumedEscapeEvents.add(event)
  return false
}

/**
 * 协调统一 Portal 栈中所有可由 Escape 关闭的浮层（Dialog / AlertDialog / Sheet / Select / Popover / Menu / ContextMenu / Tooltip）：
 * 1. 仅栈顶浮层允许响应本次 Escape；
 * 2. 一旦栈顶消费该 KeyboardEvent，记入 WeakSet，防止同一按键穿透关闭下层弹窗。
 */
export function useOverlayOpenChange<Details extends EscapeChangeDetails>(
  open: boolean | undefined,
  defaultOpen: boolean,
  onOpenChange: ((nextOpen: boolean, details: Details) => void) | undefined,
): (nextOpen: boolean, details: Details) => void {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const [id] = useState(() => Symbol('overlay'))
  const isOpen = open ?? uncontrolledOpen

  useLayoutEffect(() => {
    if (!isOpen) return
    registerOverlay(id)
    return () => {
      unregisterOverlay(id)
    }
  }, [id, isOpen])

  return (nextOpen, details) => {
    if (!nextOpen && details.reason === 'escape-key' && shouldBlockEscape(id, details.event)) {
      details.cancel()
      details.allowPropagation()
      return
    }
    if (open === undefined) setUncontrolledOpen(nextOpen)
    onOpenChange?.(nextOpen, details)
  }
}
