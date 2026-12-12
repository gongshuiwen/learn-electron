import { useGetMcpServers, type McpServerView } from '@/api'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  FieldLabel,
  StatusDot,
  type StatusDotKind,
} from '@/components'
import { countEnabledTools, formatMcpTransportTarget } from '../form'

function statusDotKind(server: McpServerView): StatusDotKind {
  if (!server.enabled || server.status === 'disabled') return 'muted'
  if (server.status === 'failed') return 'warn'
  return 'ok'
}

export function McpServerChecklist({
  selectedIds,
  disabled,
  onChange,
  onOpenSettings,
}: {
  selectedIds: readonly string[]
  disabled?: boolean
  onChange: (nextIds: string[]) => void
  onOpenSettings?: (() => void) | undefined
}) {
  const mcpQuery = useGetMcpServers()
  const servers = mcpQuery.data?.servers ?? []
  const selectedSet = new Set(selectedIds)
  const selectedInCatalog = servers.filter((server) => selectedSet.has(server.id)).length

  function toggle(serverId: string, checked: boolean) {
    if (disabled) return
    onChange(
      checked
        ? [...selectedIds.filter((id) => id !== serverId), serverId]
        : selectedIds.filter((id) => id !== serverId),
    )
  }

  return (
    <fieldset className="grid min-w-0 gap-2" disabled={disabled}>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel as="legend">默认 MCP 服务器</FieldLabel>
        <div className="inline-flex shrink-0 items-center gap-2">
          {servers.length > 0 ? (
            <span className="text-xs leading-4 text-muted-foreground tabular-nums">
              已选 {selectedInCatalog} / {servers.length}
            </span>
          ) : null}
          {onOpenSettings ? (
            <Button
              variant="link"
              size="xs"
              className="min-h-0 py-0"
              disabled={disabled}
              onClick={onOpenSettings}
            >
              管理 MCP
            </Button>
          ) : null}
        </div>
      </div>

      {mcpQuery.isPending ? (
        <p className="text-xs leading-4 text-muted-foreground" role="status">
          正在读取 MCP 服务器…
        </p>
      ) : mcpQuery.isError ? (
        <p className="text-xs leading-4 text-muted-foreground" role="alert">
          无法读取 MCP 服务器列表。
        </p>
      ) : servers.length === 0 ? (
        <EmptyState
          variant="box"
          compact
          title="尚未配置 MCP 服务器"
          hint="在全局设置中添加 MCP 服务器后，即可为该项目指定默认启用项。"
          action={
            onOpenSettings ? (
              <Button
                variant="link"
                size="xs"
                className="min-h-0 py-0"
                disabled={disabled}
                onClick={onOpenSettings}
              >
                前往配置
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {servers.map((server) => {
            const checked = selectedSet.has(server.id)
            const hint = server.description?.trim() || formatMcpTransportTarget(server)
            return (
              <label
                key={server.id}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-foreground transition-colors duration-100 hover:bg-accent data-[disabled=true]:text-muted-foreground"
                data-disabled={!server.enabled || undefined}
              >
                <Checkbox
                  checked={checked}
                  disabled={disabled || (!server.enabled && !checked)}
                  onCheckedChange={(next) => toggle(server.id, next)}
                />
                <StatusDot kind={statusDotKind(server)} />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="min-w-0 truncate font-medium" title={server.name}>
                    {server.name}
                  </span>
                  {hint ? (
                    <span className="truncate text-xs leading-4 text-muted-foreground" title={hint}>
                      {hint}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Badge variant="secondary" className="font-mono">
                    {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                  </Badge>
                  <span className="min-w-[44px] shrink-0 text-end text-xs text-muted-foreground tabular-nums">
                    {!server.enabled
                      ? '已停用'
                      : server.tools.length > 0
                        ? `${countEnabledTools(server)} 工具`
                        : ''}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
      )}
      <small className="text-xs leading-4 text-muted-foreground">
        新建该项目对话时默认勾选，不影响已有对话。
      </small>
    </fieldset>
  )
}
