import { useMemo, type RefObject } from 'react'

export interface ComposerPopoverAnchor {
  getBoundingClientRect: () => DOMRect
  readonly contextElement: Element | undefined
}

function composerFor(trigger: HTMLElement) {
  return trigger.closest('.composer-cluster') ?? trigger.closest('.composer') ?? trigger
}

/**
 * 为聊天输入栏浮层生成虚拟定位锚点：
 * 纵向贴合整块输入栏容器（`.composer-cluster` / `.composer`），防止弹层遮挡文本编辑区；
 * 横向对齐触发胶囊（窄屏可切换为对齐输入栏左缘），并让 Floating UI 自动监听容器尺寸变化。
 */
export function useComposerPopoverAnchor(
  triggerRef: RefObject<HTMLElement | null>,
  alignToComposer?: MediaQueryList,
): ComposerPopoverAnchor {
  return useMemo(
    () => ({
      getBoundingClientRect(): DOMRect {
        const trigger = triggerRef.current
        if (!trigger) return new DOMRect()
        const composer = composerFor(trigger).getBoundingClientRect()
        const horizontal = alignToComposer?.matches ? composer : trigger.getBoundingClientRect()
        return new DOMRect(horizontal.left, composer.top, horizontal.width, composer.height)
      },
      get contextElement() {
        const trigger = triggerRef.current
        return trigger ? composerFor(trigger) : undefined
      },
    }),
    [triggerRef, alignToComposer],
  )
}
