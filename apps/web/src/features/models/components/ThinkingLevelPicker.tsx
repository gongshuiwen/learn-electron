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
    <div className="shrink-0">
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
              className="gap-1 @max-[521px]/chat-primary:gap-1 @max-[521px]/chat-primary:px-[7px] @max-[521px]/chat-primary:text-xs"
              chevronClassName="@max-[521px]/chat-primary:hidden"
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
          <Brain
            className="size-4 shrink-0 text-muted-foreground group-data-[off=true]/composer-trigger:text-muted-foreground group-aria-[disabled=true]/composer-trigger:text-muted-foreground"
            aria-hidden="true"
          />
          <span>{meta.shortLabel}</span>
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
      className="thin-scroll flex max-h-[min(280px,var(--available-height))] w-[min(204px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
      onKeyDown={onKeyDown}
    >
      <p className="px-2 pt-1 pb-1.5 text-xs leading-4 font-medium text-muted-foreground">
        思考等级
      </p>
      <div className="flex flex-col gap-0.5">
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
              className="group flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 text-start text-sm leading-5 text-foreground transition-colors duration-100 data-[current=true]:bg-primary-soft enabled:data-[highlighted=true]:bg-accent enabled:data-[current=true]:data-[highlighted=true]:bg-primary-soft pointer-coarse:min-h-10"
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
              <span className="min-w-0 flex-1 truncate group-data-[current=true]:font-semibold">
                {item.label}
              </span>
              <span
                data-slot="thinking-picker-hint"
                className="shrink-0 text-xs text-muted-foreground group-data-[current=true]:text-muted-foreground"
              >
                {item.hint}
              </span>
              <span
                data-slot="option-indicator"
                className="inline-grid size-4 shrink-0 place-items-center text-primary-text [&_svg]:size-4 [&_svg]:shrink-0"
                aria-hidden="true"
              >
                {isCurrent ? <Check /> : null}
              </span>
            </button>
          )
        })}
      </div>
    </PopoverContent>
  )
}
