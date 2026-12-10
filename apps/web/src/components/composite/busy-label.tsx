import { cn } from '@/lib'

export function BusyLabel({
  busy,
  idle,
  pending,
}: {
  busy: boolean
  idle: string
  pending: string
}) {
  return (
    <span
      data-slot="busy-label"
      className="inline-grid justify-items-center"
      data-busy={busy ? 'true' : undefined}
    >
      <span aria-hidden={busy} className={cn('[grid-area:1/1]', busy && 'invisible')}>
        {idle}
      </span>
      <span aria-hidden={!busy} className={cn('[grid-area:1/1]', !busy && 'invisible')}>
        {pending}
      </span>
    </span>
  )
}
