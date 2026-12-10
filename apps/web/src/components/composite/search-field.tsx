import type { ComponentProps } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib'
import { searchClearButtonClass } from './icon-button-styles'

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
        'flex min-w-0 items-center gap-2 rounded-lg border border-input bg-transparent px-2.5 text-sm text-muted-foreground transition-colors outline-none focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30',
        className,
      )}
    >
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          {...props}
          type={type}
          className={cn(
            'w-full min-w-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground',
            compact ? 'h-8 text-sm' : 'h-9',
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
