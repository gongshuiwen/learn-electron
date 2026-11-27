import type { RefObject } from 'react'
import { Search } from 'lucide-react'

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
      title="搜索对话"
      onClick={onToggle}
    >
      <Search aria-hidden="true" />
    </button>
  )
}
