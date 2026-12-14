import { ChevronRight, History, Image, Network, Plus, Zap } from 'lucide-react'
import type { AcpAgentView, AcpPresetKind } from '@/api'
import {
  Badge,
  Button,
  CollectionHeader,
  CollectionSection,
  EmptyState,
  Item,
  ItemActions,
  ItemGroup,
  SettingRows,
  SidebarAcpIcon,
  Spinner,
  StatusDot,
  Switch,
} from '@/components'
import { cn } from '@/lib'
import { formatAcpCommand, getAcpSummary } from '../form'

const featureIcons = {
  supportsLoadSession: History,
  supportsImages: Image,
  supportsMcpHttp: Network,
}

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
        <SettingRows className="@container/acp">
          <ItemGroup className="gap-0 has-data-[size=sm]:gap-0 has-data-[size=xs]:gap-0">
            {profiles.map((profile) => {
              const running = activeProfileId === profile.id
              const testing = testingProfileId === profile.id
              const TestIcon = testing ? Spinner : Zap
              const activity = running ? 'running' : testing ? 'testing' : undefined
              const { status, preset, features, text } = getAcpSummary(profile, activity)
              const error = profile.status === 'error' && profile.lastError
              const command = formatAcpCommand(profile)
              const description = [
                error,
                profile.name !== preset.defaultName && preset.label,
                text,
                command,
              ]
                .filter(Boolean)
                .join('\n')

              return (
                <Item
                  key={profile.id}
                  role="listitem"
                  id={`acp-row-${profile.id}`}
                  data-agent-id={profile.id}
                  className="group relative isolate flex-nowrap gap-3 rounded-none border-0 border-b border-border px-4 py-3 last:border-b-0 hover:bg-accent @max-md/acp:flex-wrap @max-md/acp:px-3"
                >
                  <button
                    type="button"
                    className="grid min-w-0 flex-1 gap-1 text-start after:absolute after:inset-0"
                    aria-label={`编辑 ${profile.name}`}
                    aria-description={description}
                    title={`${profile.name}\n${description}`}
                    disabled={busy}
                    onClick={() => onEdit(profile.id)}
                  >
                    <span className="flex min-w-0 items-center gap-2 leading-5">
                      <span className="min-w-0 truncate text-sm font-medium text-foreground">
                        {profile.name}
                      </span>
                      {profile.agentVersion ? (
                        <Badge variant="secondary" className="max-w-[35%] font-normal">
                          <span className="truncate">{profile.agentVersion}</span>
                        </Badge>
                      ) : null}
                    </span>
                    {error ? (
                      <span className="truncate text-xs leading-4 text-warning-text">{error}</span>
                    ) : (
                      <span className="flex min-w-0 items-center gap-2.5 text-xs leading-4 text-muted-foreground">
                        {features.map(({ key, label }) => {
                          const Icon = featureIcons[key]
                          return (
                            <span key={key} className="inline-flex shrink-0 items-center gap-1">
                              <Icon className="size-3.5" aria-hidden="true" />
                              {label}
                            </span>
                          )
                        })}
                        <span
                          className={cn(
                            'min-w-0 truncate',
                            !profile.agentName && 'font-mono',
                            features.length > 0 &&
                              'border-s border-border ps-2.5 @max-[34rem]/acp:hidden',
                          )}
                        >
                          {profile.agentName || command}
                        </span>
                      </span>
                    )}
                  </button>
                  <div className="flex shrink-0 items-center gap-4 @max-md/acp:order-last @max-md/acp:w-full @max-md/acp:justify-between">
                    <span
                      className={cn(
                        'inline-flex w-[5em] shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground',
                        status.kind === 'warn' && 'text-warning-text',
                        status.kind === 'ok' && 'text-success',
                        activity && 'text-primary-text',
                      )}
                      data-kind={status.kind}
                    >
                      <StatusDot kind={status.kind} />
                      {status.label}
                    </span>
                    <ItemActions className="relative z-(--z-base) shrink-0 gap-4">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-7 pointer-coarse:min-h-10"
                        disabled={busy || running}
                        aria-label={`测试 ${profile.name}`}
                        aria-busy={testing || undefined}
                        title={running ? '活动任务使用中，暂不可测试' : '测试 ACP 握手与协议能力'}
                        onClick={() => onTest(profile)}
                      >
                        <TestIcon
                          className="size-3.5 motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                        测试
                      </Button>
                      <Switch
                        size="sm"
                        className="after:-inset-x-1.5"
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
                    </ItemActions>
                  </div>
                  <ChevronRight
                    className="pointer-events-none size-4 shrink-0 text-muted-foreground transition-[transform,color] duration-150 group-hover:text-foreground motion-safe:group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Item>
              )
            })}
          </ItemGroup>
        </SettingRows>
      )}
    </CollectionSection>
  )
}
