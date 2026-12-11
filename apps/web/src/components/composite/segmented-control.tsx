import type { ComponentProps } from 'react'
import { cn } from '@/lib'
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group'

export interface SegmentedControlOption<T extends string> {
  value: T
  label: string
  disabled?: boolean | undefined
  title?: string | undefined
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className,
  role,
  ...groupProps
}: {
  value: T
  options: readonly SegmentedControlOption<T>[]
  onChange: (next: T) => void
  disabled?: boolean | undefined
} & Omit<ComponentProps<'div'>, 'onChange' | 'defaultValue'>) {
  return (
    <ToggleGroup
      data-slot="segmented-control"
      variant="outline"
      size="sm"
      spacing={0}
      disabled={disabled}
      value={[value]}
      onValueChange={(next) => {
        const picked = next[0] as T | undefined
        if (picked) onChange(picked)
      }}
      className={cn('max-w-full flex-wrap', className)}
      {...(role ? { role } : {})}
      {...groupProps}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          disabled={disabled || option.disabled}
          title={option.title}
          className="flex-col text-muted-foreground aria-pressed:text-foreground"
        >
          {option.label}
          <span className="weight-reserve" aria-hidden="true" data-label={option.label} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
