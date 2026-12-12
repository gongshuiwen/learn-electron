import { Fragment } from 'react'
import { Plug, RefreshCw, Zap } from 'lucide-react'
import type { McpServerView } from '@/api'
import {
  Badge,
  BusyLabel,
  Button,
  CatalogScroll,
  DetailStatus,
  DetailToolbar,
  EmptyState,
  InlineBanner,
  InlineStatus,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  Label,
  PaneColumn,
  PaneHeader,
  SearchField,
  StatusBadge,
  Switch,
} from '@/components'
import { useScrollMemory, type ScrollPositions } from '@/lib'
import {
  formatMcpTransportTarget,
  matchesMcpQuery,
  mcpApprovalPolicyLabels,
  mcpStatusMeta,
  type McpNotice,
} from '../form'

export function McpServerDetail({
  server,
  stdioEnabled,
  selectedBusy,
  busy,
  operation,
  search,
  notice,
  scrollPositions,
  onBack,
  onCloseDialog,
  onSearchChange,
  onTest,
  onReconnect,
  onToggleEnabled,
  onToggleTool,
  onEdit,
}: {
  server: McpServerView
  stdioEnabled: boolean
  selectedBusy: boolean
  busy: boolean
  operation: 'test' | 'reconnect' | 'toggle' | 'tool-toggle' | 'delete' | null
  search: string
  notice: McpNotice | null
  scrollPositions: ScrollPositions
  onBack: () => void
  onCloseDialog: () => void
  onSearchChange: (value: string) => void
  onTest: () => void
  onReconnect: () => void
  onToggleEnabled: (nextEnabled: boolean) => void
  onToggleTool: (toolName: string, nextEnabled: boolean) => void
  onEdit: () => void
}) {
  const scroll = useScrollMemory<HTMLDivElement>(scrollPositions, `mcp-tools:${server.id}`)

  const stdioBlocked = server.transport.type === 'stdio' && !stdioEnabled
  const status = mcpStatusMeta[server.status]
  const disabledSet = new Set(server.disabledTools)
  const tools = server.tools
  const listed = tools.filter((tool) =>
    matchesMcpQuery(search, tool.name, tool.title, tool.description),
  )
  const secretKeys =
    server.transport.type === 'http' ? server.transport.headerNames : server.transport.envKeys
  const target = formatMcpTransportTarget(server)

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-server-id={server.id}
      aria-label="MCP 服务器详情"
    >
      <PaneHeader
        backLabel="MCP"
        backAriaLabel="返回 MCP 服务器列表"
        onBack={onBack}
        title={server.name}
        onClose={onCloseDialog}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || selectedBusy || stdioBlocked}
              aria-busy={operation === 'test'}
              onClick={onTest}
            >
              <Zap aria-hidden="true" />
              <BusyLabel busy={operation === 'test'} idle="测试连接" pending="测试中…" />
            </Button>
            {server.enabled ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || selectedBusy || stdioBlocked}
                aria-busy={operation === 'reconnect'}
                onClick={onReconnect}
              >
                <RefreshCw aria-hidden="true" />
                <BusyLabel busy={operation === 'reconnect'} idle="重连" pending="重连中…" />
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={busy || selectedBusy} onClick={onEdit}>
              配置
            </Button>
          </>
        }
      />

      <PaneColumn>
        {selectedBusy ? (
          <InlineBanner kind="info">
            该 MCP 服务器正在被当前任务使用，停止任务后可编辑配置、重连、停用或删除。
          </InlineBanner>
        ) : null}

        {stdioBlocked ? (
          <InlineBanner kind="warn">
            当前服务已禁用本地 Stdio MCP，无法测试或连接此服务器。
          </InlineBanner>
        ) : null}

        {server.enabled && server.lastError ? (
          <InlineBanner kind="warn" role="alert">
            最近连接异常：{server.lastError}
          </InlineBanner>
        ) : null}

        <DetailToolbar>
          <div className="grid gap-2 rounded-lg border border-border bg-card px-3.5 py-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant="secondary" className="font-mono">
                {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
              </Badge>
              <span
                className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                title={target}
              >
                {target}
              </span>
              <Label className="shrink-0 text-xs text-foreground">
                <span>{server.enabled ? '已启用' : '已停用'}</span>
                <Switch
                  checked={server.enabled}
                  aria-label={server.enabled ? '停用此 MCP 服务器' : '启用此 MCP 服务器'}
                  disabled={busy || selectedBusy}
                  onCheckedChange={onToggleEnabled}
                />
              </Label>
            </div>

            {server.description ? (
              <p className="text-xs text-muted-foreground">{server.description}</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">状态：{status.label}</Badge>
              <StatusBadge tone={server.approvalPolicy === 'auto' ? 'warning' : 'neutral'}>
                审批：{mcpApprovalPolicyLabels[server.approvalPolicy]}
              </StatusBadge>
              <Badge variant="secondary">超时：{server.timeoutSeconds}s</Badge>
              {server.transport.type === 'stdio' && server.transport.cwd ? (
                <Badge variant="secondary" title={server.transport.cwd}>
                  目录：{server.transport.cwd}
                </Badge>
              ) : null}
              {secretKeys.length > 0 ? (
                <Badge variant="secondary" title={secretKeys.join(', ')}>
                  {server.transport.type === 'http'
                    ? `请求头：${secretKeys.join(', ')}`
                    : `环境变量：${secretKeys.join(', ')}`}
                </Badge>
              ) : null}
            </div>
          </div>

          {tools.length > 0 ? (
            <SearchField
              compact
              aria-label="搜索 MCP 工具"
              placeholder="过滤工具名称或说明"
              clearLabel="清除工具搜索"
              value={search}
              onClear={() => onSearchChange('')}
              onChange={(event) => onSearchChange(event.currentTarget.value)}
            />
          ) : null}
        </DetailToolbar>

        <CatalogScroll id="setting-mcp-tools" tabIndex={-1} {...scroll}>
          {tools.length === 0 ? (
            <EmptyState
              variant="pane"
              icon={<Plug aria-hidden="true" />}
              title="暂无已缓存工具"
              hint="点击右上角「测试连接」以连接该服务器并拉取可用工具目录。"
            />
          ) : listed.length ? (
            <ItemGroup className="gap-0" aria-label="MCP 工具目录">
              {listed.map((tool, index) => {
                const enabled = !disabledSet.has(tool.name)
                const isReadOnly = Boolean(
                  tool.annotations?.readOnlyHint && !tool.annotations.destructiveHint,
                )
                return (
                  <Fragment key={tool.name}>
                    {index > 0 ? (
                      <ItemSeparator className="mx-2.5 my-0 data-horizontal:w-auto" />
                    ) : null}
                    <Item
                      role="listitem"
                      size="xs"
                      className="group min-h-12 flex-nowrap items-start justify-between gap-3 rounded-md px-2.5 py-2 text-foreground hover:bg-accent"
                      data-disabled={!enabled || undefined}
                    >
                      <ItemContent className="min-w-0 gap-0.5 group-data-[disabled=true]:opacity-60">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="min-w-0 truncate font-mono text-xs font-medium text-foreground"
                            title={tool.name}
                          >
                            {tool.name}
                          </span>
                          {tool.title && tool.title !== tool.name ? (
                            <span className="text-xs text-muted-foreground">{tool.title}</span>
                          ) : null}
                          {isReadOnly ? <StatusBadge tone="active">只读</StatusBadge> : null}
                          {tool.annotations?.destructiveHint ? (
                            <Badge variant="destructive">破坏性</Badge>
                          ) : null}
                          {tool.annotations?.idempotentHint ? (
                            <Badge variant="secondary">幂等</Badge>
                          ) : null}
                        </div>
                        {tool.description ? (
                          <ItemDescription
                            className="text-xs leading-[1.45] wrap-anywhere"
                            title={tool.description}
                          >
                            {tool.description}
                          </ItemDescription>
                        ) : null}
                      </ItemContent>
                      <ItemActions className="shrink-0">
                        <Switch
                          className="mt-0.5"
                          checked={enabled}
                          aria-label={`${enabled ? '禁用' : '启用'}工具 ${tool.name}`}
                          disabled={busy || selectedBusy}
                          onCheckedChange={(next) => onToggleTool(tool.name, next)}
                        />
                      </ItemActions>
                    </Item>
                  </Fragment>
                )
              })}
            </ItemGroup>
          ) : (
            <EmptyState variant="inline" title="没有匹配的工具" />
          )}
        </CatalogScroll>

        {notice ? (
          <DetailStatus>
            <InlineStatus kind={notice.kind}>{notice.text}</InlineStatus>
          </DetailStatus>
        ) : null}
      </PaneColumn>
    </section>
  )
}
