import type { ComponentProps } from 'react'
import { cn } from '@/lib'
import { fieldControlClass } from './ui-styles'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldControlClass, 'min-h-[72px] resize-y', className)}
      {...props}
    />
  )
}
