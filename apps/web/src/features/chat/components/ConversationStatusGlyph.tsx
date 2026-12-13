import { cn } from '@/lib'
import type { SidebarVisualStatus } from '../state/conversation-activity'

export function ConversationStatusGlyph({
  status,
  className,
}: {
  status: SidebarVisualStatus
  className?: string | undefined
}) {
  return (
    <span
      data-slot="conversation-status-glyph"
      data-status={status}
      aria-hidden="true"
      className={cn(
        'conversation-status inline-flex size-3.5 shrink-0 items-center justify-center',
        className,
      )}
    >
      {status === 'running' ? (
        <svg
          viewBox="0 0 12 12"
          fill="none"
          className="size-3 shrink-0 text-primary-text motion-safe:animate-spin"
        >
          <circle
            cx="6"
            cy="6"
            r="4.5"
            stroke="currentColor"
            strokeOpacity="0.24"
            strokeWidth="1.5"
          />
          <path
            d="M 6 1.5 A 4.5 4.5 0 1 1 1.5 6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      ) : status === 'waiting_approval' ? (
        <span className="size-1.5 shrink-0 rounded-full bg-warning ring-2 ring-warning/30 motion-safe:animate-status-pulse forced-colors:border forced-colors:border-[CanvasText]" />
      ) : status === 'failed' ? (
        <svg viewBox="0 0 12 12" fill="none" className="size-3 shrink-0 text-destructive-text">
          <circle cx="6" cy="6" r="4.75" stroke="currentColor" strokeWidth="1.35" />
          <line
            x1="6"
            y1="3.5"
            x2="6"
            y2="6.5"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <circle cx="6" cy="8.45" r="0.75" fill="currentColor" />
        </svg>
      ) : (
        <span className="size-1.5 shrink-0 rounded-full bg-success forced-colors:border forced-colors:border-[CanvasText]" />
      )}
    </span>
  )
}
