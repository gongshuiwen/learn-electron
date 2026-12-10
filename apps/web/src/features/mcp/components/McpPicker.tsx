import { useRef, useState } from 'react'
import { Plug } from 'lucide-react'
import { useGetMcpServers, type McpServerView } from '@/api'
import {
  Button,
  Checkbox,
  ComposerTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusDot,
  useComposerPopoverAnchor,
} from '@/components'
import { countEnabledTools, mcpStatusMeta, sameIdList } from '../form'

type McpPickerProps = {
  selectedIds: readonly string[]
  projectDefaultIds?: readonly string[] | undefined
  disabled: boolean
  disabledReason?: string | undefined
  settingsHref: string
  placement?: 'up' | 'down'
  onChange: (nextIds: string[]) => void | Promise<unknown>
}

export function McpPicker(props: McpPickerProps) {
  const { selectedIds, disabled, disabledReason, placement = 'up' } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const anchor = useComposerPopoverAnchor(triggerRef)
  const mcpQuery = useGetMcpServers({ query: { enabled: open || selectedIds.length > 0 } })
  const servers = mcpQuery.data?.servers

  const effectiveCount = servers
    ? selectedIds.filter((id) => servers.some((server) => server.id === id)).length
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
              className="px-[9px] @max-[521px]/chat-primary:gap-1 @max-[521px]/chat-primary:px-1.5 @max-[521px]/chat-primary:text-xs"
              chevronClassName="@max-[521px]/chat-primary:hidden"
              tone={effectiveCount > 0 ? 'default' : 'muted'}
              weight="medium"
              open={open}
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
            className="size-4 shrink-0 text-muted-foreground group-data-[active=true]/composer-trigger:text-primary-text"
            aria-hidden="true"
          />
          <span className="@max-[521px]/chat-primary:hidden">MCP</span>
          {effectiveCount > 0 ? (
            <span className="inline-flex min-w-[17px] shrink-0 items-center justify-center rounded-full bg-primary-soft px-1 text-xs leading-4 font-medium text-primary-text tabular-nums">
              {effectiveCount}
            </span>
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
  const selectedSet = new Set(selectedIds)
  const canRestoreProjectDefault =
    projectDefaultIds !== undefined && !sameIdList(selectedIds, projectDefaultIds)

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
        <div className="grid justify-items-center gap-2 px-3 py-5 text-center text-xs leading-5 text-muted-foreground">
          <span>尚未配置 MCP 服务器</span>
          <a
            className="text-xs leading-4 font-medium text-primary-text hover:underline"
            href={`${settingsHref}?add=1`}
            onClick={onClose}
          >
            前往设置添加 MCP
          </a>
        </div>
      ) : (
        <>
          <div
            className="thin-scroll flex max-h-[248px] flex-col gap-0.5 overflow-y-auto"
            role="group"
            aria-label="选择本会话启用的 MCP 服务器"
          >
            {servers.map((server) => {
              const checked = selectedSet.has(server.id)
              const status = mcpStatusMeta[server.status]
              const enabledToolCount = countEnabledTools(server)
              const metaParts = [server.transport.type === 'stdio' ? 'Stdio' : 'HTTP']
              if (!server.enabled) metaParts.push('已停用')
              else if (server.tools.length > 0) metaParts.push(`${enabledToolCount} 个工具`)
              else metaParts.push(status.label)

              return (
                <label
                  key={server.id}
                  className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground transition-colors duration-100 hover:bg-accent data-[checked=true]:bg-primary-soft data-[checked=true]:hover:bg-primary-soft data-[disabled=true]:opacity-70 pointer-coarse:min-h-10"
                  data-checked={checked || undefined}
                  data-disabled={!server.enabled || undefined}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled || (!server.enabled && !checked)}
                    onCheckedChange={(next) => toggle(server.id, next)}
                  />
                  <StatusDot kind={status.kind} />
                  <span className="grid min-w-0 flex-1 gap-0">
                    <span
                      className="truncate text-sm leading-5 font-medium text-foreground"
                      title={server.name}
                    >
                      {server.name}
                    </span>
                    <span className="truncate text-xs leading-4 text-muted-foreground tabular-nums">
                      {metaParts.join(' · ')}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground tabular-nums">
            <span>已选 {selectedIds.length} 项</span>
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
