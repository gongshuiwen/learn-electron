import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Brain, ChevronDown } from 'lucide-react'
import type { ThinkingLevel } from '@/api'
import { useDismissableLayer } from '@/components'
import { thinkingLevelMeta } from '../thinking'

type ThinkingLevelPickerProps = {
  levels: readonly ThinkingLevel[]
  value: ThinkingLevel
  disabled: boolean
  disabledReason?: string | undefined
  placement?: 'up' | 'down'
  onChange: (level: ThinkingLevel) => void
}

export function ThinkingLevelPicker(props: ThinkingLevelPickerProps) {
  const { levels, value, disabled, disabledReason } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  if (levels.length <= 1) return null

  const meta = thinkingLevelMeta[value]
  const label = `思考等级：${meta.label}`
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <div className="thinking-picker">
      <button
        ref={triggerRef}
        type="button"
        className="thinking-trigger"
        data-open={open || undefined}
        data-off={value === 'off' || undefined}
        aria-label="选择思考等级"
        aria-description={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        title={title}
        onClick={() => {
          if (disabled && !open) return
          setOpen((previous) => !previous)
        }}
      >
        <Brain className="thinking-trigger-icon" aria-hidden="true" />
        <span className="thinking-trigger-label">{meta.shortLabel}</span>
        <ChevronDown className="thinking-trigger-chevron" aria-hidden="true" />
      </button>
      {open ? <ThinkingLevelMenu {...props} triggerRef={triggerRef} onClose={close} /> : null}
    </div>
  )
}

function ThinkingLevelMenu({
  levels,
  value,
  disabled,
  placement = 'up',
  triggerRef,
  onChange,
  onClose,
}: ThinkingLevelPickerProps & {
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: (restoreFocus?: boolean) => void
}) {
  const [highlighted, setHighlighted] = useState<ThinkingLevel>(value)
  const [panelStyle, setPanelStyle] = useState<CSSProperties | undefined>(undefined)
  const [resolvedPlacement, setResolvedPlacement] = useState<'up' | 'down'>(placement)
  const listId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const lastPointer = useRef({ x: -1, y: -1 })

  const activeLevel = levels.includes(highlighted) ? highlighted : value
  const activeIndex = Math.max(0, levels.indexOf(activeLevel))

  useLayoutEffect(() => {
    const updatePosition = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      const anchor = trigger.closest('.composer') ?? trigger
      const anchorRect = anchor.getBoundingClientRect()
      const triggerRect = trigger.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const width = Math.min(204, viewportWidth - 16)
      const left = Math.max(8, Math.min(triggerRect.right - width, viewportWidth - width - 8))
      const margin = 8
      const edgeGap = 10
      const spaceAbove = Math.max(0, anchorRect.top - margin - edgeGap)
      const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - margin - edgeGap)
      const openDown =
        placement === 'down'
          ? spaceBelow >= 180 || spaceBelow >= spaceAbove
          : spaceAbove < 160 && spaceBelow > spaceAbove
      const maxHeight = Math.max(120, Math.min(280, Math.floor(openDown ? spaceBelow : spaceAbove)))

      setResolvedPlacement(openDown ? 'down' : 'up')
      setPanelStyle(
        openDown
          ? { position: 'fixed', top: anchorRect.bottom + margin, left, width, maxHeight }
          : {
              position: 'fixed',
              bottom: viewportHeight - anchorRect.top + margin,
              left,
              width,
              maxHeight,
            },
      )
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    const composer = triggerRef.current?.closest('.composer')
    const observer = composer ? new ResizeObserver(updatePosition) : null
    if (composer && observer) observer.observe(composer)
    return () => {
      window.removeEventListener('resize', updatePosition)
      observer?.disconnect()
    }
  }, [placement, triggerRef])

  useLayoutEffect(() => {
    panelRef.current?.focus({ preventScroll: true })
  }, [])

  const { onBlur: onPanelBlur } = useDismissableLayer({
    open: true,
    refs: [panelRef, triggerRef],
    onDismiss: (reason) => onClose(reason === 'escape'),
  })

  function pick(level: ThinkingLevel) {
    if (disabled) return
    onChange(level)
    onClose(true)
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

  return createPortal(
    <div
      ref={panelRef}
      id={listId}
      className="details-menu-panel thinking-picker-panel"
      style={panelStyle}
      data-placement={resolvedPlacement}
      role="listbox"
      aria-label="思考等级"
      aria-activedescendant={`${listId}-${activeLevel}`}
      tabIndex={-1}
      onBlur={onPanelBlur}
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
            </button>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}
