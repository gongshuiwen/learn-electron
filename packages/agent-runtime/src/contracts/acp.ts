import type { AgentEngine, SessionOption, SessionOptionChoice } from './engine.ts'

export const ACP_PRESET_KINDS = ['agy', 'codex', 'custom'] as const
export type AcpPresetKind = (typeof ACP_PRESET_KINDS)[number]

export const ACP_AGENT_STATUSES = ['idle', 'connected', 'error', 'disabled'] as const
export type AcpAgentStatus = (typeof ACP_AGENT_STATUSES)[number]

export const DEFAULT_ACP_TIMEOUT_MS = 30_000
export const MIN_ACP_TIMEOUT_MS = 5_000
export const MAX_ACP_TIMEOUT_MS = 600_000
export const MAX_ACP_TOOL_INPUT_PREVIEW_BYTES = 4_096

export function isAcpPresetKind(value: unknown): value is AcpPresetKind {
  return typeof value === 'string' && ACP_PRESET_KINDS.includes(value as AcpPresetKind)
}

export interface AcpProfileRuntimeConfig {
  id: string
  name: string
  preset: AcpPresetKind
  enabled: boolean
  command: string
  args: string[]
  env?: Record<string, string>
  timeoutMs: number
}

export interface AcpPermissionOption {
  optionId: string
  name: string
  kind?: string
}

export type AcpConfigOptionChoice = SessionOptionChoice

export type AcpConfigOption = SessionOption

export interface AcpMcpCapabilities {
  stdio: boolean
  http: boolean
}

export type AcpMcpServerSpec =
  | {
      name: string
      transport: {
        type: 'stdio'
        command: string
        args: string[]
        env?: Record<string, string>
      }
    }
  | {
      name: string
      transport: {
        type: 'http'
        url: string
        headers?: Record<string, string>
      }
    }

export interface AcpAgentCapabilities {
  protocolVersion: number
  loadSession: boolean
  supportsImages: boolean
  supportsCloseSession?: boolean
  mcpCapabilities?: AcpMcpCapabilities
  agentName?: string
  agentVersion?: string
  configOptions?: AcpConfigOption[]
}

export interface AcpProfileStateSnapshot {
  status: AcpAgentStatus
  capabilities?: AcpAgentCapabilities
  lastError?: string
}

export interface AcpToolStepMeta {
  profileId: string
  profileName: string
  toolName: string
  title: string
  kind?: string
  locations?: string[]
  inputPreview?: string
  inputTruncated?: boolean
}

export type AcpErrorCode =
  | 'acp_spawn_failed'
  | 'acp_timeout'
  | 'acp_protocol_error'
  | 'acp_auth_required'
  | 'acp_session_unavailable'
  | 'acp_process_exited'
  | 'acp_attachment_unsupported'
  | 'acp_profile_unavailable'

export class AcpRuntimeError extends Error {
  readonly code: AcpErrorCode

  constructor(code: AcpErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AcpRuntimeError'
    this.code = code
  }
}

export interface AcpProfileResolver {
  resolveProfile(profileId: string): AcpProfileRuntimeConfig | undefined
  cachedConfigOptions?(profileId: string): AcpConfigOption[] | undefined
}

export interface AcpManagerOptions {
  onProfileConfigOptions?: (profileId: string, options: AcpConfigOption[]) => void
}

export interface AcpManager {
  createEngine(resolver: AcpProfileResolver): AgentEngine
  testProfile(
    config: AcpProfileRuntimeConfig,
    cwd: string,
    signal?: AbortSignal,
  ): Promise<AcpAgentCapabilities>
  disconnectProfile(profileId: string): Promise<void>
  snapshot(profileId: string): AcpProfileStateSnapshot | undefined
  close(): Promise<void>
}
