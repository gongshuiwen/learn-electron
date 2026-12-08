import { useGetMcpServers, type McpServerView } from '@/api'
import { countEnabledTools, formatMcpTransportTarget } from '../form'

function statusDotKind(server: McpServerView): 'ok' | 'warn' | 'muted' {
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
        <legend className="project-field-label">默认 MCP 服务器</legend>
        <div className="mcp-checklist-header-trailing">
          {servers.length > 0 ? (
            <span className="mcp-checklist-count">
              已选 {selectedInCatalog} / {servers.length}
            </span>
          ) : null}
          {onOpenSettings ? (
            <button
              type="button"
              className="mcp-checklist-link"
              disabled={disabled}
              onClick={onOpenSettings}
            >
              管理 MCP
            </button>
          ) : null}
        </div>
      </div>

      {mcpQuery.isPending ? (
        <p className="field-hint" role="status">
          正在读取 MCP 服务器…
        </p>
      ) : mcpQuery.isError ? (
        <p className="field-hint" role="alert">
          无法读取 MCP 服务器列表。
        </p>
      ) : servers.length === 0 ? (
        <div className="mcp-checklist-empty">
          <span className="mcp-checklist-empty-title">尚未配置 MCP 服务器</span>
          <span className="mcp-checklist-empty-hint">
            在全局设置中添加 MCP 服务器后，即可为该项目指定默认启用项。
          </span>
          {onOpenSettings ? (
            <button
              type="button"
              className="mcp-checklist-link"
              disabled={disabled}
              onClick={onOpenSettings}
            >
              前往配置
            </button>
          ) : null}
        </div>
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
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || (!server.enabled && !checked)}
                  onChange={(event) => toggle(server.id, event.target.checked)}
                />
                <span
                  className="mcp-checklist-status-dot"
                  data-kind={statusDotKind(server)}
                  aria-hidden="true"
                />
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
                  <span className="mcp-transport-badge">
                    {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                  </span>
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
      <small className="field-hint">新建该项目对话时默认勾选，不影响已有对话。</small>
    </fieldset>
  )
}
