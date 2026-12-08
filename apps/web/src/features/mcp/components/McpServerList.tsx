import { ChevronRight, Plug, Plus } from 'lucide-react'
import type { McpServerView } from '@/api'
import { Button } from '@/components'
import { countEnabledTools, formatMcpTransportTarget, mcpStatusMeta } from '../form'

export function McpServerList({
  servers,
  hasState,
  loadError,
  stdioEnabled,
  busyServerIds,
  busy,
  onAdd,
  onSelect,
  onToggleEnabled,
}: {
  servers: readonly McpServerView[]
  hasState: boolean
  loadError: boolean
  stdioEnabled: boolean
  busyServerIds: ReadonlySet<string>
  busy: boolean
  onAdd: () => void
  onSelect: (serverId: string) => void
  onToggleEnabled: (server: McpServerView, nextEnabled: boolean) => void
}) {
  return (
    <section
      id="setting-mcp-directory"
      tabIndex={-1}
      className="source-list-section"
      aria-label="MCP 服务器"
    >
      <div className="source-list-header">
        <div className="source-list-heading">
          <h2>MCP 服务器</h2>
          {hasState ? (
            <span
              className="source-list-count"
              role="status"
              aria-label={`${servers.length} 个服务器`}
            >
              {servers.length}
            </span>
          ) : null}
        </div>
        <Button
          id="setting-add-mcp"
          variant="ghost"
          size="sm"
          className="source-add-trigger"
          disabled={busy || !hasState}
          onClick={onAdd}
        >
          <Plus aria-hidden="true" />
          添加
        </Button>
      </div>

      {!hasState ? (
        <p className="source-empty-note" role="status">
          {loadError ? '无法读取 MCP 服务器列表。' : '正在读取 MCP 服务器…'}
        </p>
      ) : servers.length === 0 ? (
        <div className="source-empty-box">
          <Plug aria-hidden="true" />
          <p className="source-empty-title">还没有 MCP 服务器</p>
          <p className="source-empty-hint">
            {stdioEnabled
              ? '添加 Streamable HTTP 或本地 Stdio MCP 服务器，即可在项目会话与普通对话中按需勾选工具。'
              : '添加 Streamable HTTP MCP 服务器，即可在对话中按需勾选外部工具。'}
          </p>
          <Button size="sm" disabled={busy} onClick={onAdd}>
            <Plus aria-hidden="true" />
            添加 MCP 服务器
          </Button>
        </div>
      ) : (
        <ul className="source-rows">
          {servers.map((server) => {
            const running = busyServerIds.has(server.id)
            const status = mcpStatusMeta[server.status]
            const statusKind = running ? 'running' : status.kind
            const enabledToolCount = countEnabledTools(server)
            const metaParts = [running ? '运行中' : status.label]
            if (server.tools.length > 0)
              metaParts.push(`${enabledToolCount}/${server.tools.length} 工具`)
            const meta = metaParts.join(' · ')
            const target = formatMcpTransportTarget(server)

            return (
              <li
                key={server.id}
                id={`mcp-row-${server.id}`}
                className="source-row"
                data-server-id={server.id}
              >
                <button
                  type="button"
                  className="source-row-main"
                  aria-label={`查看 ${server.name}`}
                  aria-description={target}
                  disabled={busy}
                  onClick={() => onSelect(server.id)}
                >
                  <span
                    className="source-status-dot mcp-status-dot"
                    data-kind={statusKind}
                    aria-hidden="true"
                  />
                  <span className="source-row-name" title={server.name}>
                    {server.name}
                  </span>
                  <span className="mcp-transport-badge">
                    {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                  </span>
                  <span
                    className="source-row-meta tabular-nums"
                    data-kind={statusKind}
                    title={meta}
                  >
                    {meta}
                  </span>
                </button>
                <div className="source-row-actions">
                  <button
                    type="button"
                    role="switch"
                    className="settings-switch"
                    aria-checked={server.enabled}
                    aria-label={`${server.enabled ? '停用' : '启用'} ${server.name}`}
                    title={
                      running
                        ? '活动任务使用中，暂不可切换'
                        : server.enabled
                          ? '点击停用'
                          : '点击启用'
                    }
                    disabled={busy || running}
                    onClick={() => onToggleEnabled(server, !server.enabled)}
                  >
                    <span className="settings-switch-thumb" aria-hidden="true" />
                  </button>
                  <ChevronRight className="source-row-chevron" aria-hidden="true" />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
