import type { ReactNode } from 'react'
import { cn } from '@/lib'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'

function RadioCardGroup({ className, ...props }: Parameters<typeof RadioGroup>[0]) {
  return (
    <RadioGroup data-slot="radio-card-group" className={cn('grid gap-1.5', className)} {...props} />
  )
}

function RadioCardItem({
  value,
  title,
  description,
  icon,
  badges,
  checked = false,
  disabled = false,
  tone = 'default',
  className,
}: {
  value: string
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  badges?: ReactNode
  checked?: boolean
  disabled?: boolean
  tone?: 'default' | 'warning'
  className?: string
}) {
  return (
    <label
      data-slot="radio-card-item"
      data-checked={checked || undefined}
      data-disabled={disabled || undefined}
      data-tone={tone}
      className={cn(
        'flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 text-start transition-colors duration-100 hover:bg-accent',
        checked && tone === 'default' && 'border-input bg-selected hover:bg-selected',
        checked && tone === 'warning' && 'border-warning-border bg-warning-soft',
        'has-[[data-slot=radio-group-item][data-disabled]]:cursor-default has-[[data-slot=radio-group-item][data-disabled]]:opacity-50 has-[[data-slot=radio-group-item][data-disabled]]:hover:bg-card',
        className,
      )}
    >
      <RadioGroupItem
        value={value}
        disabled={disabled}
        className={cn(
          'mt-0.5 data-disabled:opacity-100',
          tone === 'warning' &&
            'data-checked:border-warning-text data-checked:bg-warning-text data-checked:text-warning-foreground dark:data-checked:bg-warning-text',
        )}
      />
      {icon ? (
        <span
          className={cn(
            'mt-0.5 inline-flex shrink-0 text-muted-foreground [&_svg]:size-4',
            checked && tone === 'default' && 'text-primary-text',
            tone === 'warning' && 'text-warning-text',
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-sm leading-5 font-medium text-foreground">{title}</span>
          {badges}
        </span>
        {description ? (
          <span className="text-xs leading-[1.45] text-muted-foreground">{description}</span>
        ) : null}
      </span>
    </label>
  )
}

export { RadioCardGroup, RadioCardItem }
