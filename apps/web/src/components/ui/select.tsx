import type { ComponentProps } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib'

/** 包装原生 <select> 以保留系统可访问性与表单语义，同时统一右侧下拉箭头视觉 */
export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <span className={cn('ui-select-wrap', className)}>
      <select {...props}>{children}</select>
      <ChevronDown className="ui-select-chevron" aria-hidden="true" />
    </span>
  )
}
