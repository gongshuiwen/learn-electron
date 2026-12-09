import type { RefObject } from 'react'
import { SidebarSearchIcon } from '@/components'
import { cn, shortcutLabel } from '@/lib'
import { railButtonBaseClass } from './rail-styles'

export function ChatSearchButton({
  buttonRef,
  searching,
  title,
  onToggle,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>
  searching: boolean
  title?: string | null | undefined
  onToggle: () => void
}) {
  const resolvedTitle = title === null ? undefined : (title ?? `搜索对话 (${shortcutLabel('K')})`)

  return (
    <button
      ref={buttonRef}
      className={cn(
        railButtonBaseClass,
        'aria-expanded:border-selected-border aria-expanded:bg-surface aria-expanded:text-ink aria-expanded:shadow-sm',
      )}
      type="button"
      aria-label="搜索对话"
      aria-expanded={searching}
      aria-haspopup="dialog"
      title={resolvedTitle}
      onClick={onToggle}
    >
      <SidebarSearchIcon />
    </button>
  )
}
