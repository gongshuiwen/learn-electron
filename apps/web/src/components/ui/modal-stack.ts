import { useLayoutEffect, useState } from 'react'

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
 * 协调统一 Portal 栈中所有可由 Escape 关闭的浮层（Dialog / AlertDialog / Sheet / Popover / Menu / ContextMenu / Tooltip）：
 * 1. 仅栈顶浮层允许响应本次 Escape；
 * 2. 一旦栈顶消费该 KeyboardEvent，记入 WeakSet，防止同一按键穿透关闭下层弹窗（即使事件监听顺序导致先卸载栈顶）。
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
