export const BUILTIN_PI_AGENT_ID = 'builtin:pi' as const

export type BuiltinAgentId = typeof BUILTIN_PI_AGENT_ID
export type AcpAgentId = `acp:${string}`
export type AgentId = BuiltinAgentId | AcpAgentId

const AGENT_ID_PATTERN = /^(?:builtin:pi|acp:[A-Za-z0-9_-]{1,128})$/

export function toAcpAgentId(profileId: string): AcpAgentId {
  return `acp:${profileId}`
}

export function isValidAgentId(value: unknown): value is AgentId {
  return typeof value === 'string' && AGENT_ID_PATTERN.test(value)
}

export function isAcpAgentId(agentId: string | null | undefined): agentId is AcpAgentId {
  return typeof agentId === 'string' && agentId.startsWith('acp:') && AGENT_ID_PATTERN.test(agentId)
}

export function acpProfileIdFromAgentId(agentId: string | null | undefined): string | undefined {
  return isAcpAgentId(agentId) ? agentId.slice(4) : undefined
}

export function normalizeAgentId(value: string | null | undefined): AgentId {
  return isValidAgentId(value) ? value : BUILTIN_PI_AGENT_ID
}
