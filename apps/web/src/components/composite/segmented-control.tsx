import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib'
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group'

export interface SegmentedControlOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode | undefined
  disabled?: boolean | undefined
  title?: string | undefined
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  compact = false,
  disabled,
  className,
  role,
  ...groupProps
}: {
  value: T
  options: readonly SegmentedControlOption<T>[]
  onChange: (next: T) => void
  compact?: boolean | undefined
  disabled?: boolean | undefined
} & Omit<ComponentProps<'div'>, 'onChange' | 'defaultValue'>) {
  return (
    <ToggleGroup
      data-slot="segmented-control"
      variant="default"
      size={compact ? 'sm' : 'default'}
      spacing={0.5}
      disabled={disabled}
      value={[value]}
      onValueChange={(next) => {
        const picked = next[0] as T | undefined
        if (picked) onChange(picked)
      }}
      className={cn(
        'max-w-full flex-wrap bg-secondary forced-colors:outline-1 forced-colors:outline-offset-[-1px] forced-colors:outline-[ButtonBorder]',
        compact ? 'rounded-md p-0.5' : 'rounded-lg p-[3px]',
        className,
      )}
      {...(role ? { role } : {})}
      {...groupProps}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          disabled={disabled || option.disabled}
          title={option.title}
          className={cn(
            'min-w-0 hover:bg-transparent aria-pressed:bg-card aria-pressed:shadow-2xs aria-pressed:inset-ring-border aria-pressed:enabled:hover:bg-card forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:shadow-none forced-colors:aria-pressed:inset-ring-0 forced-colors:aria-pressed:forced-color-adjust-none forced-colors:aria-pressed:enabled:hover:bg-[Highlight]',
            compact
              ? 'h-[22px] rounded-sm px-2 text-xs'
              : 'h-[26px] rounded-[calc(var(--radius)-3px)] px-3 text-sm',
          )}
        >
          {option.icon}
          <span>{option.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
