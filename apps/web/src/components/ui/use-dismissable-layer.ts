import { useEffect, useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react'

export type DismissReason = 'pointer' | 'escape' | 'blur'

/**
 * 浮层统一关闭钩子：处理外部点击、Escape 按键与焦点移出。
 * 监听使用捕获阶段，以便先关闭内层浮层（如设置搜索），而不误关外层抽屉或弹窗。
 */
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
      // 输入法组合输入期间按 Escape 应取消候选词，而不是关闭浮层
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
