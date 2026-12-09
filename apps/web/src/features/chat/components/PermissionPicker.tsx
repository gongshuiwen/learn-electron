import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Check, Eye, FilePenLine, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Badge,
  Button,
  ComposerTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useComposerPopoverAnchor,
} from '@/components'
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
  const { value, disabled, disabledReason, placement = 'up', onChange } = props
  const [open, setOpen] = useState(false)
  const [confirmingFullAuto, setConfirmingFullAuto] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const cancelConfirmRef = useRef<HTMLButtonElement>(null)
  const confirmedFullAutoRef = useRef(false)
  const anchor = useComposerPopoverAnchor(triggerRef)

  const meta = executionModeMeta[value]
  const label = `执行权限：${meta.label}`
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label
  const triggerTone =
    meta.tone === 'warning'
      ? 'warning'
      : meta.tone === 'action'
        ? 'outlined'
        : meta.tone === 'muted'
          ? 'muted'
          : 'default'

  function confirmFullAuto() {
    if (disabled) return
    confirmedFullAutoRef.current = true
    setConfirmingFullAuto(false)
    setOpen(false)
    void onChange('full_auto')
  }

  return (
    <div className="permission-picker">
      <Popover
        open={open}
        onOpenChange={(next, details) => {
          if (disabled && next) return
          if (!next && confirmingFullAuto) {
            details.cancel()
            return
          }
          setOpen(next)
        }}
      >
        <PopoverTrigger
          render={
            <ComposerTrigger
              ref={triggerRef}
              className="permission-trigger px-[9px]"
              tone={triggerTone}
              weight="medium"
              open={open}
              data-mode={value}
              data-tone={meta.tone}
              aria-label="选择会话执行权限"
              aria-description={title}
              aria-haspopup="dialog"
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              title={title}
            />
          }
        >
          <ExecutionModeIcon mode={value} className="permission-trigger-icon" />
          <span className="permission-trigger-label">{meta.label}</span>
        </PopoverTrigger>
        {open ? (
          <PermissionPopoverContent
            {...props}
            anchor={anchor}
            placement={placement}
            listboxRef={listboxRef}
            onRequestFullAutoConfirm={() => {
              confirmedFullAutoRef.current = false
              setConfirmingFullAuto(true)
            }}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </Popover>

      {confirmingFullAuto ? (
        <AlertDialog
          open
          onOpenChange={(next) => {
            if (!next) setConfirmingFullAuto(false)
          }}
        >
          <AlertDialogContent
            initialFocus={cancelConfirmRef}
            finalFocus={() =>
              confirmedFullAutoRef.current ? triggerRef.current : listboxRef.current
            }
          >
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldAlert className="size-4 shrink-0 text-warning-text" aria-hidden="true" />
              <span>确认开启「完全自动」？</span>
            </AlertDialogTitle>
            <AlertDialogDescription>
              本会话的文件修改、删除和本机命令将自动执行，不再逐次确认。本机命令以当前用户权限运行，无系统沙箱隔离，可访问项目目录之外的文件与网络。
            </AlertDialogDescription>
            <AlertDialogFooter>
              <Button
                ref={cancelConfirmRef}
                variant="outline"
                size="sm"
                onClick={() => setConfirmingFullAuto(false)}
              >
                返回
              </Button>
              <Button variant="warning" size="sm" onClick={confirmFullAuto}>
                确认开启
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  )
}

function PermissionPopoverContent({
  value,
  projectDefaultMode,
  supportedModes,
  disabled,
  placement,
  anchor,
  listboxRef,
  onChange,
  onRequestFullAutoConfirm,
  onClose,
}: PermissionPickerProps & {
  placement: 'up' | 'down'
  anchor: ReturnType<typeof useComposerPopoverAnchor>
  listboxRef: RefObject<HTMLDivElement | null>
  onRequestFullAutoConfirm: () => void
  onClose: () => void
}) {
  const [highlighted, setHighlighted] = useState<ExecutionMode>(value)
  const listId = useId()
  const lastPointer = useRef({ x: -1, y: -1 })

  const activeMode = supportedModes.includes(highlighted)
    ? highlighted
    : (supportedModes[0] ?? value)
  const activeIndex = Math.max(0, supportedModes.indexOf(activeMode))
  const readOnlyPlatform = supportedModes.length === 1 && supportedModes[0] === 'read_only'

  useLayoutEffect(() => {
    listboxRef.current?.focus({ preventScroll: true })
  }, [listboxRef])

  function selectMode(mode: ExecutionMode) {
    if (disabled) return
    if (mode === value) {
      onClose()
      return
    }
    if (executionModeMeta[mode].requiresConfirmation) {
      onRequestFullAutoConfirm()
      return
    }
    void onChange(mode)
    onClose()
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

  return (
    <PopoverContent
      anchor={anchor}
      side={placement === 'down' ? 'bottom' : 'top'}
      align="start"
      sideOffset={8}
      collisionPadding={8}
      initialFocus={listboxRef}
      role="dialog"
      aria-label="会话执行权限"
      className="permission-picker-panel thin-scroll flex max-h-[min(420px,var(--available-height))] w-[min(312px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
    >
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
                  {isProjectDefault ? <Badge variant="action">项目默认</Badge> : null}
                  {showItemBadge && !(isProjectDefault && item.badge === '默认') ? (
                    <Badge
                      variant={
                        item.tone === 'warning'
                          ? 'warning'
                          : item.tone === 'action'
                            ? 'action'
                            : 'secondary'
                      }
                    >
                      {item.badge}
                    </Badge>
                  ) : null}
                  <span className="option-indicator permission-option-indicator" aria-hidden="true">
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
    </PopoverContent>
  )
}
