import type { ComponentProps, ReactNode, Ref } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib'
import { searchClearButtonClass } from './ui-styles'

function Command({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="command"
      className={cn('flex min-h-0 flex-auto flex-col', className)}
      {...props}
    />
  )
}

function CommandInput({
  className,
  inputClassName,
  prefix,
  clearLabel,
  value,
  onClear,
  inputRef,
  ...props
}: Omit<ComponentProps<'input'>, 'prefix' | 'ref' | 'value'> & {
  value: string
  prefix?: ReactNode
  clearLabel?: string
  onClear?: () => void
  inputClassName?: string
  inputRef?: Ref<HTMLInputElement>
}) {
  return (
    <div
      data-slot="command-input-wrapper"
      className={cn('flex shrink-0 items-center gap-2.5 border-b border-line px-4', className)}
    >
      <Search className="size-4.5 shrink-0 text-quiet" aria-hidden="true" />
      {prefix}
      <input
        ref={inputRef}
        data-slot="command-input"
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        value={value}
        className={cn(
          'h-[54px] w-full min-w-0 bg-transparent text-base text-ink outline-none placeholder:text-quiet',
          inputClassName,
        )}
        {...props}
      />
      {value && onClear ? (
        <button
          type="button"
          className={searchClearButtonClass}
          aria-label={clearLabel ?? '清除搜索词'}
          onClick={onClear}
        >
          <X aria-hidden="true" />
        </button>
      ) : (
        <kbd
          className="shrink-0 rounded-2xs border border-line bg-soft px-1.5 py-0.5 font-mono text-xs leading-4 text-quiet"
          aria-hidden="true"
        >
          Esc
        </kbd>
      )}
    </div>
  )
}

function CommandList({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="command-list"
      role="listbox"
      className={cn(
        'thin-scroll min-h-0 flex-auto overflow-y-auto overscroll-contain p-2.5 [&>[role="group"]+[role="group"]]:mt-2.5',
        className,
      )}
      {...props}
    />
  )
}

function CommandEmpty({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="command-empty"
      className={cn(
        'flex flex-auto flex-col items-center justify-center gap-2 px-6 py-10 text-center text-sm text-muted',
        className,
      )}
      {...props}
    />
  )
}

function CommandGroup({
  heading,
  className,
  children,
  ...props
}: ComponentProps<'div'> & {
  heading?: string
}) {
  return (
    <div
      data-slot="command-group"
      role="group"
      aria-label={heading || undefined}
      className={cn(className)}
      {...props}
    >
      {heading ? (
        <div
          data-slot="command-group-heading"
          className="px-3 pt-1.5 pb-1 text-xs font-medium text-quiet"
          aria-hidden="true"
        >
          {heading}
        </div>
      ) : null}
      {children}
    </div>
  )
}

function CommandItem({
  selected,
  current,
  accent,
  icon,
  meta,
  title,
  className,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'title'> & {
  selected?: boolean
  current?: boolean | undefined
  accent?: boolean | undefined
  icon?: ReactNode
  meta?: string | undefined
  title?: string
}) {
  return (
    <button
      type="button"
      role="option"
      tabIndex={-1}
      data-slot="command-item"
      aria-selected={selected}
      data-current={current || undefined}
      data-accent={accent || undefined}
      className={cn(
        'command-palette-option flex min-h-[max(var(--row-height),42px)] w-full min-w-0 items-center gap-3 rounded-md px-3 text-start text-sm text-ink transition-colors duration-100 aria-selected:bg-soft data-[accent=true]:aria-selected:bg-action-soft',
        className,
      )}
      onMouseDown={(event) => event.preventDefault()}
      {...props}
    >
      {icon ? (
        <span
          className={cn(
            'grid size-[17px] shrink-0 place-items-center text-muted [&_svg]:size-[17px]',
            accent && 'text-action-text',
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      <span className={cn('min-w-0 flex-1 truncate', current && 'font-medium')} title={title}>
        {children ?? title}
      </span>
      {meta ? (
        <small
          className={cn(
            'max-w-[40%] shrink-0 truncate text-xs text-muted',
            accent && 'text-action-text',
          )}
          title={meta}
        >
          {meta}
        </small>
      ) : null}
    </button>
  )
}

function CommandFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="command-footer"
      className={cn(
        'flex shrink-0 items-center justify-end gap-4 border-t border-line bg-sidebar px-4 py-2.5 text-xs text-quiet max-sm:hidden [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1 [&_kbd]:rounded-2xs [&_kbd]:border [&_kbd]:border-line [&_kbd]:bg-surface [&_kbd]:px-1.5 [&_kbd]:py-px [&_kbd]:font-mono [&_kbd]:text-xs [&_kbd]:leading-4 [&_kbd]:text-muted',
        className,
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
}
