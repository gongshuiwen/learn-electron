import type { ComponentProps } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib'

/** 包装原生 <select> 以保留系统可访问性与表单语义，同时统一边框、聚焦环与右侧下拉箭头视觉 */
export function Select({
  className,
  size = 'default',
  children,
  ...props
}: Omit<ComponentProps<'select'>, 'size'> & { size?: 'default' | 'sm' | undefined }) {
  return (
    <span
      data-slot="select-wrap"
      className={cn('relative inline-flex w-full min-w-0 items-center', className)}
    >
      <select
        data-slot="select"
        className={cn(
          'peer w-full min-w-0 appearance-none rounded-md border border-input bg-card text-foreground transition-[border-color,box-shadow] duration-100 enabled:hover:border-field-hover-border focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-1 focus-visible:outline-transparent disabled:cursor-default disabled:opacity-60 aria-[invalid=true]:border-danger-text',
          size === 'sm'
            ? 'h-[30px] ps-2 pe-7 text-xs leading-4'
            : 'h-[34px] ps-2.5 pe-8 text-sm leading-5',
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute end-2.5 size-4 text-quiet peer-disabled:opacity-50"
        aria-hidden="true"
      />
    </span>
  )
}
