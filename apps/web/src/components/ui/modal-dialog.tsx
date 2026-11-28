import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** 统一原生 <dialog> 的模态打开、卸载关闭与忙碌态 Escape 拦截 */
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

  // 在首帧绘制前进入 top-layer，卸载清理时关闭以便浏览器自动恢复原焦点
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
        // 统一交由 React 状态受控卸载，并在异步操作进行中阻止 Escape 关闭
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      {children}
    </dialog>
  )
}
