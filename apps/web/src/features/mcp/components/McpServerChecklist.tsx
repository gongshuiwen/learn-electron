import { useGetMcpServers, type McpServerView } from '@/api'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
  FieldTitle,
  Label,
  SettingRows,
  StatusDot,
  type StatusDotKind,
} from '@/components'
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
    <FieldSet className="min-w-0 gap-2" disabled={disabled}>
      <div className="flex items-center justify-between gap-2">
        <FieldLegend
          variant="label"
          className="mb-0 text-xs leading-4 font-semibold text-muted-foreground"
        >
          默认 MCP 服务器
        </FieldLegend>
        <div className="inline-flex shrink-0 items-center gap-2">
          {servers.length > 0 ? (
            <span className="text-xs leading-4 text-muted-foreground tabular-nums">
              已选 {selectedInCatalog} / {servers.length}
            </span>
          ) : null}
          {onOpenSettings ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-primary-text"
              disabled={disabled}
              onClick={onOpenSettings}
            >
              管理 MCP
            </Button>
          ) : null}
        </div>
      </div>

      {mcpQuery.isPending ? (
        <p className="text-xs leading-4 text-muted-foreground" role="status">
          正在读取 MCP 服务器…
        </p>
      ) : mcpQuery.isError ? (
        <p className="text-xs leading-4 text-muted-foreground" role="alert">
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
              <Button variant="outline" size="sm" disabled={disabled} onClick={onOpenSettings}>
                前往配置
              </Button>
            ) : null
          }
        />
      ) : (
        <SettingRows>
          <FieldGroup className="gap-0 divide-y divide-border">
            {servers.map((server) => {
              const checked = selectedSet.has(server.id)
              const hint = server.description?.trim() || formatMcpTransportTarget(server)
              return (
                <Label
                  key={server.id}
                  className="flex min-h-12 w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-sm font-normal text-foreground transition-colors duration-100 hover:bg-accent data-[disabled=true]:text-muted-foreground"
                  data-disabled={!server.enabled || undefined}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled || (!server.enabled && !checked)}
                    onCheckedChange={(next) => toggle(server.id, next)}
                  />
                  <StatusDot kind={statusDotKind(server)} />
                  <FieldContent className="min-w-0 gap-0.5">
                    <FieldTitle className="w-full min-w-0">
                      <span className="min-w-0 truncate" title={server.name}>
                        {server.name}
                      </span>
                    </FieldTitle>
                    {hint ? (
                      <FieldDescription className="truncate text-xs leading-4" title={hint}>
                        {hint}
                      </FieldDescription>
                    ) : null}
                  </FieldContent>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="secondary" className="font-mono">
                      {server.transport.type === 'stdio' ? 'Stdio' : 'HTTP'}
                    </Badge>
                    <span className="min-w-[44px] shrink-0 text-end text-xs text-muted-foreground tabular-nums">
                      {!server.enabled
                        ? '已停用'
                        : server.tools.length > 0
                          ? `${countEnabledTools(server)} 工具`
                          : ''}
                    </span>
                  </span>
                </Label>
              )
            })}
          </FieldGroup>
        </SettingRows>
      )}
      <FieldDescription className="text-xs leading-4">
        新建该项目对话时默认勾选，不影响已有对话。
      </FieldDescription>
    </FieldSet>
  )
}
