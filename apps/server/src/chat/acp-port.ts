import type { AcpPresetKind } from '@ashore/agent-runtime'

export interface AcpProfileSummary {
  id: string
  name: string
  preset: AcpPresetKind
  enabled: boolean
}

export interface AcpProfileCapabilitiesSummary {
  supportsImages: boolean
  supportsLoadSession: boolean
  supportsMcpHttp: boolean
}

/** Static read-only port for ChatService to validate ACP profiles without runtime coupling. */
export interface AcpAgentProvider {
  isEnabled(): boolean
  assertProfileUsable(profileId: string): AcpProfileSummary
  profileSummary(profileId: string): AcpProfileSummary | undefined
  cachedCapabilities(profileId: string): AcpProfileCapabilitiesSummary | undefined
}
