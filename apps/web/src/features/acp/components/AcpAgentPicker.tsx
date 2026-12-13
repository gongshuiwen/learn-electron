import { useRef, useState } from 'react'
import { Check, Lock } from 'lucide-react'
import type { AcpAgentView } from '@/api'
import {
  Badge,
  ComposerTrigger,
  EmptyState,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Separator,
  SidebarAcpIcon,
  StatusDot,
  useComposerPopoverAnchor,
} from '@/components'
import {
  acpProfileIdFromAgentId,
  BUILTIN_PI_AGENT_ID,
  cn,
  isAcpAgentId,
  toAcpAgentId,
  type AgentId,
} from '@/lib'
import { acpPresetMeta, acpStatusMeta, formatAcpCapabilities } from '../form'

type AcpAgentPickerProps = {
  profiles: readonly AcpAgentView[]
  selectedAgentId: AgentId
  projectDefaultAgentId?: AgentId | undefined
  fallbackLabel?: string | undefined
  disabled: boolean
  locked?: boolean
  disabledReason?: string | undefined
  settingsHref: string
  placement?: 'up' | 'down'
  isPending?: boolean
  isError?: boolean
  onChange: (agentId: AgentId) => void
}

export function AcpAgentPicker(props: AcpAgentPickerProps) {
  const {
    profiles,
    selectedAgentId,
    fallbackLabel,
    disabled,
    locked = false,
    disabledReason,
    placement = 'up',
  } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef)

  const selectedProfileId = acpProfileIdFromAgentId(selectedAgentId)
  const selectedProfile = selectedProfileId
    ? profiles.find((item) => item.id === selectedProfileId)
    : undefined
  const isAcpSelected = isAcpAgentId(selectedAgentId)
  const unavailable = Boolean(
    isAcpSelected && (!selectedProfile || !selectedProfile.enabled) && !locked,
  )
  const displayName = isAcpSelected
    ? (selectedProfile?.name ?? fallbackLabel ?? selectedProfileId ?? 'ACP 代理')
    : '内置 Pi'
  const label = isAcpSelected ? `ACP 代理：${displayName}` : '执行代理：内置 Pi'
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <div className="min-w-0 shrink">
      <Popover
        open={open}
        onOpenChange={(next) => {
          if ((disabled || locked) && next) return
          setOpen(next)
        }}
      >
        <PopoverTrigger
          render={
            <ComposerTrigger
              ref={triggerRef}
              className="data-[locked=true]:cursor-default data-[locked=true]:px-1.5 data-[locked=true]:text-muted-foreground composer-compact:px-1.5"
              tone={isAcpSelected ? 'default' : 'muted'}
              weight="medium"
              open={open}
              showChevron={false}
              data-locked={locked || undefined}
              data-active={isAcpSelected || undefined}
              aria-label="选择项目执行代理"
              aria-description={title}
              aria-haspopup={locked ? undefined : 'dialog'}
              aria-disabled={disabled || locked}
              tabIndex={disabled || locked ? -1 : 0}
              title={title}
            />
          }
        >
          {locked ? (
            <Lock
              data-slot="acp-lock-icon"
              className="size-3.5 shrink-0 text-muted-foreground opacity-80"
              aria-hidden="true"
            />
          ) : null}
          <SidebarAcpIcon
            className={cn(
              'size-4 shrink-0 text-muted-foreground',
              !locked && 'group-data-[active=true]/composer-trigger:text-primary-text',
            )}
          />
          {unavailable ? <StatusDot kind="warn" /> : null}
          <span
            className={cn(
              'min-w-0 truncate composer-compact:hidden',
              locked ? 'max-w-[min(120px,22cqi)]' : 'max-w-[min(156px,30cqi)]',
            )}
          >
            {displayName}
          </span>
        </PopoverTrigger>
        {open && !locked ? (
          <AcpPopoverContent
            {...props}
            placement={placement}
            anchor={anchor}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </Popover>
    </div>
  )
}

function AcpPopoverContent({
  profiles,
  selectedAgentId,
  projectDefaultAgentId,
  disabled,
  settingsHref,
  placement,
  anchor,
  isPending = false,
  isError = false,
  onChange,
  onClose,
}: AcpAgentPickerProps & {
  placement: 'up' | 'down'
  anchor: ReturnType<typeof useComposerPopoverAnchor>
  onClose: () => void
}) {
  const isBuiltinSelected = selectedAgentId === BUILTIN_PI_AGENT_ID

  function choose(agentId: AgentId) {
    if (disabled) return
    onChange(agentId)
    onClose()
  }

  return (
    <PopoverContent
      anchor={anchor}
      side={placement === 'down' ? 'bottom' : 'top'}
      align="start"
      sideOffset={8}
      collisionPadding={8}
      role="dialog"
      aria-label="选择项目执行代理"
      className="thin-scroll flex max-h-[min(380px,var(--available-height))] w-[min(304px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
    >
      <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-1.5">
        <span className="text-xs leading-4 font-medium text-muted-foreground">项目执行代理</span>
        <a
          className="text-xs leading-4 font-medium text-primary-text hover:underline"
          href={settingsHref}
          onClick={onClose}
        >
          管理
        </a>
      </div>

      <div className="grid gap-0.5" role="radiogroup" aria-label="选择内置或外部 ACP 代理">
        <button
          type="button"
          role="radio"
          aria-checked={isBuiltinSelected}
          disabled={disabled}
          className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm text-foreground transition-colors duration-100 hover:bg-accent aria-checked:bg-selected aria-checked:hover:bg-selected pointer-coarse:min-h-10"
          onClick={() => choose(BUILTIN_PI_AGENT_ID)}
        >
          <span
            className="inline-flex size-4 shrink-0 items-center justify-center"
            aria-hidden="true"
          >
            {isBuiltinSelected ? <Check className="size-3.5 text-primary-text" /> : null}
          </span>
          <span className="grid min-w-0 flex-1 gap-0">
            <span className="truncate leading-5 font-medium">内置 Pi</span>
            <span className="truncate text-xs leading-4 text-muted-foreground">
              使用内置模型、工作区工具与 MCP
            </span>
          </span>
        </button>

        <Separator className="my-1" />

        {isPending ? (
          <p
            className="grid justify-items-center gap-2 px-3 py-4 text-center text-xs leading-5 text-muted-foreground"
            role="status"
          >
            正在读取 ACP 代理…
          </p>
        ) : isError ? (
          <p
            className="grid justify-items-center gap-2 px-3 py-4 text-center text-xs leading-5 text-muted-foreground"
            role="alert"
          >
            无法读取 ACP 代理列表
          </p>
        ) : profiles.length === 0 ? (
          <EmptyState
            variant="pane"
            className="gap-2 px-3 py-4"
            hint="尚未配置外部 ACP 代理"
            action={
              <a
                className="text-xs leading-4 font-medium text-primary-text hover:underline"
                href={`${settingsHref}?add=1`}
                onClick={onClose}
              >
                前往设置添加 ACP 代理
              </a>
            }
          />
        ) : (
          profiles.map((profile) => {
            const profileAgentId = toAcpAgentId(profile.id)
            const checked = selectedAgentId === profileAgentId
            const status = acpStatusMeta[profile.status]
            const presetMeta = acpPresetMeta[profile.preset]
            const caps = formatAcpCapabilities(profile)
            const metaText = !profile.enabled
              ? '已停用'
              : profile.status === 'error'
                ? '连接异常'
                : caps || status.label

            return (
              <button
                key={profile.id}
                type="button"
                role="radio"
                aria-checked={checked}
                disabled={disabled || !profile.enabled}
                data-disabled={!profile.enabled || undefined}
                className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm text-foreground transition-colors duration-100 enabled:hover:bg-accent aria-checked:bg-selected enabled:aria-checked:hover:bg-selected disabled:cursor-default disabled:text-muted-foreground disabled:opacity-65 pointer-coarse:min-h-10"
                onClick={() => choose(profileAgentId)}
              >
                <span
                  className="inline-flex size-4 shrink-0 items-center justify-center"
                  aria-hidden="true"
                >
                  {checked ? <Check className="size-3.5 text-primary-text" /> : null}
                </span>
                <StatusDot kind={status.kind} />
                <span className="grid min-w-0 flex-1 gap-0">
                  <span className="flex min-w-0 items-center gap-1.5 leading-5">
                    <span className="min-w-0 truncate font-medium" title={profile.name}>
                      {profile.name}
                    </span>
                    <Badge variant="secondary" className="shrink-0 font-mono">
                      {presetMeta.shortLabel}
                    </Badge>
                    {projectDefaultAgentId === profileAgentId ? (
                      <Badge variant="secondary" className="shrink-0">
                        项目默认
                      </Badge>
                    ) : null}
                  </span>
                  <span className="truncate text-xs leading-4 text-muted-foreground tabular-nums">
                    {metaText}
                  </span>
                </span>
              </button>
            )
          })
        )}
      </div>
    </PopoverContent>
  )
}
