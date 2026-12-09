import type { ComponentProps } from 'react'
import { cn } from '@/lib'

export function SwitchTrack({
  checked,
  size = 'sm',
}: {
  checked: boolean
  size?: 'default' | 'sm' | undefined
}) {
  return (
    <span
      className="ui-switch"
      data-checked={checked ? 'true' : 'false'}
      data-size={size === 'sm' ? 'sm' : undefined}
      aria-hidden="true"
    >
      <span className="ui-switch-thumb" />
    </span>
  )
}

export function Switch({
  checked,
  onCheckedChange,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'role' | 'type' | 'aria-checked' | 'onClick'> & {
  checked: boolean
  onCheckedChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={cn('ui-switch', className)}
      onClick={() => onCheckedChange(!checked)}
      {...props}
    >
      <span className="ui-switch-thumb" aria-hidden="true" />
    </button>
  )
}
