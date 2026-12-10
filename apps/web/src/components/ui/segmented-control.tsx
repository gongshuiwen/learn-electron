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
    <div
      data-slot="segmented-control"
      role={resolvedRole}
      className={cn(
        'inline-flex max-w-full flex-wrap gap-0.5 rounded-md border border-line bg-soft p-[3px]',
        className,
      )}
      {...groupProps}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled || option.disabled}
          title={option.title}
          className="inline-flex min-h-[30px] min-w-0 flex-col items-center justify-center rounded-sm border border-transparent px-2.5 py-0.5 text-sm leading-5 whitespace-nowrap text-muted transition-colors duration-100 enabled:hover:text-ink disabled:opacity-50 aria-[pressed=true]:border-line aria-[pressed=true]:bg-surface aria-[pressed=true]:font-medium aria-[pressed=true]:text-ink aria-[pressed=true]:shadow-sm"
          onClick={() => onChange(option.value)}
        >
          {option.label}
          <span className="weight-reserve" aria-hidden="true" data-label={option.label} />
        </button>
      ))}
    </div>
  )
}
