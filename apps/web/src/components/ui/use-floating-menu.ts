import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useDismissableLayer } from './use-dismissable-layer'

export type FloatingMenuFocus = 'first' | 'last'

function enabledMenuItems(menu: HTMLElement): HTMLButtonElement[] {
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))
}

export function focusMenuItem(menu: HTMLElement, target: FloatingMenuFocus = 'first'): void {
  const items = enabledMenuItems(menu)
  const item = target === 'last' ? items.at(-1) : items[0]
  ;(item ?? menu).focus({ preventScroll: true })
}

export function handleMenuKeyDown(event: KeyboardEvent<HTMLElement>, onTabOut?: () => void): void {
  if (event.key === 'Tab') {
    onTabOut?.()
    return
  }
  const items = enabledMenuItems(event.currentTarget)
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

/**
 * 统一的 Portal 浮层菜单控制钩子：
 * 管理挂载宿主（支持在原生 `<dialog>` top-layer 内正常弹出）、自动上下翻转定位、滚动收起与失焦/Esc 关闭。
 */
export function useFloatingMenu(options?: {
  onOpenChange?: ((open: boolean) => void) | undefined
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const [initialFocus, setInitialFocus] = useState<FloatingMenuFocus>('first')
  const onOpenChangeRef = useRef(options?.onOpenChange)

  useLayoutEffect(() => {
    onOpenChangeRef.current = options?.onOpenChange
  })

  const openMenu = useCallback((focus: FloatingMenuFocus = 'first') => {
    setPortalHost(triggerRef.current?.closest('dialog') ?? document.body)
    setInitialFocus(focus)
    setOpen(true)
    onOpenChangeRef.current?.(true)
  }, [])

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    setPortalHost(null)
    onOpenChangeRef.current?.(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    const menu = menuRef.current
    if (!menu) return
    const updatePosition = () => {
      const button = triggerRef.current
      if (!button) return
      const gap = 4
      const margin = 8
      const rect = button.getBoundingClientRect()
      const menuWidth = menu.offsetWidth
      const menuHeight = menu.offsetHeight
      const spaceBelow = window.innerHeight - rect.bottom - margin
      const spaceAbove = rect.top - margin
      const openUpward = spaceBelow < menuHeight + gap && spaceAbove > spaceBelow
      const left = Math.max(
        margin,
        Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - margin),
      )
      const top = openUpward
        ? Math.max(margin, rect.top - menuHeight - gap)
        : Math.min(window.innerHeight - menuHeight - margin, rect.bottom + gap)
      menu.style.left = `${Math.round(left)}px`
      menu.style.top = `${Math.round(top)}px`
      menu.dataset.side = openUpward ? 'top' : 'bottom'
    }
    updatePosition()
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      close(false)
    }
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, close])

  const { onBlur } = useDismissableLayer({
    open,
    refs: [menuRef, triggerRef],
    onDismiss: (reason) => close(reason === 'escape'),
  })

  return {
    open,
    menuId,
    triggerRef,
    menuRef,
    portalHost,
    initialFocus,
    openMenu,
    close,
    onBlur,
  }
}
