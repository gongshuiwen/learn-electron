import { useGetMcpServers, type McpServerView } from '@/api'
import { Badge, Button, Checkbox, EmptyState, StatusDot, type StatusDotKind } from '@/components'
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
    <fieldset className="mcp-checklist-section" disabled={disabled}>
      <div className="mcp-checklist-header">
        <legend className="ui-field-label">默认 MCP 服务器</legend>
        <div className="mcp-checklist-header-trailing">
          {servers.length > 0 ? (
            <span className="mcp-checklist-count">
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
        <p className="ui-field-hint" role="status">
          正在读取 MCP 服务器…
        </p>
      ) : mcpQuery.isError ? (
        <p className="ui-field-hint" role="alert">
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
        <div className="mcp-checklist-panel">
          {servers.map((server) => {
            const checked = selectedSet.has(server.id)
            const hint = server.description?.trim() || formatMcpTransportTarget(server)
            return (
              <label
                key={server.id}
                className="mcp-checklist-row"
                data-disabled={!server.enabled || undefined}
              >
                <Checkbox
                  checked={checked}
                  disabled={disabled || (!server.enabled && !checked)}
                  onCheckedChange={(next) => toggle(server.id, next)}
                />
                <StatusDot kind={statusDotKind(server)} />
                <span className="mcp-checklist-copy">
                  <span className="mcp-checklist-name" title={server.name}>
                    {server.name}
                  </span>
                  {hint ? (
                    <span className="mcp-checklist-hint" title={hint}>
                      {hint}
                    </span>
                  ) : null}
                </span>
                <span className="mcp-checklist-trailing">
                  <Badge className="font-mono">
                    {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                  </Badge>
                  <span className="mcp-checklist-meta">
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
      <small className="ui-field-hint">新建该项目对话时默认勾选，不影响已有对话。</small>
    </fieldset>
  )
}
