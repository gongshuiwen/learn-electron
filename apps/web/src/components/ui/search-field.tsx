import type { ComponentProps } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export function SearchField({
  className,
  type = 'search',
  clearLabel = '清除搜索词',
  onClear,
  ...props
}: ComponentProps<'input'> & { clearLabel?: string; onClear?: (() => void) | undefined }) {
  return (
    <div className={cn('search-field', className)}>
      <label>
        <Search aria-hidden="true" />
        <input {...props} type={type} />
      </label>
      {onClear ? (
        <button type="button" className="search-clear" aria-label={clearLabel} onClick={onClear}>
          <X aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
