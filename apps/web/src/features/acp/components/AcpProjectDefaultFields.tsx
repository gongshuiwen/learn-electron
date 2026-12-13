import { useId } from 'react'
import { Bot } from 'lucide-react'
import { useGetAcpAgents } from '@/api'
import {
  Badge,
  Button,
  EmptyState,
  FieldLegend,
  FieldSet,
  InlineBanner,
  RadioCardGroup,
  RadioCardItem,
  SidebarAcpIcon,
  StatusBadge,
  StatusDot,
} from '@/components'
import {
  acpProfileIdFromAgentId,
  BUILTIN_PI_AGENT_ID,
  isAcpAgentId,
  isValidAgentId,
  toAcpAgentId,
  type AgentId,
} from '@/lib'
import { acpPresetMeta, acpStatusMeta, formatAcpCapabilities } from '../form'

export function AcpProjectDefaultFields({
  selectedAgentId,
  disabled,
  onChange,
  onOpenSettings,
}: {
  selectedAgentId: AgentId | undefined
  disabled: boolean
  onChange: (agentId: AgentId | undefined) => void
  onOpenSettings?: (() => void) | undefined
}) {
  const headingId = useId()
  const acpQuery = useGetAcpAgents()
  const profiles = acpQuery.data?.profiles ?? []
  const selectedProfileId = acpProfileIdFromAgentId(selectedAgentId)
  const selectedProfile = selectedProfileId
    ? profiles.find((item) => item.id === selectedProfileId)
    : undefined
  const hasAcpDefault = isAcpAgentId(selectedAgentId)
  const missingSelection = Boolean(hasAcpDefault && acpQuery.isSuccess && !selectedProfile)
  const disabledSelection = Boolean(selectedProfile && !selectedProfile.enabled)
  const radioValue: AgentId = hasAcpDefault ? selectedAgentId : BUILTIN_PI_AGENT_ID

  return (
    <FieldSet
      className="m-0 min-w-0 gap-2 border-0 p-0"
      disabled={disabled}
      aria-labelledby={headingId}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <FieldLegend
          id={headingId}
          variant="label"
          className="mb-0 text-xs leading-4 text-muted-foreground"
        >
          新对话默认执行代理
        </FieldLegend>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            className="h-auto rounded-sm px-1.5 py-0.5 font-normal text-muted-foreground transition-[opacity,background-color,color] hover:text-foreground data-[visible=false]:pointer-events-none data-[visible=false]:invisible data-[visible=false]:opacity-0"
            data-visible={hasAcpDefault ? 'true' : 'false'}
            tabIndex={hasAcpDefault ? 0 : -1}
            disabled={disabled || !hasAcpDefault}
            onClick={() => onChange(undefined)}
          >
            恢复内置 Pi
          </Button>
          {onOpenSettings ? (
            <Button
              variant="ghost"
              size="xs"
              className="h-auto rounded-sm px-1.5 py-0.5 font-normal text-primary-text hover:text-primary-text"
              disabled={disabled}
              onClick={onOpenSettings}
            >
              管理 ACP 代理
            </Button>
          ) : null}
        </div>
      </div>

      {missingSelection ? (
        <InlineBanner kind="warn" flush className="text-xs">
          原默认 ACP 代理已移除，请选择其他可用代理或切回内置 Pi。
        </InlineBanner>
      ) : disabledSelection ? (
        <InlineBanner kind="warn" flush className="text-xs">
          原默认 ACP 代理「{selectedProfile?.name}」当前已停用，新建会话前请启用或切换代理。
        </InlineBanner>
      ) : null}

      <RadioCardGroup
        aria-labelledby={headingId}
        value={radioValue}
        disabled={disabled}
        onValueChange={(next) => {
          if (!isValidAgentId(next)) return
          onChange(next === BUILTIN_PI_AGENT_ID ? undefined : next)
        }}
      >
        <RadioCardItem
          value={BUILTIN_PI_AGENT_ID}
          checked={!hasAcpDefault}
          disabled={disabled}
          icon={<Bot className="size-4" aria-hidden="true" />}
          title="内置 Pi"
          description="使用 Ashore 内置模型、工作区工具与项目默认 MCP；新建对话时仍可按需切换为外部代理。"
          badges={<Badge variant="secondary">默认</Badge>}
        />

        {profiles.map((profile) => {
          const profileAgentId = toAcpAgentId(profile.id)
          const checked = selectedAgentId === profileAgentId
          const status = acpStatusMeta[profile.status]
          const presetMeta = acpPresetMeta[profile.preset]
          const caps = formatAcpCapabilities(profile)
          const description = !profile.enabled
            ? '当前已停用；请前往 ACP 代理设置启用后再设为默认。'
            : caps || `${presetMeta.label} · ${status.label}`

          return (
            <RadioCardItem
              key={profile.id}
              value={profileAgentId}
              checked={checked}
              disabled={disabled || (!profile.enabled && !checked)}
              icon={<SidebarAcpIcon className="size-4" />}
              title={profile.name}
              description={description}
              badges={
                <>
                  <Badge variant="secondary" className="font-mono">
                    {presetMeta.shortLabel}
                  </Badge>
                  {!profile.enabled ? (
                    <StatusBadge tone="neutral">已停用</StatusBadge>
                  ) : (
                    <StatusDot kind={status.kind} />
                  )}
                </>
              }
            />
          )
        })}
      </RadioCardGroup>

      {acpQuery.isSuccess && profiles.length === 0 ? (
        <EmptyState
          variant="pane"
          className="gap-2 rounded-lg border border-dashed border-border px-3 py-4"
          hint="尚未配置外部 ACP 代理，可在设置中添加 Antigravity（agy）、Codex 或自定义代理。"
          action={
            onOpenSettings ? (
              <Button variant="outline" size="xs" disabled={disabled} onClick={onOpenSettings}>
                前往添加 ACP 代理
              </Button>
            ) : undefined
          }
        />
      ) : null}

      <p className="m-0 text-xs leading-5 text-muted-foreground">
        仅影响新建该项目对话的默认选择，不影响已有历史会话；项目默认 MCP
        中兼容的服务器会直接透传给外部 ACP 代理。
      </p>
    </FieldSet>
  )
}
