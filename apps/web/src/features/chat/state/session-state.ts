import type {
  AcpAgentView,
  AcpConfigOption,
  Conversation,
  ConversationSnapshot,
  ModelStatus,
  ServiceMeta,
  SessionView,
} from '@/api'
import {
  acpProfileIdFromAgentId,
  BUILTIN_PI_AGENT_ID,
  isAcpAgentId,
  normalizeAgentId,
  type AgentId,
} from '@/lib'

export const emptySessionOptions: readonly AcpConfigOption[] = []

export function overlaySessionOptions(
  base: readonly AcpConfigOption[] | undefined,
  overrides: Record<string, string> | undefined,
): readonly AcpConfigOption[] {
  if (!base?.length) return emptySessionOptions
  if (!overrides) return base
  return base.map((option) => {
    const override = overrides[option.id]
    if (!override || !option.options.some((choice) => choice.value === override)) return option
    return { ...option, currentValue: override }
  })
}

export interface ResolveSessionStateInput {
  selectedId: string | null
  selectedConversation?: Conversation | undefined
  snapshot: ConversationSnapshot | null
  meta: ServiceMeta | null
  model: ModelStatus | null
  hasAgent: boolean
  draftAgentId: AgentId
  draftSessionOptions?: Record<string, string> | undefined
  acpEnabled: boolean
  acpProfiles: readonly AcpAgentView[]
  acpLoaded: boolean
  mcpEnabled: boolean
  mcpStdioEnabled: boolean
}

function buildFallbackPiSession({
  model,
  mcpEnabled,
  hasProjectAgent,
}: {
  model: ModelStatus | null
  mcpEnabled: boolean
  hasProjectAgent: boolean
}): SessionView {
  const ready = Boolean(model?.configured)
  return {
    agent: {
      id: BUILTIN_PI_AGENT_ID,
      kind: 'pi',
      label: '内置 Pi',
    },
    ready,
    ...(ready
      ? {}
      : {
          ...(model?.reason ? { unavailableReason: model.reason } : {}),
          recoveryTarget: 'models' as const,
        }),
    capabilities: {
      approvalModel: 'workspace_tiers',
      supportsImages: Boolean(model?.supportsImages),
      supportsMcp: mcpEnabled,
      supportsMcpHttp: mcpEnabled,
      supportsRegenerate: !hasProjectAgent,
    },
  }
}

function buildFallbackAcpSession({
  agentId,
  overrides,
  acpEnabled,
  acpProfiles,
  acpLoaded,
  mcpEnabled,
  mcpStdioEnabled,
}: {
  agentId: AgentId
  overrides?: Record<string, string> | undefined
  acpEnabled: boolean
  acpProfiles: readonly AcpAgentView[]
  acpLoaded: boolean
  mcpEnabled: boolean
  mcpStdioEnabled: boolean
}): SessionView {
  const profileId = acpProfileIdFromAgentId(agentId) ?? agentId
  const profile = acpProfiles.find((item) => item.id === profileId)
  const ready = Boolean(acpEnabled && profile?.enabled)
  const unavailable = !acpEnabled || (acpLoaded && !profile?.enabled)
  const supportsMcpHttp = Boolean(mcpEnabled && profile?.supportsMcpHttp)
  const supportsMcp = Boolean(mcpEnabled && (mcpStdioEnabled || profile?.supportsMcpHttp))
  const options = overlaySessionOptions(profile?.configOptions, overrides)

  return {
    agent: {
      id: agentId,
      kind: 'acp',
      label: profile?.name ?? profileId,
      ...(profile?.preset ? { preset: profile.preset } : {}),
    },
    ready,
    ...(unavailable
      ? {
          unavailableReason: acpEnabled ? 'acp_profile_unavailable' : 'acp_disabled',
          recoveryTarget: 'acp' as const,
        }
      : {}),
    capabilities: {
      approvalModel: 'approval_gate',
      supportsImages: Boolean(profile?.supportsImages),
      supportsMcp,
      supportsMcpHttp,
      supportsRegenerate: false,
    },
    ...(options.length ? { options: [...options] } : {}),
  }
}

export function resolveSessionState({
  selectedId,
  selectedConversation,
  snapshot,
  meta,
  model,
  hasAgent,
  draftAgentId,
  draftSessionOptions,
  acpEnabled,
  acpProfiles,
  acpLoaded,
  mcpEnabled,
  mcpStdioEnabled,
}: ResolveSessionStateInput): SessionView {
  if (selectedId && snapshot?.session) {
    if (snapshot.session.agent.kind === 'acp' && !snapshot.session.options?.length) {
      const profileId = acpProfileIdFromAgentId(snapshot.session.agent.id)
      const profile = profileId ? acpProfiles.find((item) => item.id === profileId) : undefined
      const fallbackOptions = overlaySessionOptions(
        profile?.configOptions,
        snapshot.conversation.sessionOptions,
      )
      if (fallbackOptions.length) {
        return { ...snapshot.session, options: [...fallbackOptions] }
      }
    }
    return snapshot.session
  }

  const conversation = selectedId ? (snapshot?.conversation ?? selectedConversation) : undefined
  const agentId = selectedId
    ? normalizeAgentId(conversation?.agentId)
    : hasAgent
      ? draftAgentId
      : BUILTIN_PI_AGENT_ID

  if (isAcpAgentId(agentId)) {
    return buildFallbackAcpSession({
      agentId,
      overrides: selectedId ? conversation?.sessionOptions : draftSessionOptions,
      acpEnabled,
      acpProfiles,
      acpLoaded,
      mcpEnabled,
      mcpStdioEnabled,
    })
  }

  return buildFallbackPiSession({
    model: selectedId ? (snapshot?.model ?? meta) : model,
    mcpEnabled,
    hasProjectAgent: selectedId ? Boolean(conversation?.agent) : hasAgent,
  })
}
