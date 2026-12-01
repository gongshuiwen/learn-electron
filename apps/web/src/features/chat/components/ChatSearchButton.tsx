import type { RefObject } from 'react'
import { SidebarSearchIcon } from '@/components'
import { shortcutLabel } from '@/lib'

export function ChatSearchButton({
  buttonRef,
  searching,
  onToggle,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>
  searching: boolean
  onToggle: () => void
}) {
  return (
    <button
      ref={buttonRef}
      className="icon-button sidebar-search"
      type="button"
      aria-label="搜索对话"
      aria-expanded={searching}
      aria-haspopup="dialog"
      title={`搜索对话 (${shortcutLabel('K')})`}
      onClick={onToggle}
    >
      <SidebarSearchIcon />
    </button>
  )
}
