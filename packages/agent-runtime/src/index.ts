import type {
  AcpManager,
  AcpManagerOptions,
  AgentEngine,
  McpManager,
  McpManagerOptions,
  ModelDefinition,
  PiEngineOptions,
  Protocol,
  RequestCredentials,
} from './contracts/index.ts'
import type { ProxyResolver, RuntimeNetworkOptions } from './network.ts'

export type { ProxyResolver, RuntimeNetworkOptions }

export {
  ACP_AGENT_STATUSES,
  ACP_PRESET_KINDS,
  AcpRuntimeError,
  BUILTIN_PI_AGENT_ID,
  clampThinkingLevel,
  DEFAULT_ACP_TIMEOUT_MS,
  DEFAULT_EXECUTION_MODE,
  DEFAULT_MCP_APPROVAL_POLICY,
  DEFAULT_MCP_TIMEOUT_SECONDS,
  DEFAULT_REASONING_LEVELS,
  DEFAULT_THINKING_LEVEL,
  effectiveExecutionMode,
  EXECUTION_MODES,
  executionModeSupported,
  isAcpPresetKind,
  isAgentId,
  isExecutionMode,
  isLoopbackHost,
  isMcpApprovalPolicy,
  isThinkingLevel,
  MAX_ACP_TIMEOUT_MS,
  MAX_MCP_TIMEOUT_SECONDS,
  mcpToolRequiresApproval,
  MIN_ACP_TIMEOUT_MS,
  ModelError,
  normalizeApprovalOutcome,
  normalizeModelDefinition,
  normalizeThinkingLevels,
  parseAgentId,
  parseModelDefinition,
  THINKING_FORMATS,
  THINKING_LEVELS,
  toAcpAgentId,
  toolRequiresApproval,
} from './contracts/index.ts'
export type {
  AcpAgentCapabilities,
  AcpAgentId,
  AcpAgentStatus,
  AcpConfigOption,
  AcpConfigOptionChoice,
  AcpErrorCode,
  AcpManager,
  AcpManagerOptions,
  AcpMcpCapabilities,
  AcpMcpServerSpec,
  AcpPermissionOption,
  AcpPresetKind,
  AcpProfileResolver,
  AcpProfileRuntimeConfig,
  AcpProfileStateSnapshot,
  AcpToolStepMeta,
  AgentEngine,
  AgentId,
  BuiltinAgentId,
  Compatibility,
  CredentialResolver,
  EngineAttachment,
  EngineCapabilities,
  EngineInfo,
  EngineRunControl,
  EngineRunInput,
  EngineSessionContext,
  ExecutionMode,
  McpApprovalPolicy,
  McpCallResult,
  McpManager,
  McpManagerOptions,
  McpRunToolsResolution,
  McpServerRuntimeConfig,
  McpServerStateSnapshot,
  McpServerTransportConfig,
  McpToolAnnotations,
  McpToolSummary,
  ModelDefinition,
  ModelErrorCode,
  ModelTarget,
  PiEngineOptions,
  ProcessNoteEvent,
  Protocol,
  ReadOnlyToolInput,
  ReadOnlyToolName,
  RequestCredentials,
  SessionOption,
  SessionOptionChoice,
  ThinkingDeltaMeta,
  ThinkingFormat,
  ThinkingLevel,
  ToolApproval,
  ToolApprovalOutcome,
  ToolApprovalResult,
  ToolCommand,
  ToolCommandVia,
  ToolEvent,
  ToolName,
  WorkspaceApprovalTool,
} from './contracts/index.ts'
export { createMockEngine } from './mock-engine.ts'
// Import directly from workspace leaves so server code does not eagerly load Pi helpers.
export { authorizeWorkspace, isWorkspacePath, WorkspaceError } from './workspace/guard.ts'
export {
  readWorkspaceFileContent,
  readWorkspaceTree,
  searchWorkspaceText,
  type WorkspaceFileEol,
  type WorkspaceFileResult,
  type WorkspaceSearchMatch,
  type WorkspaceSearchOptions,
  type WorkspaceSearchResult,
  type WorkspaceTreeEntry,
  type WorkspaceTreeResult,
} from './workspace/browse.ts'
export {
  readWorkspaceGitDiff,
  readWorkspaceGitStatus,
  type WorkspaceGitDiffResult,
  type WorkspaceGitDiffScope,
  type WorkspaceGitEntry,
  type WorkspaceGitFileStatus,
  type WorkspaceGitStatusResult,
  type WorkspaceGitUnavailableReason,
} from './workspace/git.ts'

export async function configureRuntimeNetwork(options?: RuntimeNetworkOptions): Promise<void> {
  const { applyNetworkPolicy } = await import('./network.ts')
  applyNetworkPolicy(options)
}

export async function discoverEndpointModels(
  target: { protocol: Protocol; baseUrl: string },
  credentials: RequestCredentials,
  signal: AbortSignal,
): Promise<ModelDefinition[]> {
  const { discoverEndpointModels: discover } = await import('./protocols/index.ts')
  return discover(target, credentials, signal)
}

export async function getOpenAIModels(): Promise<
  Array<Pick<ModelDefinition, 'id' | 'name' | 'supportsImages' | 'thinkingLevels'>>
> {
  const { getOpenAIModels: list } = await import('./pi/index.ts')
  return list()
}

export async function createPiEngine(options: PiEngineOptions): Promise<AgentEngine> {
  const { createPiEngine: create } = await import('./pi/index.ts')
  return create(options)
}

export async function createMcpManager(options: McpManagerOptions): Promise<McpManager> {
  const { createMcpManager: create } = await import('./mcp/index.ts')
  return create(options)
}

export async function createAcpManager(options?: AcpManagerOptions): Promise<AcpManager> {
  const { createAcpManager: create } = await import('./acp/index.ts')
  return create(options)
}
