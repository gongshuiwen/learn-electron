import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'

export type CommandPaletteItem = {
  id: string
  title: string
  group?: string | undefined
  meta?: string | undefined
  icon?: ReactNode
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

/** 居中命令面板：以原生 top-layer <dialog> 承载，统一会话搜索与设置搜索交互 */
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
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const restoreFocusOnUnmount = useRef(true)
  const listId = useId()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const activeIndex = items.length ? Math.min(selectedIndex, items.length - 1) : -1
  const activeItem = activeIndex >= 0 ? items[activeIndex] : undefined
  const activeId = activeItem ? `${listId}-${activeItem.id}` : undefined
  const groups = useMemo(() => groupItems(items), [items])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog.open) dialog.showModal()
    inputRef.current?.focus({ preventScroll: true })
    return () => {
      if (dialog.open) dialog.close()
      if (restoreFocusOnUnmount.current) {
        const target = previousFocus.current
        if (target?.isConnected && target.getClientRects().length) {
          target.focus({ preventScroll: true })
        }
      }
    }
  }, [])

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

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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

  return createPortal(
    <dialog
      ref={dialogRef}
      className="command-palette"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        dismiss(true)
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss(true)
      }}
    >
      <div className="command-palette-surface">
        <div className="command-palette-header">
          <Search className="command-palette-icon" aria-hidden="true" />
          {headerPrefix}
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            aria-label={inputLabel}
            placeholder={placeholder}
            aria-autocomplete="list"
            aria-expanded={items.length > 0}
            aria-controls={items.length > 0 ? listId : undefined}
            aria-activedescendant={activeId}
            value={query}
            onChange={(event) => updateQuery(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
          />
          {query ? (
            <button
              type="button"
              className="search-clear"
              aria-label={clearLabel}
              onClick={() => {
                updateQuery('')
                inputRef.current?.focus({ preventScroll: true })
              }}
            >
              <X aria-hidden="true" />
            </button>
          ) : (
            <kbd className="command-palette-kbd" aria-hidden="true">
              Esc
            </kbd>
          )}
        </div>

        {noMatchNotice && items.length > 0 ? (
          <div className="command-palette-notice">
            <span role="status">{noMatchNotice}</span>
            <button
              type="button"
              className="text-button command-palette-notice-clear"
              onClick={() => {
                updateQuery('')
                inputRef.current?.focus({ preventScroll: true })
              }}
            >
              清除搜索
            </button>
          </div>
        ) : null}

        {items.length > 0 ? (
          <div
            id={listId}
            className="command-palette-results"
            role="listbox"
            aria-label={listLabel}
          >
            {groups.map(({ label: groupLabel, items: groupEntries }) => {
              const rows = groupEntries.map(({ item, index }) => (
                <button
                  key={item.id}
                  id={`${listId}-${item.id}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  className="command-palette-option"
                  aria-selected={index === activeIndex}
                  data-current={item.current || undefined}
                  data-accent={item.accent || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={() => {
                    if (index !== activeIndex) setSelectedIndex(index)
                  }}
                  onClick={() => activate(item)}
                >
                  {item.icon ? (
                    <span className="command-palette-option-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                  ) : null}
                  <span className="command-palette-option-title" title={item.title}>
                    {item.title}
                  </span>
                  {item.meta ? (
                    <small className="command-palette-option-meta" title={item.meta}>
                      {item.meta}
                    </small>
                  ) : null}
                </button>
              ))
              if (!groupLabel) return rows
              return (
                <div key={groupLabel} role="group" aria-label={groupLabel}>
                  <div className="command-palette-group-label" aria-hidden="true">
                    {groupLabel}
                  </div>
                  {rows}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="command-palette-empty">
            <p role="status">{emptyMessage}</p>
            {query.trim() ? (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  updateQuery('')
                  inputRef.current?.focus({ preventScroll: true })
                }}
              >
                清除搜索
              </button>
            ) : null}
          </div>
        )}

        <div className="command-palette-footer" aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> 选择
          </span>
          <span>
            <kbd>Enter</kbd> 打开
          </span>
          <span>
            <kbd>Esc</kbd> 关闭
          </span>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
