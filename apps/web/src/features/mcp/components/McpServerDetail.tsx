import { useRef } from 'react'
import { Plug, RefreshCw, Zap } from 'lucide-react'
import type { McpServerView } from '@/api'
import {
  BusyLabel,
  Button,
  EmptyState,
  InlineBanner,
  InlineStatus,
  PaneHeader,
  SearchField,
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
  const searchInput = useRef<HTMLInputElement>(null)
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
    <section className="ui-pane-column" data-server-id={server.id} aria-label="MCP 服务器详情">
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

      <div className="ui-pane-column">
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

        <div className="ui-detail-toolbar">
          <div className="mcp-detail-summary">
            <div className="mcp-detail-row">
              <span className="mcp-transport-badge">
                {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
              </span>
              <span className="mcp-detail-target" title={target}>
                {target}
              </span>
              <label className="mcp-detail-toggle">
                <span>{server.enabled ? '已启用' : '已停用'}</span>
                <Switch
                  checked={server.enabled}
                  aria-label={server.enabled ? '停用此 MCP 服务器' : '启用此 MCP 服务器'}
                  disabled={busy || selectedBusy}
                  onCheckedChange={onToggleEnabled}
                />
              </label>
            </div>

            {server.description ? <p className="text-xs text-muted">{server.description}</p> : null}

            <div className="mcp-detail-chips">
              <span className="mcp-detail-chip">状态：{status.label}</span>
              <span
                className="mcp-detail-chip"
                data-tone={server.approvalPolicy === 'auto' ? 'warning' : undefined}
              >
                审批：{mcpApprovalPolicyLabels[server.approvalPolicy]}
              </span>
              <span className="mcp-detail-chip">超时：{server.timeoutSeconds}s</span>
              {server.transport.type === 'stdio' && server.transport.cwd ? (
                <span className="mcp-detail-chip" title={server.transport.cwd}>
                  目录：{server.transport.cwd}
                </span>
              ) : null}
              {secretKeys.length > 0 ? (
                <span className="mcp-detail-chip" title={secretKeys.join(', ')}>
                  {server.transport.type === 'http'
                    ? `请求头：${secretKeys.join(', ')}`
                    : `环境变量：${secretKeys.join(', ')}`}
                </span>
              ) : null}
            </div>
          </div>

          {tools.length > 0 ? (
            <SearchField
              ref={searchInput}
              className="ui-compact-search"
              aria-label="搜索 MCP 工具"
              placeholder="过滤工具名称或说明"
              clearLabel="清除工具搜索"
              value={search}
              onClear={
                search
                  ? () => {
                      onSearchChange('')
                      searchInput.current?.focus()
                    }
                  : undefined
              }
              onChange={(event) => onSearchChange(event.currentTarget.value)}
            />
          ) : null}
        </div>

        <div id="setting-mcp-tools" tabIndex={-1} className="ui-catalog-scroll" {...scroll}>
          {tools.length === 0 ? (
            <EmptyState
              variant="pane"
              icon={<Plug aria-hidden="true" />}
              title="暂无已缓存工具"
              hint="点击右上角「测试连接」以连接该服务器并拉取可用工具目录。"
            />
          ) : listed.length ? (
            <ul className="grid" aria-label="MCP 工具目录">
              {listed.map((tool) => {
                const enabled = !disabledSet.has(tool.name)
                const isReadOnly = Boolean(
                  tool.annotations?.readOnlyHint && !tool.annotations.destructiveHint,
                )
                return (
                  <li
                    key={tool.name}
                    className="mcp-tool-row"
                    data-disabled={!enabled || undefined}
                  >
                    <div className="mcp-tool-copy">
                      <div className="mcp-tool-heading">
                        <span className="mcp-tool-name" title={tool.name}>
                          {tool.name}
                        </span>
                        {tool.title && tool.title !== tool.name ? (
                          <span className="text-xs text-muted">{tool.title}</span>
                        ) : null}
                        {isReadOnly ? (
                          <span className="mcp-tool-badge" data-tone="readonly">
                            只读
                          </span>
                        ) : null}
                        {tool.annotations?.destructiveHint ? (
                          <span className="mcp-tool-badge" data-tone="danger">
                            破坏性
                          </span>
                        ) : null}
                        {tool.annotations?.idempotentHint ? (
                          <span className="mcp-tool-badge">幂等</span>
                        ) : null}
                      </div>
                      {tool.description ? (
                        <p className="mcp-tool-desc" title={tool.description}>
                          {tool.description}
                        </p>
                      ) : null}
                    </div>
                    <Switch
                      className="mcp-tool-switch"
                      checked={enabled}
                      aria-label={`${enabled ? '禁用' : '启用'}工具 ${tool.name}`}
                      disabled={busy || selectedBusy}
                      onCheckedChange={(next) => onToggleTool(tool.name, next)}
                    />
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState variant="inline" title="没有匹配的工具" />
          )}
        </div>

        {notice ? (
          <div className="ui-detail-status">
            <InlineStatus kind={notice.kind}>{notice.text}</InlineStatus>
          </div>
        ) : null}
      </div>
    </section>
  )
}
