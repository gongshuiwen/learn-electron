import type { SidebarVisualStatus } from '../state/conversation-activity'

export const railButtonBaseClass =
  'group relative inline-grid size-9 shrink-0 place-items-center rounded-lg border border-transparent text-muted-foreground transition-[background-color,color,border-color,transform] duration-100 not-disabled:hover:bg-accent not-disabled:hover:text-foreground not-disabled:active:bg-foreground/13 motion-safe:not-disabled:active:scale-[0.96] disabled:opacity-50 pointer-coarse:size-10 [&_svg]:size-4.5 [&_svg]:shrink-0'

// Avoid Tailwind arbitrary data-[status=a_b] variants where underscores compile to spaces.
export const sidebarStatusDotToneClass: Record<SidebarVisualStatus, string> = {
  waiting_approval: 'bg-warning motion-safe:animate-status-pulse',
  failed: 'bg-destructive-text',
  running: 'bg-primary-text motion-safe:animate-status-pulse',
  unread_done: 'bg-success',
}
