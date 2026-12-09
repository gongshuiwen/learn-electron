import type { ComponentProps } from 'react'
import type { VariantProps } from 'class-variance-authority'
import { cn } from '@/lib'
import { buttonVariants } from './ui-styles'

function Button({
  className,
  variant,
  size,
  type = 'button',
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return (
    <button
      data-slot="button"
      data-variant={variant ?? 'default'}
      data-size={size ?? 'default'}
      type={type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

function BusyLabel({ busy, idle, pending }: { busy: boolean; idle: string; pending: string }) {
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

export { BusyLabel, Button }
