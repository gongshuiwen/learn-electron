import type { ComponentProps } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib'
import { searchClearButtonClass } from './ui-styles'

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
    <div
      data-slot="search-field"
      className={cn(
        'flex min-w-0 items-center gap-2 rounded-md border border-strong-line bg-surface px-2.5 text-sm text-muted transition-[border-color,box-shadow] duration-100 hover:border-field-hover-border focus-within:border-action-text focus-within:ring-2 focus-within:ring-focus-ring',
        className,
      )}
    >
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <Search className="size-4 shrink-0 text-quiet" aria-hidden="true" />
        <input
          {...props}
          type={type}
          className={cn(
            'w-full min-w-0 bg-transparent text-ink outline-none placeholder:text-quiet',
            compact ? 'h-[34px] text-sm' : 'h-9',
            onClear && '[&::-webkit-search-cancel-button]:hidden',
          )}
        />
      </label>
      {onClear ? (
        <button
          type="button"
          className={searchClearButtonClass}
          aria-label={clearLabel}
          onClick={onClear}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
