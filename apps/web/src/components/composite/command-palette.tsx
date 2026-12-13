import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { Kbd, KbdGroup } from '../ui/kbd'
import {
  Command,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './command'

export type CommandPaletteItem = {
  id: string
  title: string
  group?: string | undefined
  meta?: string | undefined
  icon?: ReactNode
  trailing?: ReactNode
  current?: boolean | undefined
  accent?: boolean | undefined
  keepOpen?: boolean | undefined
  onSelect: () => void
}

type ItemGroup = {
  label: string
  items: { item: CommandPaletteItem; index: number }[]
}

function groupItems(items: readonly CommandPaletteItem[]): ItemGroup[] {
  const groups: ItemGroup[] = []
  const byLabel = new Map<string, ItemGroup>()
  items.forEach((item, index) => {
    const label = item.group ?? ''
    let bucket = byLabel.get(label)
    if (!bucket) {
      bucket = { label, items: [] }
      byLabel.set(label, bucket)
      groups.push(bucket)
    }
    bucket.items.push({ item, index })
  })
  return groups
}

/** 居中命令面板：基于 shadcn Dialog + Command 复合原语，统一会话搜索与设置搜索交互，保留中文 IME 保护 */
export function CommandPalette({
  label,
  inputLabel,
  placeholder,
  clearLabel,
  listLabel,
  emptyMessage,
  query,
  onQueryChange,
  items,
  headerPrefix,
  noMatchNotice,
  onClose,
}: {
  label: string
  inputLabel: string
  placeholder: string
  clearLabel: string
  listLabel: string
  emptyMessage: string
  query: string
  onQueryChange: (value: string) => void
  items: readonly CommandPaletteItem[]
  headerPrefix?: ReactNode
  noMatchNotice?: string | undefined
  onClose: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const restoreFocusOnUnmount = useRef(true)
  const listId = useId()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const activeIndex = items.length ? Math.min(selectedIndex, items.length - 1) : -1
  const activeItem = activeIndex >= 0 ? items[activeIndex] : undefined
  const activeId = activeItem ? `${listId}-${activeItem.id}` : undefined
  const groups = useMemo(() => groupItems(items), [items])

  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const dismiss = useCallback(
    (restoreFocus: boolean) => {
      restoreFocusOnUnmount.current = restoreFocus
      onClose()
    },
    [onClose],
  )

  function updateQuery(next: string) {
    onQueryChange(next)
    setSelectedIndex(0)
  }

  function activate(item: CommandPaletteItem) {
    if (item.keepOpen) {
      item.onSelect()
      setSelectedIndex(0)
      inputRef.current?.focus({ preventScroll: true })
      return
    }
    dismiss(false)
    item.onSelect()
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      if (event.key === 'Escape') event.stopPropagation()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismiss(true)
      return
    }
    if (!items.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setSelectedIndex((current) => {
        const base = Math.min(current, items.length - 1)
        return (base + delta + items.length) % items.length
      })
    } else if (event.key === 'Enter' && activeItem) {
      event.preventDefault()
      activate(activeItem)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(nextOpen, details) => {
        if (nextOpen) return
        if (
          details.reason === 'escape-key' &&
          details.event instanceof KeyboardEvent &&
          details.event.isComposing
        ) {
          details.cancel()
          return
        }
        dismiss(true)
      }}
    >
      <DialogContent
        aria-label={label}
        initialFocus={inputRef}
        finalFocus={() => restoreFocusOnUnmount.current}
        className="command-palette mt-[min(10vh,80px)] flex max-h-[min(560px,calc(100dvh-var(--chrome-top,0px)-128px))] min-h-[min(360px,calc(100dvh-var(--chrome-top,0px)-128px))] w-[min(640px,calc(100vw-32px))] flex-col self-start overflow-hidden p-0 max-[680px]:mt-2 max-[680px]:max-h-[calc(100dvh-var(--chrome-top,0px)-32px)] max-[680px]:min-h-[min(280px,calc(100dvh-var(--chrome-top,0px)-32px))] max-[680px]:w-[calc(100vw-24px)]"
      >
        <Command>
          <CommandInput
            inputRef={inputRef}
            prefix={headerPrefix}
            aria-label={inputLabel}
            placeholder={placeholder}
            clearLabel={clearLabel}
            aria-expanded={items.length > 0}
            aria-controls={items.length > 0 ? listId : undefined}
            aria-activedescendant={activeId}
            value={query}
            onChange={(event) => updateQuery(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
            onClear={() => {
              updateQuery('')
              inputRef.current?.focus({ preventScroll: true })
            }}
          />

          {noMatchNotice && items.length > 0 ? (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-4 py-1.5 text-xs text-muted-foreground">
              <span role="status">{noMatchNotice}</span>
              <Button
                variant="ghost"
                size="xs"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => {
                  updateQuery('')
                  inputRef.current?.focus({ preventScroll: true })
                }}
              >
                清除搜索
              </Button>
            </div>
          ) : null}

          {items.length > 0 ? (
            <CommandList id={listId} aria-label={listLabel}>
              {groups.map(({ label: groupLabel, items: groupEntries }) => {
                const rows = groupEntries.map(({ item, index }) => (
                  <CommandItem
                    key={item.id}
                    id={`${listId}-${item.id}`}
                    selected={index === activeIndex}
                    current={item.current}
                    accent={item.accent}
                    icon={item.icon}
                    trailing={item.trailing}
                    title={item.title}
                    meta={item.meta}
                    onPointerMove={() => {
                      if (index !== activeIndex) setSelectedIndex(index)
                    }}
                    onClick={() => activate(item)}
                  />
                ))
                if (!groupLabel) return rows
                return (
                  <CommandGroup key={groupLabel} heading={groupLabel}>
                    {rows}
                  </CommandGroup>
                )
              })}
            </CommandList>
          ) : (
            <CommandEmpty>
              <p role="status">{emptyMessage}</p>
              {query.trim() ? (
                <Button
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    updateQuery('')
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  清除搜索
                </Button>
              ) : null}
            </CommandEmpty>
          )}

          <CommandFooter aria-hidden="true">
            <span>
              <KbdGroup>
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
              </KbdGroup>{' '}
              选择
            </span>
            <span>
              <Kbd>Enter</Kbd> 打开
            </span>
            <span>
              <Kbd>Esc</Kbd> 关闭
            </span>
          </CommandFooter>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
