import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plug } from 'lucide-react'
import { useGetMcpServers, type McpServerView } from '@/api'
import { useComposerPopover, useDismissableLayer } from '@/components'
import { countEnabledTools, mcpStatusMeta, sameIdList } from '../form'

type McpPickerProps = {
  selectedIds: readonly string[]
  projectDefaultIds?: readonly string[] | undefined
  disabled: boolean
  disabledReason?: string | undefined
  settingsHref: string
  placement?: 'up' | 'down'
  onChange: (nextIds: string[]) => void | Promise<unknown>
}

export function McpPicker(props: McpPickerProps) {
  const { selectedIds, disabled, disabledReason } = props
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const mcpQuery = useGetMcpServers({ query: { enabled: open || selectedIds.length > 0 } })
  const servers = mcpQuery.data?.servers

  const effectiveCount = servers
    ? selectedIds.filter((id) => servers.some((server) => server.id === id)).length
    : selectedIds.length

  const close = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const label = effectiveCount > 0 ? `MCP（已选 ${effectiveCount} 个服务器）` : 'MCP 服务器'
  const title = disabled && disabledReason ? `${label} · ${disabledReason}` : label

  return (
    <div className="mcp-picker">
      <button
        ref={triggerRef}
        type="button"
        className="mcp-trigger"
        data-open={open || undefined}
        data-active={effectiveCount > 0 || undefined}
        aria-label={label}
        aria-description={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        title={title}
        onClick={() => {
          if (disabled && !open) return
          setOpen((previous) => !previous)
        }}
      >
        <Plug className="mcp-trigger-icon" aria-hidden="true" />
        <span className="mcp-trigger-label">MCP</span>
        {effectiveCount > 0 ? <span className="mcp-trigger-count">{effectiveCount}</span> : null}
        <ChevronDown className="mcp-trigger-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <McpMenu
          {...props}
          servers={servers ?? []}
          isPending={mcpQuery.isPending}
          isError={mcpQuery.isError}
          triggerRef={triggerRef}
          onClose={close}
        />
      ) : null}
    </div>
  )
}

function McpMenu({
  selectedIds,
  projectDefaultIds,
  disabled,
  settingsHref,
  placement = 'up',
  servers,
  isPending,
  isError,
  triggerRef,
  onChange,
  onClose,
}: McpPickerProps & {
  servers: readonly McpServerView[]
  isPending: boolean
  isError: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: (restoreFocus?: boolean) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const selectedSet = new Set(selectedIds)
  const canRestoreProjectDefault =
    projectDefaultIds !== undefined && !sameIdList(selectedIds, projectDefaultIds)

  const { style: panelStyle, placement: resolvedPlacement } = useComposerPopover({
    triggerRef,
    placement,
    align: 'start',
    width: 304,
    minSpaceDown: 220,
    minSpaceUp: 200,
    minHeight: 140,
    maxHeight: 380,
  })

  useLayoutEffect(() => {
    const firstInput = panelRef.current?.querySelector<HTMLElement>(
      'input:not(:disabled), a[href], button:not(:disabled)',
    )
    ;(firstInput ?? panelRef.current)?.focus({ preventScroll: true })
  }, [isPending])

  const { onBlur: onPanelBlur } = useDismissableLayer({
    open: true,
    refs: [panelRef, triggerRef],
    onDismiss: (reason) => onClose(reason === 'escape'),
  })

  function toggle(serverId: string, checked: boolean) {
    if (disabled) return
    const next = checked
      ? [...selectedIds.filter((id) => id !== serverId), serverId]
      : selectedIds.filter((id) => id !== serverId)
    void onChange(next)
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="本会话 MCP 服务器"
      className="details-menu-panel mcp-picker-panel"
      style={panelStyle}
      data-placement={resolvedPlacement}
      tabIndex={-1}
      onBlur={onPanelBlur}
    >
      <div className="mcp-picker-header">
        <span className="mcp-picker-heading">本会话 MCP</span>
        <a className="mcp-picker-manage" href={settingsHref} onClick={() => onClose(false)}>
          管理
        </a>
      </div>

      {isPending ? (
        <p className="mcp-picker-empty" role="status">
          正在读取 MCP 服务器…
        </p>
      ) : isError ? (
        <p className="mcp-picker-empty" role="alert">
          无法读取 MCP 服务器列表
        </p>
      ) : servers.length === 0 ? (
        <div className="mcp-picker-empty">
          <span>尚未配置 MCP 服务器</span>
          <a
            className="mcp-picker-manage"
            href={`${settingsHref}?add=1`}
            onClick={() => onClose(false)}
          >
            前往设置添加 MCP
          </a>
        </div>
      ) : (
        <>
          <div className="mcp-picker-options" role="group" aria-label="选择本会话启用的 MCP 服务器">
            {servers.map((server) => {
              const checked = selectedSet.has(server.id)
              const status = mcpStatusMeta[server.status]
              const enabledToolCount = countEnabledTools(server)
              const metaParts = [server.transport.type === 'stdio' ? 'Stdio' : 'HTTP']
              if (!server.enabled) metaParts.push('已停用')
              else if (server.tools.length > 0) metaParts.push(`${enabledToolCount} 个工具`)
              else metaParts.push(status.label)

              return (
                <label
                  key={server.id}
                  className="mcp-picker-option"
                  data-checked={checked || undefined}
                  data-disabled={!server.enabled || undefined}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled || (!server.enabled && !checked)}
                    onChange={(event) => toggle(server.id, event.target.checked)}
                  />
                  <span
                    className="source-status-dot mcp-status-dot"
                    data-kind={status.kind}
                    aria-hidden="true"
                  />
                  <span className="mcp-picker-copy">
                    <span className="mcp-picker-name" title={server.name}>
                      {server.name}
                    </span>
                    <span className="mcp-picker-meta">{metaParts.join(' · ')}</span>
                  </span>
                </label>
              )
            })}
          </div>

          <div className="mcp-picker-footer">
            <span>已选 {selectedIds.length} 项</span>
            <div className="mcp-picker-footer-actions">
              {canRestoreProjectDefault ? (
                <button
                  type="button"
                  className="mcp-picker-footer-btn"
                  disabled={disabled}
                  onClick={() => void onChange([...projectDefaultIds])}
                >
                  恢复项目默认
                </button>
              ) : null}
              {selectedIds.length > 0 ? (
                <button
                  type="button"
                  className="mcp-picker-footer-btn"
                  disabled={disabled}
                  onClick={() => void onChange([])}
                >
                  清空
                </button>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>,
    document.body,
  )
}
