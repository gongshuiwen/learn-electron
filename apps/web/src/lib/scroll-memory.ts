import { useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react'
import { readScrollTop } from './scroll-position'

export type ScrollPositions = RefObject<Map<string, number>>

export function useScrollMemory<T extends HTMLElement>(positions: ScrollPositions, key: string) {
  const ref = useRef<T>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const restore = () => {
      if (element.clientHeight) element.scrollTop = positions.current.get(key) ?? 0
    }
    restore()
    const observer = new ResizeObserver(restore)
    observer.observe(element)
    if (element.childElementCount === 1 && element.firstElementChild)
      observer.observe(element.firstElementChild)
    window.addEventListener('resize', restore)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', restore)
    }
  }, [key, positions])

  function onScroll(event: UIEvent<T>) {
    const saved = positions.current.get(key) ?? 0
    const top = readScrollTop(event.currentTarget, saved)
    if (top !== saved) positions.current.set(key, top)
  }

  return { ref, onScroll }
}
