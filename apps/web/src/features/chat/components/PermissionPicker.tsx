import { useRef, useState } from 'react'
import { Eye, FilePenLine, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  ComposerTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  StatusBadge,
  useComposerPopoverAnchor,
} from '@/components'
import { cn } from '@/lib'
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

export function PermissionPicker({
  value,
  projectDefaultMode,
  supportedModes,
  disabled,
  disabledReason,
  placement = 'up',
  onChange,
}: PermissionPickerProps) {
  const [open, setOpen] = useState(false)
  const [confirmingFullAuto, setConfirmingFullAuto] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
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
  const readOnlyPlatform = supportedModes.length === 1 && supportedModes[0] === 'read_only'

  function selectMode(mode: ExecutionMode) {
    if (disabled || mode === value) return
    if (executionModeMeta[mode].requiresConfirmation) {
      confirmedFullAutoRef.current = false
      setConfirmingFullAuto(true)
      return
    }
    void onChange(mode)
  }

  function confirmFullAuto() {
    if (disabled) return
    confirmedFullAutoRef.current = true
    setConfirmingFullAuto(false)
    setOpen(false)
    void onChange('full_auto')
  }

  return (
    <div className="min-w-0 shrink-0">
      <DropdownMenu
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
        <DropdownMenuTrigger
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
        </DropdownMenuTrigger>

        <DropdownMenuContent
          ref={menuRef}
          anchor={anchor}
          side={placement === 'down' ? 'bottom' : 'top'}
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-label="会话执行权限"
          className="thin-scroll max-h-[min(420px,var(--available-height))] w-[min(312px,calc(100vw-16px))] max-w-[min(312px,calc(100vw-16px))] p-1.5"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2 pt-1 pb-1.5">会话执行权限</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={value}
              onValueChange={(next) => selectMode(next as ExecutionMode)}
            >
              {supportedModes.map((mode) => {
                const item = executionModeMeta[mode]
                const isProjectDefault = projectDefaultMode === mode
                const showItemBadge =
                  item.badge && !(projectDefaultMode && item.badge === '默认' && !isProjectDefault)
                return (
                  <DropdownMenuRadioItem
                    key={mode}
                    value={mode}
                    disabled={disabled}
                    closeOnClick={mode === value || !item.requiresConfirmation}
                    data-tone={item.tone}
                    className="group items-start gap-2.5 px-2.5 py-2 aria-checked:bg-primary-soft aria-checked:focus:bg-primary-soft aria-checked:data-[highlighted]:bg-primary-soft data-[tone=warning]:aria-checked:bg-warning-soft data-[tone=warning]:aria-checked:focus:bg-warning/20 data-[tone=warning]:aria-checked:data-[highlighted]:bg-warning/20 [&_[data-slot=dropdown-menu-radio-indicator]]:mt-0.5 data-[tone=warning]:[&_[data-slot=dropdown-menu-radio-indicator]]:text-warning-text"
                  >
                    <span
                      data-slot="permission-option-icon"
                      className={cn(
                        'mt-0.5 inline-flex shrink-0 [&_svg]:size-4',
                        item.tone === 'warning'
                          ? 'text-warning-text'
                          : item.tone === 'action'
                            ? 'text-primary-text'
                            : 'text-muted-foreground',
                      )}
                      aria-hidden="true"
                    >
                      <ExecutionModeIcon mode={mode} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground group-aria-checked:font-semibold">
                          {item.label}
                        </span>
                        {isProjectDefault ? (
                          <StatusBadge tone="active">项目默认</StatusBadge>
                        ) : null}
                        {showItemBadge && !(isProjectDefault && item.badge === '默认') ? (
                          <StatusBadge
                            tone={
                              item.tone === 'warning'
                                ? 'warning'
                                : item.tone === 'action'
                                  ? 'active'
                                  : 'neutral'
                            }
                          >
                            {item.badge}
                          </StatusBadge>
                        ) : null}
                      </span>
                      <span className="text-xs leading-[1.45] text-muted-foreground">
                        {item.description}
                      </span>
                    </span>
                  </DropdownMenuRadioItem>
                )
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>

          <DropdownMenuSeparator className="mx-0.5 my-1.5" />

          <div className="grid gap-1 px-2 pt-0.5 pb-1 text-xs leading-[1.45] text-muted-foreground">
            {readOnlyPlatform ? (
              <p>当前平台仅支持只读工作区，无法修改文件或执行本机命令。</p>
            ) : (
              <>
                <p>文件操作仅限项目目录内，始终拦截 .git、.env 等敏感文件。</p>
                <p>本机命令使用当前用户权限，无系统沙箱，可访问项目外与网络。</p>
              </>
            )}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {confirmingFullAuto ? (
        <AlertDialog
          open
          onOpenChange={(next) => {
            if (!next) setConfirmingFullAuto(false)
          }}
        >
          <AlertDialogContent
            initialFocus={cancelConfirmRef}
            finalFocus={() => (confirmedFullAutoRef.current ? triggerRef.current : menuRef.current)}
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
