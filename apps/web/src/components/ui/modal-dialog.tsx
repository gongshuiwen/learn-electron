import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'

function isPointerOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

/** 统一原生 `<dialog>` 的模态打开、卸载关闭、轻关闭兼容兜底与忙碌态 Escape 拦截 */
export function ModalDialog({
  labelledBy,
  busy = false,
  lightDismiss = false,
  variant = 'default',
  className,
  onClose,
  onOpen,
  children,
}: {
  labelledBy: string
  busy?: boolean
  lightDismiss?: boolean
  variant?: 'default' | 'fullscreen'
  className?: string
  onClose: () => void
  onOpen?: (dialog: HTMLDialogElement) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const callbacks = useRef({ onOpen, onClose, busy })
  useLayoutEffect(() => {
    callbacks.current = { onOpen, onClose, busy }
  })

  // 在首帧绘制前进入 top-layer，卸载清理时关闭以便浏览器自动恢复原焦点
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (lightDismiss) dialog.setAttribute('closedby', 'any')
    if (!dialog.open) dialog.showModal()
    callbacks.current.onOpen?.(dialog)
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [lightDismiss])

  // 为尚未支持原生 closedby="any" 的浏览器提供点击遮罩关闭兜底（按下与抬起均在外侧才关闭，避免拖选误关）
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || !lightDismiss || 'closedBy' in HTMLDialogElement.prototype) return
    let pressedOutside = false
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isPointerOutsideDialog(event, dialog)
    }
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && !callbacks.current.busy && isPointerOutsideDialog(event, dialog)) {
        callbacks.current.onClose()
      }
      pressedOutside = false
    }
    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown)
      dialog.removeEventListener('pointerup', onPointerUp)
    }
  }, [lightDismiss])

  const baseClass =
    variant === 'fullscreen' ? 'ui-dialog markdown-fullscreen-dialog' : 'ui-dialog prototype-dialog'

  return (
    <dialog
      ref={ref}
      className={className ? `${baseClass} ${className}` : baseClass}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        // 统一交由 React 状态受控卸载，并在异步操作进行中阻止 Escape 关闭
        event.preventDefault()
        if (!busy) onClose()
      }}
      onClose={lightDismiss ? () => onClose() : undefined}
    >
      {children}
    </dialog>
  )
}
