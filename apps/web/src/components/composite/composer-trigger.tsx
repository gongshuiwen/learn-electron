import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib'

const composerTriggerVariants = cva(
  'group/composer-trigger inline-flex h-[var(--composer-control-size,28px)] max-w-full min-w-0 items-center gap-1.5 rounded-full border border-transparent px-2 py-0 text-sm leading-5 whitespace-nowrap transition-colors duration-100 pointer-coarse:min-h-10 aria-[disabled=true]:cursor-default aria-[disabled=true]:hover:bg-transparent',
  {
    variants: {
      tone: {
        default:
          'bg-transparent text-foreground [&:not([aria-disabled=true])]:hover:bg-accent [&:not([aria-disabled=true])][data-open=true]:bg-accent [&:not([aria-disabled=true])][data-popup-open]:bg-accent aria-[disabled=true]:text-muted-foreground',
        muted:
          'bg-transparent text-muted-foreground [&:not([aria-disabled=true])]:hover:bg-accent [&:not([aria-disabled=true])]:hover:text-foreground [&:not([aria-disabled=true])][data-open=true]:bg-accent [&:not([aria-disabled=true])][data-open=true]:text-foreground [&:not([aria-disabled=true])][data-popup-open]:bg-accent [&:not([aria-disabled=true])][data-popup-open]:text-foreground aria-[disabled=true]:text-muted-foreground',
        outlined:
          'border-border bg-transparent text-foreground [&:not([aria-disabled=true])]:hover:bg-accent [&:not([aria-disabled=true])][data-open=true]:bg-accent [&:not([aria-disabled=true])][data-popup-open]:bg-accent aria-[disabled=true]:opacity-60',
        warning:
          'border-warning-border bg-warning-soft text-warning-text [&:not([aria-disabled=true])]:hover:bg-warning/20 [&:not([aria-disabled=true])][data-open=true]:bg-warning/20 [&:not([aria-disabled=true])][data-popup-open]:bg-warning/20 aria-[disabled=true]:opacity-60',
      },
      weight: {
        normal: 'font-normal',
        medium: 'font-medium',
      },
    },
    defaultVariants: {
      tone: 'default',
      weight: 'normal',
    },
  },
)

export function ComposerTrigger({
  className,
  chevronClassName,
  tone,
  weight,
  open = false,
  showChevron = true,
  type = 'button',
  children,
  ...props
}: ComponentProps<'button'> &
  VariantProps<typeof composerTriggerVariants> & {
    open?: boolean
    showChevron?: boolean
    chevronClassName?: string
  }) {
  return (
    <button
      data-slot="composer-trigger"
      data-open={open || undefined}
      type={type}
      className={cn(composerTriggerVariants({ tone, weight }), className)}
      {...props}
    >
      {children}
      {showChevron ? (
        <ChevronDown
          data-slot="composer-trigger-chevron"
          className={cn(
            'size-3.5 shrink-0 transition-transform duration-100 group-data-[open=true]/composer-trigger:rotate-180 group-data-[popup-open]/composer-trigger:rotate-180',
            tone === 'warning' ? 'text-warning-text' : 'text-muted-foreground',
            chevronClassName,
          )}
          aria-hidden="true"
        />
      ) : null}
    </button>
  )
}
