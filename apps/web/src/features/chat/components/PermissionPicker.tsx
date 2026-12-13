import { useRef, useState } from 'react'
import { Eye, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { ExecutionMode } from '@/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  ComposerTrigger,
  DropdownMenu,
  DropdownMenuContent,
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
  approvalModel?: 'workspace_tiers' | 'approval_gate'
  disabled: boolean
  disabledReason?: string | undefined
  placement?: 'up' | 'down'
  onChange: (mode: ExecutionMode) => void | Promise<unknown>
}

const acpApprovalPolicyMeta: Record<
  'auto_edit' | 'full_auto',
  {
    label: string
    description: string
    tone: 'neutral' | 'warning'
    requiresConfirmation?: boolean
  }
> = {
  auto_edit: {
    label: '逐次确认',
    description: '外部代理发起操作请求时逐次审批',
    tone: 'neutral',
  },
  full_auto: {
    label: '自动放行',
    description: '自动批准外部代理的所有操作请求',
    tone: 'warning',
    requiresConfirmation: true,
  },
}

function normalizeAcpMode(mode: ExecutionMode): 'auto_edit' | 'full_auto' {
  return mode === 'full_auto' ? 'full_auto' : 'auto_edit'
}

export function ExecutionModeIcon({
  mode,
  className,
}: {
  mode: ExecutionMode
  className?: string
}) {
  if (mode === 'read_only') return <Eye className={className} aria-hidden="true" />
  if (mode === 'full_auto') return <ShieldAlert className={className} aria-hidden="true" />
  return <ShieldCheck className={className} aria-hidden="true" />
}

export function PermissionPicker({
  value,
  projectDefaultMode,
  supportedModes,
  approvalModel = 'workspace_tiers',
  disabled,
  disabledReason,
  placement = 'up',
  onChange,
}: PermissionPickerProps) {
  const isApprovalGate = approvalModel === 'approval_gate'
  const [open, setOpen] = useState(false)
  const [confirmingFullAuto, setConfirmingFullAuto] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const cancelConfirmRef = useRef<HTMLButtonElement>(null)
  const confirmedFullAutoRef = useRef(false)
  const anchor = useComposerPopoverAnchor(triggerRef)

  const effectiveValue: ExecutionMode = isApprovalGate ? normalizeAcpMode(value) : value
  const effectiveProjectDefault: ExecutionMode | undefined =
    projectDefaultMode === undefined
      ? undefined
      : isApprovalGate
        ? normalizeAcpMode(projectDefaultMode)
        : projectDefaultMode
  const visibleModes: readonly ExecutionMode[] = isApprovalGate
    ? supportedModes.includes('full_auto')
      ? ['auto_edit', 'full_auto']
      : ['auto_edit']
    : supportedModes
  const resolveMeta = (mode: ExecutionMode) =>
    isApprovalGate ? acpApprovalPolicyMeta[normalizeAcpMode(mode)] : executionModeMeta[mode]

  const meta = resolveMeta(effectiveValue)
  const label = isApprovalGate ? `审批策略：${meta.label}` : `执行权限：${meta.label}`
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label
  const triggerTone =
    meta.tone === 'warning' ? 'warning' : meta.tone === 'muted' ? 'muted' : 'default'
  const readOnlyPlatform = supportedModes.length === 1 && supportedModes[0] === 'read_only'

  function selectMode(mode: ExecutionMode) {
    if (disabled || mode === effectiveValue) return
    if (resolveMeta(mode).requiresConfirmation) {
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
              className="px-[9px] composer-compact:px-1.5"
              chevronClassName="composer-compact:hidden"
              tone={triggerTone}
              weight="medium"
              open={open}
              data-mode={effectiveValue}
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
            mode={effectiveValue}
            className="size-4 shrink-0 text-muted-foreground group-data-[tone=warning]/composer-trigger:text-warning-text"
          />
          <span className="composer-compact:hidden">{meta.label}</span>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          ref={menuRef}
          anchor={anchor}
          side={placement === 'down' ? 'bottom' : 'top'}
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-label={isApprovalGate ? 'ACP 审批策略' : '会话执行权限'}
          className="thin-scroll max-h-[min(420px,var(--available-height))] w-[min(236px,calc(100vw-16px))] p-1.5"
        >
          <DropdownMenuRadioGroup
            value={effectiveValue}
            onValueChange={(next) => selectMode(next as ExecutionMode)}
          >
            {visibleModes.map((mode) => {
              const item = resolveMeta(mode)
              const isProjectDefault = effectiveProjectDefault === mode
              return (
                <DropdownMenuRadioItem
                  key={mode}
                  value={mode}
                  disabled={disabled}
                  closeOnClick={mode === effectiveValue || !item.requiresConfirmation}
                  data-tone={item.tone}
                  className="items-start gap-2 px-2 py-1.5 data-[tone=warning]:aria-checked:bg-warning-soft data-[tone=warning]:aria-checked:focus:bg-warning/20 data-[tone=warning]:aria-checked:data-[highlighted]:bg-warning/20 [&_[data-slot=dropdown-menu-radio-indicator]]:mt-0.5 data-[tone=warning]:[&_[data-slot=dropdown-menu-radio-indicator]]:text-warning-text"
                >
                  <span
                    data-slot="permission-option-icon"
                    className={cn(
                      'mt-0.5 inline-flex shrink-0 [&_svg]:size-4',
                      item.tone === 'warning' ? 'text-warning-text' : 'text-muted-foreground',
                    )}
                    aria-hidden="true"
                  >
                    <ExecutionModeIcon mode={mode} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">{item.label}</span>
                      {isProjectDefault ? (
                        <StatusBadge tone="active" compact>
                          项目默认
                        </StatusBadge>
                      ) : null}
                    </span>
                    <span className="text-xs leading-4 text-muted-foreground">
                      {item.description}
                    </span>
                  </span>
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>

          {isApprovalGate ? (
            <>
              <DropdownMenuSeparator className="mx-0.5 my-1" />
              <p className="px-2 pt-0.5 pb-1 text-xs leading-4 text-muted-foreground">
                仅控制 Ashore 是否自动批准外部代理请求；代理自身沙箱或工作模式请在其配置中调整。
              </p>
            </>
          ) : null}

          {!isApprovalGate && readOnlyPlatform ? (
            <>
              <DropdownMenuSeparator className="mx-0.5 my-1" />
              <p className="px-2 pt-0.5 pb-1 text-xs leading-4 text-muted-foreground">
                当前平台仅支持只读工作区。
              </p>
            </>
          ) : null}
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
              <span>{isApprovalGate ? '确认开启「自动放行」？' : '确认开启「全自动」？'}</span>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isApprovalGate
                ? '本会话将自动批准外部 ACP 代理发出的所有权限请求，不再逐次确认。外部代理以当前用户权限在项目目录中运行，可能直接修改文件、执行命令或访问网络。'
                : '本会话的文件修改、删除和本机命令将自动执行，不再逐次确认。本机命令以当前用户权限运行，无系统沙箱隔离，可访问项目目录之外的文件与网络。'}
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel ref={cancelConfirmRef} size="sm">
                返回
              </AlertDialogCancel>
              <AlertDialogAction
                size="sm"
                className="bg-warning text-warning-foreground hover:bg-warning/90 active:bg-warning/90"
                onClick={confirmFullAuto}
              >
                确认开启
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  )
}
