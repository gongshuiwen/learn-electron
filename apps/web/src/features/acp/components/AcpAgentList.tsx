import { ChevronRight, Plus, Zap } from 'lucide-react'
import type { AcpAgentView, AcpPresetKind } from '@/api'
import {
  Badge,
  BusyLabel,
  Button,
  CollectionHeader,
  CollectionSection,
  EmptyState,
  Item,
  ItemActions,
  ItemGroup,
  SidebarAcpIcon,
  StatusDot,
  Switch,
} from '@/components'
import { cn } from '@/lib'
import { acpPresetMeta, acpStatusMeta, formatAcpCapabilities, formatAcpCommand } from '../form'

export function AcpAgentList({
  profiles,
  hasState,
  loadError,
  activeProfileId,
  testingProfileId,
  busy,
  onAdd,
  onEdit,
  onTest,
  onToggleEnabled,
}: {
  profiles: readonly AcpAgentView[]
  hasState: boolean
  loadError: boolean
  activeProfileId?: string | undefined
  testingProfileId?: string | undefined
  busy: boolean
  onAdd: (preset?: AcpPresetKind) => void
  onEdit: (profileId: string) => void
  onTest: (profile: AcpAgentView) => void
  onToggleEnabled: (profile: AcpAgentView, nextEnabled: boolean) => void
}) {
  return (
    <CollectionSection id="setting-acp-directory" tabIndex={-1} aria-label="ACP 代理">
      <CollectionHeader
        title="ACP 代理"
        count={hasState ? profiles.length : undefined}
        countLabel={`${profiles.length} 个代理`}
        action={
          <Button
            id="setting-add-acp"
            type="button"
            variant="ghost"
            size="sm"
            className="text-primary-text"
            disabled={busy || !hasState}
            onClick={() => onAdd()}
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
          title={loadError ? '无法读取 ACP 代理列表。' : '正在读取 ACP 代理…'}
        />
      ) : profiles.length === 0 ? (
        <EmptyState
          variant="box"
          icon={<SidebarAcpIcon />}
          title="还没有 ACP 代理"
          hint="接入本地 Antigravity (agy)、OpenAI Codex 或自定义 ACP v1 代理，即可在项目会话中直接对话与审批操作。"
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => onAdd('agy')}>
                <Plus aria-hidden="true" />
                添加 Antigravity (agy)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => onAdd('codex')}
              >
                添加 OpenAI Codex
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onAdd('custom')}
              >
                自定义代理
              </Button>
            </div>
          }
        />
      ) : (
        <ItemGroup className="gap-0 overflow-hidden rounded-xl border border-border bg-card">
          {profiles.map((profile) => {
            const running = activeProfileId === profile.id
            const testing = testingProfileId === profile.id
            const status = acpStatusMeta[profile.status]
            const statusKind = running ? 'running' : testing ? 'pending' : status.kind
            const statusLabel = running ? '运行中' : testing ? '测试中' : status.label
            const presetMeta = acpPresetMeta[profile.preset]
            const commandText = formatAcpCommand(profile)
            const capabilities = formatAcpCapabilities(profile)
            const hasError =
              profile.enabled && profile.status === 'error' && Boolean(profile.lastError)
            const subtitle = hasError
              ? (profile.lastError ?? commandText)
              : capabilities
                ? `${capabilities} · ${commandText}`
                : commandText

            return (
              <Item
                key={profile.id}
                role="listitem"
                id={`acp-row-${profile.id}`}
                data-agent-id={profile.id}
                className="min-h-13 flex-nowrap gap-2 rounded-none border-0 border-b border-border px-3 py-2 last:border-b-0 hover:bg-accent"
              >
                <button
                  type="button"
                  className="grid min-w-0 flex-1 gap-0.5 text-start"
                  aria-label={`编辑 ${profile.name}`}
                  aria-description={commandText}
                  disabled={busy}
                  onClick={() => onEdit(profile.id)}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <StatusDot kind={statusKind} />
                    <span
                      className="min-w-0 truncate text-sm font-medium text-foreground"
                      title={profile.name}
                    >
                      {profile.name}
                    </span>
                    <Badge variant="secondary" className="shrink-0 font-mono">
                      {presetMeta.shortLabel}
                    </Badge>
                    <span
                      className={cn(
                        'ms-auto shrink-0 truncate pe-1 text-xs tabular-nums',
                        statusKind === 'warn'
                          ? 'text-warning-text'
                          : statusKind === 'running' || statusKind === 'pending'
                            ? 'text-primary-text'
                            : 'text-muted-foreground',
                      )}
                      data-kind={statusKind}
                    >
                      {statusLabel}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'min-w-0 truncate ps-4 text-xs leading-4',
                      hasError ? 'text-warning-text' : 'font-mono text-muted-foreground',
                    )}
                    title={subtitle}
                  >
                    {subtitle}
                  </span>
                </button>
                <ItemActions className="shrink-0 gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground enabled:hover:text-foreground"
                    disabled={busy || running}
                    aria-label={`测试 ${profile.name}`}
                    aria-busy={testing || undefined}
                    title={running ? '活动任务使用中，暂不可测试' : '测试 ACP 握手与协议能力'}
                    onClick={() => onTest(profile)}
                  >
                    <Zap className="size-3.5" aria-hidden="true" />
                    <BusyLabel busy={testing} idle="测试" pending="测试中…" />
                  </Button>
                  <Switch
                    checked={profile.enabled}
                    aria-label={`${profile.enabled ? '停用' : '启用'} ${profile.name}`}
                    title={
                      running
                        ? '活动任务使用中，暂不可切换'
                        : profile.enabled
                          ? '点击停用'
                          : '点击启用'
                    }
                    disabled={busy || running}
                    onCheckedChange={(next) => onToggleEnabled(profile, next)}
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
