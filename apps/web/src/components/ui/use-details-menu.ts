import { useEffect, useRef, useState, type KeyboardEvent, type ToggleEvent } from 'react'

export function useDetailsMenu() {
  const ref = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const details = ref.current
    if (!open || !details) return
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !details.contains(event.target)) details.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function close(): void {
    const details = ref.current
    if (!details?.open) return
    details.open = false
    details.querySelector('summary')?.focus({ preventScroll: true })
  }

  function onToggle(event: ToggleEvent<HTMLDetailsElement>): void {
    setOpen(event.currentTarget.open)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDetailsElement>): void {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.preventDefault()
      close()
    }
  }

  return { open, close, detailsProps: { ref, onToggle, onKeyDown } }
}
