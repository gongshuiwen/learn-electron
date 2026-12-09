import { ChevronRight, Plug, Plus } from 'lucide-react'
import type { McpServerView } from '@/api'
import { Button, CollectionHeader, EmptyState, StatusDot, Switch } from '@/components'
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
      className="ui-collection-section"
      aria-label="MCP 服务器"
    >
      <CollectionHeader
        title="MCP 服务器"
        count={hasState ? servers.length : undefined}
        countLabel={`${servers.length} 个服务器`}
        action={
          <Button
            id="setting-add-mcp"
            variant="ghost"
            size="sm"
            className="text-action-text"
            disabled={busy || !hasState}
            onClick={onAdd}
          >
            <Plus aria-hidden="true" />
            添加
          </Button>
        }
      />

      {!hasState ? (
        <EmptyState
          variant="inline"
          compact
          title={loadError ? '无法读取 MCP 服务器列表。' : '正在读取 MCP 服务器…'}
        />
      ) : servers.length === 0 ? (
        <EmptyState
          variant="box"
          icon={<Plug aria-hidden="true" />}
          title="还没有 MCP 服务器"
          hint={
            stdioEnabled
              ? '添加 Streamable HTTP 或本地 Stdio MCP 服务器，即可在项目会话与普通对话中按需勾选工具。'
              : '添加 Streamable HTTP MCP 服务器，即可在对话中按需勾选外部工具。'
          }
          action={
            <Button size="sm" disabled={busy} onClick={onAdd}>
              <Plus aria-hidden="true" />
              添加 MCP 服务器
            </Button>
          }
        />
      ) : (
        <ul className="ui-collection-rows">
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
                className="ui-collection-row"
                data-server-id={server.id}
              >
                <button
                  type="button"
                  className="ui-collection-row-main"
                  aria-label={`查看 ${server.name}`}
                  aria-description={target}
                  disabled={busy}
                  onClick={() => onSelect(server.id)}
                >
                  <StatusDot kind={statusKind} />
                  <span className="ui-collection-row-name" title={server.name}>
                    {server.name}
                  </span>
                  <span className="mcp-transport-badge">
                    {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                  </span>
                  <span
                    className="ui-collection-row-meta tabular-nums"
                    data-kind={statusKind}
                    title={meta}
                  >
                    {meta}
                  </span>
                </button>
                <div className="ui-collection-row-actions">
                  <Switch
                    checked={server.enabled}
                    aria-label={`${server.enabled ? '停用' : '启用'} ${server.name}`}
                    title={
                      running
                        ? '活动任务使用中，暂不可切换'
                        : server.enabled
                          ? '点击停用'
                          : '点击启用'
                    }
                    disabled={busy || running}
                    onCheckedChange={(next) => onToggleEnabled(server, next)}
                  />
                  <ChevronRight className="ui-collection-row-chevron" aria-hidden="true" />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
