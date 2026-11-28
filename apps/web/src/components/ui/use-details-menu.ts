import { useRef, useState, type ToggleEvent } from 'react'
import { useDismissableLayer } from './use-dismissable-layer'

export function useDetailsMenu() {
  const ref = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)

  function close(restoreFocus = true): void {
    const details = ref.current
    if (!details?.open) return
    details.open = false
    if (restoreFocus) details.querySelector('summary')?.focus({ preventScroll: true })
  }

  useDismissableLayer({
    open,
    refs: [ref],
    onDismiss: (reason) => close(reason === 'escape'),
  })

  function onToggle(event: ToggleEvent<HTMLDetailsElement>): void {
    setOpen(event.currentTarget.open)
  }

  return { open, close: () => close(true), detailsProps: { ref, onToggle } }
}
