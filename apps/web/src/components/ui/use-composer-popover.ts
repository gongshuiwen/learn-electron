import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

export interface ComposerPopoverOptions {
  triggerRef: RefObject<HTMLElement | null>
  placement?: 'up' | 'down'
  align?: 'start' | 'end'
  width: number
  minSpaceDown: number
  minSpaceUp: number
  minHeight: number
  maxHeight: number
}

export function useComposerPopover({
  triggerRef,
  placement = 'up',
  align = 'start',
  width: preferredWidth,
  minSpaceDown,
  minSpaceUp,
  minHeight,
  maxHeight: preferredMaxHeight,
}: ComposerPopoverOptions) {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined)
  const [resolvedPlacement, setResolvedPlacement] = useState<'up' | 'down'>(placement)

  useLayoutEffect(() => {
    const updatePosition = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      const anchor = trigger.closest('.composer-cluster') ?? trigger.closest('.composer') ?? trigger
      const anchorRect = anchor.getBoundingClientRect()
      const triggerRect = trigger.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const width = Math.min(preferredWidth, viewportWidth - 16)
      const rawLeft = align === 'end' ? triggerRect.right - width : triggerRect.left
      const left = Math.max(8, Math.min(rawLeft, viewportWidth - width - 8))
      const margin = 8
      const edgeGap = 10
      const spaceAbove = Math.max(0, anchorRect.top - margin - edgeGap)
      const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - margin - edgeGap)
      const openDown =
        placement === 'down'
          ? spaceBelow >= minSpaceDown || spaceBelow >= spaceAbove
          : spaceAbove < minSpaceUp && spaceBelow > spaceAbove
      const maxHeight = Math.max(
        minHeight,
        Math.min(preferredMaxHeight, Math.floor(openDown ? spaceBelow : spaceAbove)),
      )

      setResolvedPlacement(openDown ? 'down' : 'up')
      setStyle(
        openDown
          ? { position: 'fixed', top: anchorRect.bottom + margin, left, width, maxHeight }
          : {
              position: 'fixed',
              bottom: viewportHeight - anchorRect.top + margin,
              left,
              width,
              maxHeight,
            },
      )
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    const composer =
      triggerRef.current?.closest('.composer-cluster') ?? triggerRef.current?.closest('.composer')
    const observer = composer ? new ResizeObserver(updatePosition) : null
    if (composer && observer) observer.observe(composer)
    return () => {
      window.removeEventListener('resize', updatePosition)
      observer?.disconnect()
    }
  }, [
    align,
    minHeight,
    minSpaceDown,
    minSpaceUp,
    placement,
    preferredMaxHeight,
    preferredWidth,
    triggerRef,
  ])

  return { style, placement: resolvedPlacement }
}
