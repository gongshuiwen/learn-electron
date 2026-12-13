import { useId, useRef, useState } from 'react'
import { Plug } from 'lucide-react'
import { useGetMcpServers, type McpServerView } from '@/api'
import {
  Button,
  Checkbox,
  ComposerTrigger,
  EmptyState,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldTitle,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusBadge,
  StatusDot,
  useComposerPopoverAnchor,
} from '@/components'
import { countEnabledTools, mcpStatusMeta, sameIdList } from '../form'

type McpPickerProps = {
  selectedIds: readonly string[]
  projectDefaultIds?: readonly string[] | undefined
  allowHttp?: boolean
  externalAgent?: boolean
  disabled: boolean
  disabledReason?: string | undefined
  settingsHref: string
  placement?: 'up' | 'down'
  onChange: (nextIds: string[]) => void | Promise<unknown>
}

export function McpPicker(props: McpPickerProps) {
  const { selectedIds, allowHttp = true, disabled, disabledReason, placement = 'up' } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef)
  const mcpQuery = useGetMcpServers({ query: { enabled: open || selectedIds.length > 0 } })
  const servers = mcpQuery.data?.servers

  const effectiveCount = servers
    ? selectedIds.filter((id) =>
        servers.some(
          (server) => server.id === id && (allowHttp || server.transport.type !== 'http'),
        ),
      ).length
    : selectedIds.length

  const label = effectiveCount > 0 ? `MCP（已选 ${effectiveCount} 个服务器）` : 'MCP 服务器'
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
              className={
                effectiveCount > 0
                  ? 'gap-1 px-1.5 composer-compact:px-1.5'
                  : 'px-0 composer-compact:px-0'
              }
              tone={effectiveCount > 0 ? 'default' : 'muted'}
              weight="medium"
              open={open}
              showChevron={false}
              data-active={effectiveCount > 0 || undefined}
              aria-label={label}
              aria-description={title}
              aria-haspopup="dialog"
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              title={title}
            />
          }
        >
          <Plug
            className="size-4 shrink-0 group-data-[active=true]/composer-trigger:text-primary-text"
            aria-hidden="true"
          />
          {effectiveCount > 0 ? (
            <StatusBadge tone="active" className="h-4 min-w-4 px-1 py-0 tabular-nums">
              {effectiveCount}
            </StatusBadge>
          ) : null}
        </PopoverTrigger>
        {open ? (
          <McpPopoverContent
            {...props}
            placement={placement}
            anchor={anchor}
            servers={servers ?? []}
            isPending={mcpQuery.isPending}
            isError={mcpQuery.isError}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </Popover>
    </div>
  )
}

function McpPopoverContent({
  selectedIds,
  projectDefaultIds,
  allowHttp = true,
  externalAgent = false,
  disabled,
  settingsHref,
  placement,
  anchor,
  servers,
  isPending,
  isError,
  onChange,
  onClose,
}: McpPickerProps & {
  placement: 'up' | 'down'
  anchor: ReturnType<typeof useComposerPopoverAnchor>
  servers: readonly McpServerView[]
  isPending: boolean
  isError: boolean
  onClose: () => void
}) {
  const listId = useId()
  const selectedSet = new Set(selectedIds)
  const canRestoreProjectDefault =
    projectDefaultIds !== undefined && !sameIdList(selectedIds, projectDefaultIds)
  const unsupportedSelectedCount = servers.filter(
    (server) => selectedSet.has(server.id) && !allowHttp && server.transport.type === 'http',
  ).length

  function toggle(serverId: string, checked: boolean) {
    if (disabled) return
    const next = checked
      ? [...selectedIds.filter((id) => id !== serverId), serverId]
      : selectedIds.filter((id) => id !== serverId)
    void onChange(next)
  }

  return (
    <PopoverContent
      anchor={anchor}
      side={placement === 'down' ? 'bottom' : 'top'}
      align="start"
      sideOffset={8}
      collisionPadding={8}
      role="dialog"
      aria-label="本会话 MCP 服务器"
      className="thin-scroll flex max-h-[min(380px,var(--available-height))] w-[min(304px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
    >
      <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-1.5">
        <span className="text-xs leading-4 font-medium text-muted-foreground">本会话 MCP</span>
        <a
          className="text-xs leading-4 font-medium text-primary-text hover:underline"
          href={settingsHref}
          onClick={onClose}
        >
          管理
        </a>
      </div>

      {isPending ? (
        <p
          className="grid justify-items-center gap-2 px-3 py-5 text-center text-xs leading-5 text-muted-foreground"
          role="status"
        >
          正在读取 MCP 服务器…
        </p>
      ) : isError ? (
        <p
          className="grid justify-items-center gap-2 px-3 py-5 text-center text-xs leading-5 text-muted-foreground"
          role="alert"
        >
          无法读取 MCP 服务器列表
        </p>
      ) : servers.length === 0 ? (
        <EmptyState
          variant="pane"
          className="gap-2 px-3 py-5"
          hint="尚未配置 MCP 服务器"
          action={
            <a
              className="text-xs leading-4 font-medium text-primary-text hover:underline"
              href={`${settingsHref}?add=1`}
              onClick={onClose}
            >
              前往设置添加 MCP
            </a>
          }
        />
      ) : (
        <>
          <FieldGroup
            className="thin-scroll max-h-[248px] gap-0.5 overflow-y-auto"
            role="group"
            aria-label="选择本会话启用的 MCP 服务器"
          >
            {servers.map((server) => {
              const checked = selectedSet.has(server.id)
              const httpUnsupported = !allowHttp && server.transport.type === 'http'
              const itemDisabled = !server.enabled || httpUnsupported
              const descId = `${listId}-${server.id}-desc`
              const status = mcpStatusMeta[server.status]
              const enabledToolCount = countEnabledTools(server)
              const metaParts = [server.transport.type === 'stdio' ? 'Stdio' : 'HTTP']
              if (httpUnsupported) metaParts.push('当前代理不支持 HTTP MCP')
              else if (!server.enabled) metaParts.push('已停用')
              else if (server.tools.length > 0) metaParts.push(`${enabledToolCount} 个工具`)
              else metaParts.push(status.label)

              return (
                <Label
                  key={server.id}
                  className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-normal text-foreground transition-colors duration-100 hover:bg-accent data-[checked=true]:bg-selected data-[checked=true]:hover:bg-selected data-[disabled=true]:cursor-default data-[disabled=true]:text-muted-foreground pointer-coarse:min-h-10"
                  data-checked={checked || undefined}
                  data-disabled={itemDisabled || undefined}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled || (itemDisabled && !checked)}
                    aria-describedby={descId}
                    onCheckedChange={(next) => toggle(server.id, next)}
                  />
                  <StatusDot kind={httpUnsupported ? 'muted' : status.kind} />
                  <FieldContent className="min-w-0 gap-0">
                    <FieldTitle className="w-full min-w-0 leading-5">
                      <span className="truncate" title={server.name}>
                        {server.name}
                      </span>
                    </FieldTitle>
                    <FieldDescription
                      id={descId}
                      className="truncate text-xs leading-4 tabular-nums"
                    >
                      {metaParts.join(' · ')}
                    </FieldDescription>
                  </FieldContent>
                </Label>
              )
            })}
          </FieldGroup>

          {externalAgent ? (
            <p className="mt-1.5 border-t border-border px-2 pt-1.5 text-xs leading-4 text-muted-foreground">
              所选兼容 MCP 将直接透传给外部 ACP 代理；按工具禁用的开关仅作用于内置 Pi。
            </p>
          ) : null}

          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground tabular-nums">
            <span>
              {unsupportedSelectedCount > 0
                ? `已选 ${selectedIds.length} 项（${unsupportedSelectedCount} 项暂不兼容）`
                : `已选 ${selectedIds.length} 项`}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {canRestoreProjectDefault ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="min-h-6 px-1.5 text-muted-foreground enabled:hover:text-foreground"
                  disabled={disabled}
                  onClick={() => void onChange([...projectDefaultIds])}
                >
                  恢复项目默认
                </Button>
              ) : null}
              {selectedIds.length > 0 ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="min-h-6 px-1.5 text-muted-foreground enabled:hover:text-foreground"
                  disabled={disabled}
                  onClick={() => void onChange([])}
                >
                  清空
                </Button>
              ) : null}
            </div>
          </div>
        </>
      )}
    </PopoverContent>
  )
}
