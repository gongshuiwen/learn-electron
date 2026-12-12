import { useImperativeHandle, useRef, type ComponentProps } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../ui/input-group'

export function SearchField({
  className,
  compact = false,
  type = 'search',
  clearLabel = '清除搜索词',
  onClear,
  ref,
  ...props
}: ComponentProps<'input'> & {
  compact?: boolean | undefined
  clearLabel?: string
  onClear?: (() => void) | undefined
}) {
  const input = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => input.current!)
  const canClear = onClear && props.value !== '' && !props.disabled
  return (
    <InputGroup data-slot="search-field" className={cn(!compact && 'h-9', className)}>
      <InputGroupAddon align="inline-start">
        <Search aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        {...props}
        ref={input}
        type={type}
        className={cn('h-full', onClear && '[&::-webkit-search-cancel-button]:hidden')}
      />
      <InputGroupAddon align="inline-end" className="w-7 shrink-0">
        {canClear ? (
          <InputGroupButton
            size="icon-xs"
            aria-label={clearLabel}
            onClick={() => {
              onClear()
              input.current?.focus({ preventScroll: true })
            }}
          >
            <X aria-hidden="true" />
          </InputGroupButton>
        ) : null}
      </InputGroupAddon>
    </InputGroup>
  )
}
