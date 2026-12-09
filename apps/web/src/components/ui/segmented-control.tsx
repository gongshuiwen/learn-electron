import type { ComponentProps } from 'react'
import { cn } from '@/lib'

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
} & Omit<ComponentProps<'div'>, 'onChange'>) {
  const resolvedRole =
    role ?? (groupProps['aria-label'] || groupProps['aria-labelledby'] ? 'group' : undefined)
  return (
    <div role={resolvedRole} className={cn('ui-segmented-control', className)} {...groupProps}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled || option.disabled}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          <span className="weight-reserve" aria-hidden="true" data-label={option.label} />
        </button>
      ))}
    </div>
  )
}
