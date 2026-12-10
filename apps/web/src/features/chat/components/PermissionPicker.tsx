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
    <div className="min-w-0 shrink-0">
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
              className="px-[9px] @max-[521px]/chat-primary:gap-1 @max-[521px]/chat-primary:px-[7px] @max-[521px]/chat-primary:text-xs"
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
          <ExecutionModeIcon
            mode={value}
            className="size-4 shrink-0 text-muted-foreground group-data-[tone=action]/composer-trigger:text-primary-text group-data-[tone=muted]/composer-trigger:text-muted-foreground group-data-[tone=warning]/composer-trigger:text-warning-text"
          />
          <span>{meta.label}</span>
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
              <Button
                size="sm"
                className="bg-warning text-warning-foreground hover:bg-warning/90"
                onClick={confirmFullAuto}
              >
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
      className="thin-scroll flex max-h-[min(420px,var(--available-height))] w-[min(312px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
    >
      <p className="px-2 pt-1 pb-1.5 text-xs leading-4 font-medium text-muted-foreground">
        会话执行权限
      </p>
      <div
        ref={listboxRef}
        id={listId}
        className="flex flex-col gap-0.5 focus:outline-none"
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
              className="group flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-start text-sm leading-5 text-foreground transition-colors duration-100 data-[current=true]:bg-primary-soft data-[tone=warning]:data-[current=true]:bg-warning-soft enabled:data-[highlighted=true]:bg-accent enabled:data-[current=true]:data-[highlighted=true]:bg-primary-soft enabled:data-[tone=warning]:data-[current=true]:data-[highlighted=true]:bg-warning/20 pointer-coarse:min-h-10"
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
              <span
                data-slot="permission-option-icon"
                className={`mt-0.5 inline-flex shrink-0 [&_svg]:size-4 ${
                  item.tone === 'warning'
                    ? 'text-warning-text'
                    : item.tone === 'action'
                      ? 'text-primary-text'
                      : item.tone === 'muted'
                        ? 'text-muted-foreground'
                        : 'text-muted-foreground'
                }`}
                aria-hidden="true"
              >
                <ExecutionModeIcon mode={mode} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  <span className="font-medium text-foreground group-data-[current=true]:font-semibold">
                    {item.label}
                  </span>
                  {isProjectDefault ? (
                    <Badge variant="secondary" className="bg-primary-soft text-primary-text">
                      项目默认
                    </Badge>
                  ) : null}
                  {showItemBadge && !(isProjectDefault && item.badge === '默认') ? (
                    <Badge
                      variant="secondary"
                      className={
                        item.tone === 'warning'
                          ? 'bg-warning-soft text-warning-text'
                          : item.tone === 'action'
                            ? 'bg-primary-soft text-primary-text'
                            : undefined
                      }
                    >
                      {item.badge}
                    </Badge>
                  ) : null}
                  <span
                    data-slot="option-indicator"
                    className={`ms-auto inline-grid size-4 shrink-0 place-items-center [&_svg]:size-4 [&_svg]:shrink-0 ${item.tone === 'warning' ? 'text-warning-text' : 'text-primary-text'}`}
                    aria-hidden="true"
                  >
                    {isCurrent ? <Check /> : null}
                  </span>
                </span>
                <span className="text-xs leading-[1.45] text-muted-foreground group-data-[current=true]:text-muted-foreground">
                  {item.description}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 grid gap-1 border-t border-border px-2 pt-2 pb-1 text-xs leading-[1.45] text-muted-foreground">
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
