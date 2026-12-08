import type { ExecutionMode } from './engine.ts'

export const MCP_APPROVAL_POLICIES = ['always', 'read_only_auto', 'auto'] as const
export type McpApprovalPolicy = (typeof MCP_APPROVAL_POLICIES)[number]
export const DEFAULT_MCP_APPROVAL_POLICY: McpApprovalPolicy = 'always'

export const MCP_SERVER_STATUSES = [
  'disabled',
  'idle',
  'connecting',
  'connected',
  'disconnected',
  'failed',
] as const
export type McpServerStatus = (typeof MCP_SERVER_STATUSES)[number]

export const MAX_MCP_TOOLS_PER_RUN = 64
export const MAX_MCP_TOOL_RESULT_BYTES = 16_384
export const MAX_MCP_TOOL_ARGS_PREVIEW_BYTES = 16_384
export const MAX_MCP_IMAGE_BYTES = 4 * 1024 * 1024
export const DEFAULT_MCP_TIMEOUT_SECONDS = 60
export const MAX_MCP_TIMEOUT_SECONDS = 300

export interface McpToolAnnotations {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export interface McpToolSummary {
  name: string
  title?: string
  description?: string
  annotations?: McpToolAnnotations
}

export interface McpToolStepMeta {
  serverId: string
  serverName: string
  toolName: string
  argsPreview?: string
  argsTruncated?: boolean
  readOnlyHint?: boolean
  destructiveHint?: boolean
}

export type McpServerTransportConfig =
  | {
      type: 'stdio'
      command: string
      args: string[]
      cwd?: string
      env: Record<string, string>
    }
  | {
      type: 'http'
      url: string
      headers: Record<string, string>
    }

export interface McpServerRuntimeConfig {
  id: string
  revision: number
  name: string
  description?: string
  enabled: boolean
  transport: McpServerTransportConfig
  timeoutSeconds: number
  approvalPolicy: McpApprovalPolicy
  disabledTools: string[]
}

export interface McpResolvedTool {
  serverId: string
  serverName: string
  approvalPolicy: McpApprovalPolicy
  timeoutMs: number
  name: string
  title?: string
  description?: string
  inputSchema: Record<string, unknown>
  annotations?: McpToolAnnotations
}

export interface McpUnavailableServer {
  serverId: string
  serverName: string
  reason: string
}

export type McpCallContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

export interface McpCallResult {
  content: McpCallContentBlock[]
  textOutput: string
  outputTruncated: boolean
  isError: boolean
}

export interface McpServerStateSnapshot {
  status: McpServerStatus
  lastError?: string
  tools?: McpToolSummary[]
}

export interface McpRunToolsResolution {
  tools: McpResolvedTool[]
  unavailable: McpUnavailableServer[]
}

export interface McpManagerOptions {
  defaultCwd: string
  allowStdio: boolean
  isForbiddenUrl?: (url: URL) => boolean
  onToolsChanged?: (serverId: string, tools: McpToolSummary[]) => void
}

export interface McpManager {
  status(serverId: string): McpServerStateSnapshot
  testServer(config: McpServerRuntimeConfig, signal: AbortSignal): Promise<McpToolSummary[]>
  reconnectServer(config: McpServerRuntimeConfig, signal: AbortSignal): Promise<McpToolSummary[]>
  resolveToolsForRun(
    configs: readonly McpServerRuntimeConfig[],
    signal: AbortSignal,
  ): Promise<McpRunToolsResolution>
  callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    options: { signal: AbortSignal; timeoutMs: number },
  ): Promise<McpCallResult>
  disconnectServer(serverId: string): Promise<void>
  close(): Promise<void>
}

export function isMcpApprovalPolicy(value: unknown): value is McpApprovalPolicy {
  return typeof value === 'string' && MCP_APPROVAL_POLICIES.includes(value as McpApprovalPolicy)
}

export function isMcpToolReadOnly(annotations?: McpToolAnnotations): boolean {
  return Boolean(annotations?.readOnlyHint === true && annotations.destructiveHint !== true)
}

export function mcpToolAllowedInMode(
  mode: ExecutionMode | undefined,
  annotations?: McpToolAnnotations,
): boolean {
  if (mode === 'read_only') return isMcpToolReadOnly(annotations)
  return true
}

export function mcpToolRequiresApproval(
  policy: McpApprovalPolicy,
  mode: ExecutionMode | undefined,
  annotations?: McpToolAnnotations,
): boolean {
  if (mode === 'full_auto') return false
  if (policy === 'auto') return false
  if (policy === 'read_only_auto') return !isMcpToolReadOnly(annotations)
  return true
}
