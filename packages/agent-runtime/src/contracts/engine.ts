import type { AcpMcpServerSpec, AcpPermissionOption, AcpToolStepMeta } from './acp.ts'
import type {
  McpApprovalPolicy,
  McpCallResult,
  McpResolvedTool,
  McpToolStepMeta,
  McpUnavailableServer,
} from './mcp.ts'
import type { CredentialResolver, ModelTarget, ThinkingLevel } from './model.ts'

export const BUILTIN_PI_AGENT_ID = 'builtin:pi' as const
export type BuiltinAgentId = typeof BUILTIN_PI_AGENT_ID
export type AcpAgentId = `acp:${string}`
export type AgentId = BuiltinAgentId | AcpAgentId

const ACP_PROFILE_ID_PATTERN = /^[\w-]{1,128}$/

export function toAcpAgentId(profileId: string): AcpAgentId {
  return `acp:${profileId}`
}

export function isAgentId(value: unknown): value is AgentId {
  if (value === BUILTIN_PI_AGENT_ID) return true
  if (typeof value !== 'string' || !value.startsWith('acp:')) return false
  return ACP_PROFILE_ID_PATTERN.test(value.slice(4))
}

export function parseAgentId(
  agentId: string | null | undefined,
): { kind: 'pi' } | { kind: 'acp'; profileId: string } {
  if (!agentId || agentId === BUILTIN_PI_AGENT_ID) return { kind: 'pi' }
  if (agentId.startsWith('acp:')) {
    const profileId = agentId.slice(4)
    if (ACP_PROFILE_ID_PATTERN.test(profileId)) return { kind: 'acp', profileId }
  }
  throw new Error(`无效的代理标识: ${agentId}`)
}

export interface SessionOptionChoice {
  value: string
  name: string
  description?: string
}

export interface SessionOption {
  id: string
  name: string
  category?: string
  description?: string
  currentValue: string
  options: SessionOptionChoice[]
}

export interface EngineSessionContext {
  agentId: AgentId
  workspaceRoot?: string
  externalSessionId?: string
  overrides?: Record<string, string>
}

export const EXECUTION_MODES = ['read_only', 'auto_edit', 'full_auto'] as const
export type ExecutionMode = (typeof EXECUTION_MODES)[number]
export const DEFAULT_EXECUTION_MODE: ExecutionMode = 'auto_edit'

export type ReadOnlyToolName = 'list_files' | 'find_files' | 'search_text' | 'read_file'

export type ToolCommandVia = 'exe' | 'node_shim' | 'cmd_script'

export type ToolCommand = {
  program: string
  args: string[]
  via?: ToolCommandVia
}

export type ToolApproval =
  | {
      callId?: string
      tool: 'edit_file' | 'create_file' | 'delete_file'
      path: string
      preview: { diff: string; truncated?: boolean; createDirs?: string[] }
    }
  | { callId?: string; tool: 'run_command'; path: string; preview: ToolCommand }
  | { callId?: string; tool: 'mcp_tool'; mcp: McpToolStepMeta; approvalPolicy: McpApprovalPolicy }
  | {
      callId?: string
      tool: 'acp_tool'
      acp: AcpToolStepMeta
      options?: AcpPermissionOption[]
      diff?: string
      diffTruncated?: boolean
    }

export type ToolApprovalOutcome = 'approve' | 'reject' | 'superseded'

export type ToolApprovalResult =
  | boolean
  | ToolApprovalOutcome
  | { approved: boolean; optionId?: string }

export function normalizeApprovalOutcome(value: ToolApprovalResult): ToolApprovalOutcome {
  if (typeof value === 'boolean') return value ? 'approve' : 'reject'
  if (typeof value === 'string') return value
  return value.approved ? 'approve' : 'reject'
}

export function isToolApproved(result: ToolApprovalResult): boolean {
  return normalizeApprovalOutcome(result) === 'approve'
}

export type WorkspaceApprovalTool = Exclude<ToolApproval['tool'], 'mcp_tool' | 'acp_tool'>
export type ToolName = ReadOnlyToolName | ToolApproval['tool']

export type ReadOnlyToolInput = {
  query?: string
  regex?: boolean
  include?: string
  pattern?: string
  startLine?: number
  lineCount?: number
}

export type ThinkingDeltaMeta = {
  entryId: string
  startedAt: string
}

export type ProcessNoteDeltaMeta = {
  entryId: string
  startedAt: string
}

export type ProcessNoteEvent = {
  id: string
  text: string
}

export function isExecutionMode(value: unknown): value is ExecutionMode {
  return typeof value === 'string' && EXECUTION_MODES.includes(value as ExecutionMode)
}

export function effectiveExecutionMode(
  mode: ExecutionMode | undefined,
  capabilities: Pick<EngineCapabilities, 'editFiles' | 'runCommands'>,
): ExecutionMode {
  if (!capabilities.editFiles) return 'read_only'
  const requested = mode ?? DEFAULT_EXECUTION_MODE
  if (!capabilities.runCommands && requested === 'full_auto') return 'auto_edit'
  return requested
}

export function executionModeSupported(
  mode: ExecutionMode,
  capabilities: Pick<EngineCapabilities, 'editFiles' | 'runCommands'>,
): boolean {
  if (mode === 'read_only') return true
  if (!capabilities.editFiles) return false
  if (mode === 'full_auto' && !capabilities.runCommands) return false
  return true
}

export function toolRequiresApproval(mode: ExecutionMode, tool: WorkspaceApprovalTool): boolean {
  if (mode === 'full_auto') return false
  if (mode === 'auto_edit') return tool === 'delete_file' || tool === 'run_command'
  return true
}

export interface EngineRunControl {
  steer(text: string): Promise<void>
  interruptAndSteer?(text: string): Promise<boolean>
  abortActiveCommand?(): void
}

export type ToolEvent =
  | {
      type: 'started'
      callId?: string
      tool: ToolName
      path?: string
      input?: ReadOnlyToolInput
      mcp?: McpToolStepMeta
      acp?: AcpToolStepMeta
    }
  | {
      type: 'output'
      callId?: string
      tool: 'run_command'
      path?: string
      outputTail: string
    }
  | {
      type: 'finished'
      callId?: string
      tool: ToolName
      path?: string
      input?: ReadOnlyToolInput
      mcp?: McpToolStepMeta
      acp?: AcpToolStepMeta
      status: 'completed' | 'failed' | 'interrupted'
      summary?: string
      appliedDiff?: string
      diffTruncated?: boolean
      createDirs?: string[]
      command?: ToolCommand
      output?: string
    }

export interface EngineCapabilities {
  tools: boolean
  editFiles?: boolean
  runCommands?: boolean
  mcp?: boolean
  acp?: boolean
}

export interface EngineInfo {
  engine: 'pi' | 'acp' | 'mock'
  /** Fixed model identity provided by standalone/demo engines without ModelService. */
  model?: { provider: string; id: string }
  capabilities: EngineCapabilities
}

export interface EngineAttachment {
  name: string
  mimeType: 'text/plain' | `image/${string}`
  data: Uint8Array
}

export interface EngineRunInput {
  conversationId: string
  message: string
  attachments?: EngineAttachment[]
  /** True when prior completed turns exist so native-context engines fail if context is missing. */
  expectExistingContext?: boolean
  turn?: { replyId: string; runId: string }
  rewind?: {
    replyId: string
    message: string
    createdAt: string
    // A later send only needs to rewind if this replacement never reached the native session.
    unlessRunId?: string
  }
  target?: ModelTarget
  thinkingLevel?: ThinkingLevel
  signal: AbortSignal
  onActivity?: () => void
  onSessionControl?: (control: EngineRunControl) => void
  onDelta: (delta: string) => void
  onThinkingDelta?: (delta: string, meta?: ThinkingDeltaMeta) => void
  onProcessNoteDelta?: (delta: string, meta: ProcessNoteDeltaMeta) => void
  onProcessNote?: (note: ProcessNoteEvent) => void
  acp?: {
    profileId: string
    externalSessionId?: string
    sessionOptions?: Record<string, string>
    mcpServers?: readonly AcpMcpServerSpec[]
    onSessionBound?: (sessionId: string) => void
  }
  agent?: {
    workspaceRoot?: string
    executionMode?: ExecutionMode
    mcp?: {
      tools: readonly McpResolvedTool[]
      unavailable?: readonly McpUnavailableServer[]
      callTool: (
        serverId: string,
        toolName: string,
        args: Record<string, unknown>,
        options: { signal: AbortSignal; timeoutMs: number },
      ) => Promise<McpCallResult>
    }
    onToolEvent: (event: ToolEvent) => void
    requestApproval?: (approval: ToolApproval, signal: AbortSignal) => Promise<ToolApprovalResult>
  }
}

/** Application port: transports and storage do not depend on Pi session types. */
export interface AgentEngine {
  meta(): Promise<EngineInfo>
  run(input: EngineRunInput): Promise<{ text: string; thinking?: string }>
  getSessionOptions?(ctx: EngineSessionContext): SessionOption[] | undefined
  setSessionOption?(
    ctx: EngineSessionContext,
    optionId: string,
    value: string,
    signal?: AbortSignal,
  ): Promise<SessionOption[] | undefined>
  testConnection?(target: ModelTarget, signal: AbortSignal): Promise<void>
  deleteConversation?(conversationId: string): Promise<void>
  close(): Promise<void>
}

export interface PiEngineOptions {
  dataDir: string
  credentials?: CredentialResolver
}
