import { useGetMcpServers } from '@/api'
import { countEnabledTools } from '../form'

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

  function toggle(serverId: string, checked: boolean) {
    if (disabled) return
    const next = checked
      ? [...selectedIds.filter((id) => id !== serverId), serverId]
      : selectedIds.filter((id) => id !== serverId)
    onChange(next)
  }

  return (
    <fieldset className="mcp-checklist-section" disabled={disabled}>
      <div className="mcp-checklist-header">
        <legend className="project-field-label">默认 MCP 服务器</legend>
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
          <span>尚未配置 MCP 服务器。</span>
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
        <div className="mcp-checklist-box">
          {servers.map((server) => {
            const checked = selectedSet.has(server.id)
            return (
              <label
                key={server.id}
                className="mcp-checklist-item"
                data-disabled={!server.enabled || undefined}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || (!server.enabled && !checked)}
                  onChange={(event) => toggle(server.id, event.target.checked)}
                />
                <span className="mcp-checklist-name" title={server.name}>
                  {server.name}
                </span>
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
              </label>
            )
          })}
        </div>
      )}
      <small className="field-hint">新建该项目对话时默认勾选，不影响已有对话。</small>
    </fieldset>
  )
}
