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
    <div className="mcp-picker">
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
              className="mcp-trigger px-[9px]"
              chevronClassName="mcp-trigger-chevron"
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
          <Plug className="mcp-trigger-icon" aria-hidden="true" />
          <span className="mcp-trigger-label">MCP</span>
          {effectiveCount > 0 ? <span className="mcp-trigger-count">{effectiveCount}</span> : null}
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
      className="mcp-picker-panel thin-scroll flex max-h-[min(380px,var(--available-height))] w-[min(304px,calc(100vw-16px))] flex-col overflow-y-auto p-1.5"
    >
      <div className="mcp-picker-header">
        <span className="mcp-picker-heading">本会话 MCP</span>
        <a className="mcp-picker-manage" href={settingsHref} onClick={onClose}>
          管理
        </a>
      </div>

      {isPending ? (
        <p className="mcp-picker-empty" role="status">
          正在读取 MCP 服务器…
        </p>
      ) : isError ? (
        <p className="mcp-picker-empty" role="alert">
          无法读取 MCP 服务器列表
        </p>
      ) : servers.length === 0 ? (
        <div className="mcp-picker-empty">
          <span>尚未配置 MCP 服务器</span>
          <a className="mcp-picker-manage" href={`${settingsHref}?add=1`} onClick={onClose}>
            前往设置添加 MCP
          </a>
        </div>
      ) : (
        <>
          <div className="mcp-picker-options" role="group" aria-label="选择本会话启用的 MCP 服务器">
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
                  className="mcp-picker-option"
                  data-checked={checked || undefined}
                  data-disabled={!server.enabled || undefined}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled || (!server.enabled && !checked)}
                    onCheckedChange={(next) => toggle(server.id, next)}
                  />
                  <StatusDot kind={status.kind} />
                  <span className="mcp-picker-copy">
                    <span className="mcp-picker-name" title={server.name}>
                      {server.name}
                    </span>
                    <span className="mcp-picker-meta">{metaParts.join(' · ')}</span>
                  </span>
                </label>
              )
            })}
          </div>

          <div className="mcp-picker-footer">
            <span>已选 {selectedIds.length} 项</span>
            <div className="mcp-picker-footer-actions">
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
