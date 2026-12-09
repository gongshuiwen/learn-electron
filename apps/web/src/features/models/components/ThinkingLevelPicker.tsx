import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Brain, Check } from 'lucide-react'
import type { ThinkingLevel } from '@/api'
import {
  ComposerTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useComposerPopoverAnchor,
} from '@/components'
import { thinkingLevelMeta } from '../thinking'

type ThinkingLevelPickerProps = {
  levels: readonly ThinkingLevel[]
  value: ThinkingLevel
  disabled: boolean
  disabledReason?: string | undefined
  placement?: 'up' | 'down'
  hideChevron?: boolean
  onChange: (level: ThinkingLevel) => void
}

export function ThinkingLevelPicker(props: ThinkingLevelPickerProps) {
  const { levels, value, disabled, disabledReason, placement = 'up', hideChevron = false } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef)

  if (levels.length <= 1) return null

  const meta = thinkingLevelMeta[value]
  const label = `思考等级：${meta.label}`
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <div className="thinking-picker">
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (disabled && next) return
          setOpen(next)
        }}
      >
        <PopoverTrigger
          render={
            <ComposerTrigger
              ref={triggerRef}
              className="thinking-trigger gap-1"
              chevronClassName="thinking-trigger-chevron"
              tone={value === 'off' ? 'muted' : 'default'}
              open={open}
              showChevron={!hideChevron}
              data-off={value === 'off' || undefined}
              aria-label="选择思考等级"
              aria-description={title}
              aria-haspopup="listbox"
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              title={title}
            />
          }
        >
          <Brain className="thinking-trigger-icon" aria-hidden="true" />
          <span className="thinking-trigger-label">{meta.shortLabel}</span>
        </PopoverTrigger>
        {open ? (
          <ThinkingLevelPopoverContent
            {...props}
            anchor={anchor}
            placement={placement}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </Popover>
    </div>
  )
}

function ThinkingLevelPopoverContent({
  levels,
  value,
  disabled,
  placement,
  anchor,
  onChange,
  onClose,
}: ThinkingLevelPickerProps & {
  placement: 'up' | 'down'
  anchor: ReturnType<typeof useComposerPopoverAnchor>
  onClose: () => void
}) {
  const [highlighted, setHighlighted] = useState<ThinkingLevel>(value)
  const listId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const lastPointer = useRef({ x: -1, y: -1 })

  const activeLevel = levels.includes(highlighted) ? highlighted : value
  const activeIndex = Math.max(0, levels.indexOf(activeLevel))

  function pick(level: ThinkingLevel) {
    if (disabled) return
    onChange(level)
    onClose()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || !levels.length) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(activeLevel)
      return
    }
    let nextIndex: number
    if (event.key === 'ArrowDown') nextIndex = (activeIndex + 1) % levels.length
    else if (event.key === 'ArrowUp') nextIndex = (activeIndex - 1 + levels.length) % levels.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = levels.length - 1
    else return

    event.preventDefault()
    const next = levels[nextIndex]
    if (next) setHighlighted(next)
  }

  return (
    <PopoverContent
      ref={panelRef}
      id={listId}
      anchor={anchor}
      side={placement === 'down' ? 'bottom' : 'top'}
      align="start"
      sideOffset={8}
      collisionPadding={8}
      initialFocus={panelRef}
      role="listbox"
      aria-label="思考等级"
      aria-activedescendant={`${listId}-${activeLevel}`}
      tabIndex={-1}
      className="thinking-picker-panel thin-scroll flex max-h-[min(280px,var(--available-height))] w-[min(204px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
      onKeyDown={onKeyDown}
    >
      <p className="thinking-picker-heading">思考等级</p>
      <div className="thinking-picker-options">
        {levels.map((level) => {
          const item = thinkingLevelMeta[level]
          const isCurrent = level === value
          const isHighlighted = level === activeLevel
          return (
            <button
              key={level}
              id={`${listId}-${level}`}
              type="button"
              role="option"
              disabled={disabled}
              aria-selected={isCurrent}
              data-current={isCurrent || undefined}
              data-highlighted={isHighlighted || undefined}
              className="thinking-picker-option"
              onMouseDown={(event) => event.preventDefault()}
              onPointerMove={(event) => {
                if (
                  event.clientX === lastPointer.current.x &&
                  event.clientY === lastPointer.current.y
                )
                  return
                lastPointer.current = { x: event.clientX, y: event.clientY }
                if (level !== highlighted) setHighlighted(level)
              }}
              onClick={() => pick(level)}
            >
              <span className="thinking-picker-name">{item.label}</span>
              <span className="thinking-picker-hint">{item.hint}</span>
              <span className="option-indicator" aria-hidden="true">
                {isCurrent ? <Check /> : null}
              </span>
            </button>
          )
        })}
      </div>
    </PopoverContent>
  )
}
