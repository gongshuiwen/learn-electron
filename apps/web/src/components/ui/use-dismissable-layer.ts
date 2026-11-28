import { useEffect, useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react'

export type DismissReason = 'pointer' | 'escape' | 'blur'

export function useDismissableLayer({
  open,
  refs,
  onDismiss,
}: {
  open: boolean
  refs: readonly RefObject<HTMLElement | null>[]
  onDismiss: (reason: DismissReason) => void
}) {
  const latest = useRef({ refs, onDismiss })
  useLayoutEffect(() => {
    latest.current = { refs, onDismiss }
  })

  useEffect(() => {
    if (!open) return
    const contains = (node: Node) => latest.current.refs.some((ref) => ref.current?.contains(node))
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !contains(event.target)) {
        latest.current.onDismiss('pointer')
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      latest.current.onDismiss('escape')
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  function onBlur(event: FocusEvent<HTMLElement>): void {
    const next = event.relatedTarget
    if (next instanceof Node && !refs.some((ref) => ref.current?.contains(next))) {
      onDismiss('blur')
    }
  }

  return { onBlur }
}
