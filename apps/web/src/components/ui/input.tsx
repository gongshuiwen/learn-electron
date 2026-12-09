import type { ComponentProps } from 'react'
import { cn } from '@/lib'
import { fieldControlClass } from './ui-styles'

export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(fieldControlClass, 'h-[34px]', className)}
      {...props}
    />
  )
}
