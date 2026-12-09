import { useMemo, type RefObject } from 'react'

export interface ComposerPopoverAnchor {
  getBoundingClientRect: () => DOMRect
  readonly contextElement: Element | undefined
}

/**
 * 为聊天输入栏浮层生成虚拟定位锚点：
 * 纵向贴合整块输入栏容器（`.composer-cluster` / `.composer`），防止弹层遮挡文本编辑区；
 * 横向对齐触发胶囊（窄屏可切换为对齐输入栏左缘），并让 Floating UI 自动监听容器尺寸变化。
 */
export function useComposerPopoverAnchor(
  triggerRef: RefObject<HTMLElement | null>,
  options?: { narrowMatchContainer?: boolean },
): ComposerPopoverAnchor {
  const narrowMatchContainer = Boolean(options?.narrowMatchContainer)
  return useMemo(
    () => ({
      getBoundingClientRect(): DOMRect {
        const trigger = triggerRef.current
        if (!trigger) return new DOMRect()
        const container =
          trigger.closest('.composer-cluster') ?? trigger.closest('.composer') ?? trigger
        const containerRect = container.getBoundingClientRect()
        const triggerRect = trigger.getBoundingClientRect()
        const useContainerX = narrowMatchContainer && window.innerWidth <= 560
        const left = useContainerX ? containerRect.left : triggerRect.left
        const width = useContainerX ? containerRect.width : triggerRect.width
        return new DOMRect(left, containerRect.top, width, containerRect.height)
      },
      get contextElement() {
        const trigger = triggerRef.current
        if (!trigger) return undefined
        return trigger.closest('.composer-cluster') ?? trigger.closest('.composer') ?? trigger
      },
    }),
    [triggerRef, narrowMatchContainer],
  )
}
