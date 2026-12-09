import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib'

const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1 rounded-2xs border border-transparent px-1.5 py-0 text-xs leading-[18px] font-medium whitespace-nowrap tabular-nums',
  {
    variants: {
      variant: {
        secondary: 'bg-secondary text-muted-foreground',
        muted: 'bg-secondary text-quiet',
        action: 'bg-action-soft text-action-text',
        warning: 'bg-warning-soft text-warning-text',
        danger: 'bg-danger-soft text-danger-text',
        outline: 'border-border bg-card text-foreground',
      },
    },
    defaultVariants: { variant: 'secondary' },
  },
)

export function Badge({
  className,
  variant,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant ?? 'secondary'}
      className={cn(badgeVariants({ variant, className }))}
      {...props}
    />
  )
}
