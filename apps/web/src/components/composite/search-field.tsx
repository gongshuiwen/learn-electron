import type { ComponentProps } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../ui/input-group'

export function SearchField({
  className,
  compact = false,
  type = 'search',
  clearLabel = '清除搜索词',
  onClear,
  ...props
}: ComponentProps<'input'> & {
  compact?: boolean | undefined
  clearLabel?: string
  onClear?: (() => void) | undefined
}) {
  return (
    <InputGroup data-slot="search-field" className={cn(!compact && 'h-9', className)}>
      <InputGroupAddon align="inline-start">
        <Search aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        {...props}
        type={type}
        className={cn('h-full', onClear && '[&::-webkit-search-cancel-button]:hidden')}
      />
      {onClear ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label={clearLabel} onClick={onClear}>
            <X aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  )
}
