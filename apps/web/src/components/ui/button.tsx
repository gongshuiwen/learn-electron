import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib'

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 leading-5 font-medium whitespace-nowrap select-none transition-[background-color,border-color,color,transform] duration-100 enabled:active:scale-[0.985] disabled:cursor-default disabled:text-quiet disabled:opacity-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-action text-action-ink enabled:hover:bg-action-hover enabled:active:bg-action-active disabled:border-line disabled:bg-soft',
        outline:
          'border-strong-line bg-surface text-ink enabled:hover:bg-soft enabled:active:bg-active-surface disabled:border-line disabled:bg-soft',
        secondary: 'bg-soft text-ink enabled:hover:bg-hover-soft enabled:active:bg-active-soft',
        ghost: 'bg-transparent text-ink enabled:hover:bg-soft enabled:active:bg-active-surface',
        destructive:
          'bg-danger text-danger-ink enabled:hover:bg-danger-hover enabled:active:bg-danger-active disabled:border-line disabled:bg-soft',
        destructiveOutline:
          'border-danger-border bg-surface text-danger-text enabled:hover:bg-danger-soft enabled:active:bg-danger-soft-active disabled:border-line disabled:bg-soft',
      },
      size: {
        default: 'min-h-9 py-1.5 text-sm [&_svg:not([class*="size-"])]:size-[17px]',
        sm: 'min-h-8 px-2.5 py-1 text-sm',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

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
    <span className="ui-busy-label" data-busy={busy ? 'true' : undefined}>
      <span aria-hidden={busy}>{idle}</span>
      <span aria-hidden={!busy}>{pending}</span>
    </span>
  )
}

export { BusyLabel, Button }
