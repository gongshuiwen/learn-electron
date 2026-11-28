import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib'

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[7px] border border-transparent px-3 text-sm leading-5 font-medium whitespace-nowrap select-none disabled:cursor-default disabled:text-quiet disabled:opacity-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-action text-action-ink enabled:hover:bg-[color-mix(in_srgb,var(--action)_88%,var(--ink))] disabled:border-border disabled:bg-soft',
        outline:
          'border-[var(--strong-line)] bg-surface text-ink enabled:hover:bg-soft disabled:border-border disabled:bg-soft',
        secondary:
          'bg-soft text-ink enabled:hover:bg-[color-mix(in_srgb,var(--ink)_7%,var(--soft))]',
        ghost: 'bg-transparent text-ink enabled:hover:bg-soft',
        destructive:
          'bg-danger text-surface enabled:hover:bg-[color-mix(in_srgb,var(--danger-text)_88%,var(--ink))] disabled:border-border disabled:bg-soft',
      },
      size: {
        default: 'h-9',
        sm: 'h-[30px] px-2.5',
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

export { Button }
