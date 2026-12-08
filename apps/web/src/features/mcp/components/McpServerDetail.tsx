import { useRef } from 'react'
import { ChevronLeft, Plug, RefreshCw, X, Zap } from 'lucide-react'
import type { McpServerView } from '@/api'
import { Button, SearchField } from '@/components'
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
    <section className="source-detail" data-server-id={server.id} aria-label="MCP 服务器详情">
      <header className="settings-pane-header source-detail-header">
        <div className="source-breadcrumb">
          <button
            type="button"
            className="text-button source-back-btn"
            aria-label="返回 MCP 服务器列表"
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
            <span>MCP</span>
          </button>
          <span className="source-breadcrumb-sep" aria-hidden="true">
            /
          </span>
          <h1 className="settings-pane-title" title={server.name}>
            {server.name}
          </h1>
        </div>

        <div className="source-header-actions">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || selectedBusy || stdioBlocked}
            aria-busy={operation === 'test'}
            onClick={onTest}
          >
            <Zap aria-hidden="true" />
            <span className="settings-action-label">
              <span aria-hidden={operation === 'test'}>测试连接</span>
              <span aria-hidden={operation !== 'test'}>测试中…</span>
            </span>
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
              <span className="settings-action-label">
                <span aria-hidden={operation === 'reconnect'}>重连</span>
                <span aria-hidden={operation !== 'reconnect'}>重连中…</span>
              </span>
            </Button>
          ) : null}
          <Button variant="outline" size="sm" disabled={busy || selectedBusy} onClick={onEdit}>
            配置
          </Button>
          <button
            type="button"
            className="icon-button settings-pane-close"
            aria-label="关闭设置"
            title="关闭设置 (Esc)"
            onClick={onCloseDialog}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="source-detail-body">
        {selectedBusy ? (
          <p className="source-inline-banner" data-kind="info" role="status">
            该 MCP 服务器正在被当前任务使用，停止任务后可编辑配置、重连、停用或删除。
          </p>
        ) : null}

        {stdioBlocked ? (
          <p className="source-inline-banner" data-kind="warn" role="status">
            当前服务已禁用本地 Stdio MCP，无法测试或连接此服务器。
          </p>
        ) : null}

        {server.enabled && server.lastError ? (
          <p className="source-inline-banner" data-kind="warn" role="alert">
            最近连接异常：{server.lastError}
          </p>
        ) : null}

        <div className="source-toolbar">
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
                <button
                  type="button"
                  role="switch"
                  className="settings-switch"
                  aria-checked={server.enabled}
                  aria-label={server.enabled ? '停用此 MCP 服务器' : '启用此 MCP 服务器'}
                  disabled={busy || selectedBusy}
                  onClick={() => onToggleEnabled(!server.enabled)}
                >
                  <span className="settings-switch-thumb" aria-hidden="true" />
                </button>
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
              className="model-search"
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

        <div id="setting-mcp-tools" tabIndex={-1} className="model-catalog-scroll" {...scroll}>
          {tools.length === 0 ? (
            <div className="models-empty">
              <Plug aria-hidden="true" />
              <p>暂无已缓存工具</p>
              <p className="model-hint">点击右上角「测试连接」以连接该服务器并拉取可用工具目录。</p>
            </div>
          ) : listed.length ? (
            <ul className="model-rows" aria-label="MCP 工具目录">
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
                    <button
                      type="button"
                      role="switch"
                      className="settings-switch mcp-tool-switch"
                      aria-checked={enabled}
                      aria-label={`${enabled ? '禁用' : '启用'}工具 ${tool.name}`}
                      disabled={busy || selectedBusy}
                      onClick={() => onToggleTool(tool.name, !enabled)}
                    >
                      <span className="settings-switch-thumb" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="catalog-empty" role="status">
              没有匹配的工具
            </p>
          )}
        </div>

        {notice ? (
          <div className="source-detail-status">
            <p
              className="inline-status"
              data-kind={notice.kind}
              role={notice.kind === 'error' ? 'alert' : 'status'}
            >
              {notice.text}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  )
}
