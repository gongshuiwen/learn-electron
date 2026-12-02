import type {
  AgentEngine,
  ModelDefinition,
  PiEngineOptions,
  Protocol,
  RequestCredentials,
} from './contracts/index.ts'
import type { ProxyResolver, RuntimeNetworkOptions } from './network.ts'

export type { ProxyResolver, RuntimeNetworkOptions }

export {
  clampThinkingLevel,
  DEFAULT_EXECUTION_MODE,
  DEFAULT_REASONING_LEVELS,
  DEFAULT_THINKING_LEVEL,
  effectiveExecutionMode,
  EXECUTION_MODES,
  executionModeSupported,
  isExecutionMode,
  isThinkingLevel,
  ModelError,
  normalizeModelDefinition,
  normalizeThinkingLevels,
  parseModelDefinition,
  THINKING_FORMATS,
  THINKING_LEVELS,
  toolRequiresApproval,
} from './contracts/index.ts'
export type {
  AgentEngine,
  Compatibility,
  CredentialResolver,
  EngineAttachment,
  EngineCapabilities,
  EngineInfo,
  EngineRunInput,
  ExecutionMode,
  ModelDefinition,
  ModelErrorCode,
  ModelTarget,
  PiEngineOptions,
  ProcessNoteEvent,
  Protocol,
  ReadOnlyToolInput,
  ReadOnlyToolName,
  RequestCredentials,
  ThinkingDeltaMeta,
  ThinkingFormat,
  ThinkingLevel,
  ToolApproval,
  ToolCommand,
  ToolCommandVia,
  ToolEvent,
  ToolName,
} from './contracts/index.ts'
export { createMockEngine } from './mock-engine.ts'
// Import directly from guard.ts so authorizeWorkspace does not eagerly load Pi helpers.
export { authorizeWorkspace } from './workspace/guard.ts'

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
