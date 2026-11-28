import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function ModalDialog({
  labelledBy,
  busy = false,
  className,
  onClose,
  onOpen,
  children,
}: {
  labelledBy: string
  busy?: boolean
  className?: string
  onClose: () => void
  onOpen?: (dialog: HTMLDialogElement) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const opened = useRef(onOpen)
  useLayoutEffect(() => {
    opened.current = onOpen
  }, [onOpen])

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    opened.current?.(dialog)
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className={
        className ? `ui-dialog prototype-dialog ${className}` : 'ui-dialog prototype-dialog'
      }
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      {children}
    </dialog>
  )
}
