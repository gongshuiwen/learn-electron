import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Eye, FilePenLine, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import { Button, useComposerPopover, useDismissableLayer } from '@/components'
import { executionModeMeta } from '../state/execution-mode'

type PermissionPickerProps = {
  value: ExecutionMode
  projectDefaultMode?: ExecutionMode | undefined
  supportedModes: readonly ExecutionMode[]
  disabled: boolean
  disabledReason?: string | undefined
  placement?: 'up' | 'down'
  onChange: (mode: ExecutionMode) => void | Promise<unknown>
}

export function ExecutionModeIcon({
  mode,
  className,
}: {
  mode: ExecutionMode
  className?: string
}) {
  if (mode === 'read_only') return <Eye className={className} aria-hidden="true" />
  if (mode === 'auto_edit') return <FilePenLine className={className} aria-hidden="true" />
  if (mode === 'full_auto') return <ShieldAlert className={className} aria-hidden="true" />
  return <ShieldCheck className={className} aria-hidden="true" />
}

export function PermissionPicker(props: PermissionPickerProps) {
  const { value, disabled, disabledReason } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const meta = executionModeMeta[value]
  const label = `执行权限：${meta.label}`
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <div className="permission-picker">
      <button
        ref={triggerRef}
        type="button"
        className="permission-trigger"
        data-open={open || undefined}
        data-mode={value}
        data-tone={meta.tone}
        aria-label="选择会话执行权限"
        aria-description={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        title={title}
        onClick={() => {
          if (disabled && !open) return
          setOpen((previous) => !previous)
        }}
      >
        <ExecutionModeIcon mode={value} className="permission-trigger-icon" />
        <span className="permission-trigger-label">{meta.label}</span>
        <ChevronDown className="permission-trigger-chevron" aria-hidden="true" />
      </button>
      {open ? <PermissionMenu {...props} triggerRef={triggerRef} onClose={close} /> : null}
    </div>
  )
}

function PermissionMenu({
  value,
  projectDefaultMode,
  supportedModes,
  disabled,
  placement = 'up',
  triggerRef,
  onChange,
  onClose,
}: PermissionPickerProps & {
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: (restoreFocus?: boolean) => void
}) {
  const [highlighted, setHighlighted] = useState<ExecutionMode>(value)
  const [confirmingFullAuto, setConfirmingFullAuto] = useState(false)
  const listId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const confirmButtonRef = useRef<HTMLButtonElement>(null)
  const lastPointer = useRef({ x: -1, y: -1 })

  const activeMode = supportedModes.includes(highlighted)
    ? highlighted
    : (supportedModes[0] ?? value)
  const activeIndex = Math.max(0, supportedModes.indexOf(activeMode))
  const readOnlyPlatform = supportedModes.length === 1 && supportedModes[0] === 'read_only'
  const { style: panelStyle, placement: resolvedPlacement } = useComposerPopover({
    triggerRef,
    placement,
    align: 'start',
    width: 312,
    minSpaceDown: 260,
    minSpaceUp: 240,
    minHeight: 180,
    maxHeight: 420,
  })

  useLayoutEffect(() => {
    if (confirmingFullAuto) confirmButtonRef.current?.focus({ preventScroll: true })
    else listboxRef.current?.focus({ preventScroll: true })
  }, [confirmingFullAuto])

  const { onBlur: onPanelBlur } = useDismissableLayer({
    open: true,
    refs: [panelRef, triggerRef],
    onDismiss: (reason) => onClose(reason === 'escape'),
  })

  function selectMode(mode: ExecutionMode) {
    if (disabled) return
    if (mode === value) {
      onClose(true)
      return
    }
    if (executionModeMeta[mode].requiresConfirmation) {
      setConfirmingFullAuto(true)
      return
    }
    void onChange(mode)
    onClose(true)
  }

  function confirmFullAuto() {
    if (disabled) return
    void onChange('full_auto')
    onClose(true)
  }

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || !supportedModes.length) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      selectMode(activeMode)
      return
    }
    let nextIndex: number
    if (event.key === 'ArrowDown') nextIndex = (activeIndex + 1) % supportedModes.length
    else if (event.key === 'ArrowUp')
      nextIndex = (activeIndex - 1 + supportedModes.length) % supportedModes.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = supportedModes.length - 1
    else return

    event.preventDefault()
    const next = supportedModes[nextIndex]
    if (next) setHighlighted(next)
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="会话执行权限"
      className="details-menu-panel permission-picker-panel"
      style={panelStyle}
      data-placement={resolvedPlacement}
      onBlur={onPanelBlur}
    >
      {confirmingFullAuto ? (
        <div
          className="permission-confirm"
          role="alertdialog"
          aria-labelledby={`${listId}-confirm`}
        >
          <div className="permission-confirm-heading">
            <ShieldAlert className="permission-confirm-icon" aria-hidden="true" />
            <p id={`${listId}-confirm`}>确认开启「完全自动」？</p>
          </div>
          <p className="permission-confirm-body">
            本会话的文件修改、删除和本机命令将自动执行，不再逐次确认。本机命令以当前用户权限运行，无系统沙箱隔离，可访问项目目录之外的文件与网络。
          </p>
          <div className="permission-confirm-actions">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setConfirmingFullAuto(false)
              }}
            >
              返回
            </Button>
            <button
              ref={confirmButtonRef}
              type="button"
              className="permission-confirm-submit"
              onClick={confirmFullAuto}
            >
              确认开启
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="permission-picker-heading">会话执行权限</p>
          <div
            ref={listboxRef}
            id={listId}
            className="permission-picker-options"
            role="listbox"
            aria-label="执行权限选项"
            aria-activedescendant={`${listId}-${activeMode}`}
            tabIndex={0}
            onKeyDown={onListKeyDown}
          >
            {supportedModes.map((mode) => {
              const item = executionModeMeta[mode]
              const isCurrent = mode === value
              const isHighlighted = mode === activeMode
              const isProjectDefault = projectDefaultMode === mode
              const showItemBadge =
                item.badge && !(projectDefaultMode && item.badge === '默认' && !isProjectDefault)
              return (
                <button
                  key={mode}
                  id={`${listId}-${mode}`}
                  type="button"
                  role="option"
                  disabled={disabled}
                  aria-selected={isCurrent}
                  data-current={isCurrent || undefined}
                  data-highlighted={isHighlighted || undefined}
                  data-tone={item.tone}
                  className="permission-picker-option"
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerMove={(event) => {
                    if (
                      event.clientX === lastPointer.current.x &&
                      event.clientY === lastPointer.current.y
                    )
                      return
                    lastPointer.current = { x: event.clientX, y: event.clientY }
                    if (mode !== highlighted) setHighlighted(mode)
                  }}
                  onClick={() => selectMode(mode)}
                >
                  <ExecutionModeIcon mode={mode} className="permission-option-icon" />
                  <span className="permission-option-copy">
                    <span className="permission-option-title">
                      <span className="permission-option-name">{item.label}</span>
                      {isProjectDefault ? (
                        <span className="permission-option-badge" data-tone="action">
                          项目默认
                        </span>
                      ) : null}
                      {showItemBadge && !(isProjectDefault && item.badge === '默认') ? (
                        <span className="permission-option-badge" data-tone={item.tone}>
                          {item.badge}
                        </span>
                      ) : null}
                      <span
                        className="option-indicator permission-option-indicator"
                        aria-hidden="true"
                      >
                        {isCurrent ? <Check /> : null}
                      </span>
                    </span>
                    <span className="permission-option-desc">{item.description}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="permission-picker-footnote">
            {readOnlyPlatform ? (
              <p>当前平台仅支持只读工作区，无法修改文件或执行本机命令。</p>
            ) : (
              <>
                <p>文件操作仅限项目目录内，始终拦截 .git、.env 等敏感文件。</p>
                <p>本机命令使用当前用户权限，无系统沙箱，可访问项目外与网络。</p>
              </>
            )}
          </div>
        </>
      )}
    </div>,
    document.body,
  )
}
