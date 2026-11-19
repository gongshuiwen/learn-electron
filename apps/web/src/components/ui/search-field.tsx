import type { ComponentProps } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'

export function SearchField({ className, ...props }: ComponentProps<'input'>) {
  return (
    <label className={cn('search-field', className)}>
      <Search aria-hidden="true" />
      <input {...props} type="search" />
    </label>
  )
}
