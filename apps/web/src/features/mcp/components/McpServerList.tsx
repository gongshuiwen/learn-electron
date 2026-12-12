import { ChevronRight, Plug, Plus } from 'lucide-react'
import type { McpServerView } from '@/api'
import {
  Badge,
  Button,
  CollectionHeader,
  CollectionSection,
  EmptyState,
  Item,
  ItemActions,
  ItemGroup,
  StatusDot,
  Switch,
} from '@/components'
import { cn } from '@/lib'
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
    <CollectionSection id="setting-mcp-directory" tabIndex={-1} aria-label="MCP 服务器">
      <CollectionHeader
        title="MCP 服务器"
        count={hasState ? servers.length : undefined}
        countLabel={`${servers.length} 个服务器`}
        action={
          <Button
            id="setting-add-mcp"
            variant="ghost"
            size="sm"
            className="text-primary-text"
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
        <ItemGroup className="gap-0 overflow-hidden rounded-xl border border-border bg-card">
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
              <Item
                key={server.id}
                role="listitem"
                id={`mcp-row-${server.id}`}
                data-server-id={server.id}
                className="min-h-11 flex-nowrap gap-2 rounded-none border-0 border-b border-border px-3 py-1.5 last:border-b-0 hover:bg-accent"
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
                  aria-label={`查看 ${server.name}`}
                  aria-description={target}
                  disabled={busy}
                  onClick={() => onSelect(server.id)}
                >
                  <StatusDot kind={statusKind} />
                  <span
                    className="min-w-0 truncate text-sm font-medium text-foreground"
                    title={server.name}
                  >
                    {server.name}
                  </span>
                  <Badge variant="secondary" className="font-mono">
                    {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                  </Badge>
                  <span
                    className={cn(
                      'ms-auto max-w-[52%] shrink-0 truncate pe-1 text-xs tabular-nums',
                      statusKind === 'warn'
                        ? 'text-warning-text'
                        : statusKind === 'running' || statusKind === 'pending'
                          ? 'text-primary-text'
                          : 'text-muted-foreground',
                    )}
                    data-kind={statusKind}
                    title={meta}
                  >
                    {meta}
                  </span>
                </button>
                <ItemActions className="shrink-0 gap-1.5">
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
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
      )}
    </CollectionSection>
  )
}
