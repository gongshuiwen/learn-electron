import type {
  AgentEngine,
  ModelDefinition,
  PiEngineOptions,
  Protocol,
  RequestCredentials,
} from './contracts/index.ts'

export { ModelError, normalizeModelDefinition, parseModelDefinition } from './contracts/index.ts'
export type {
  AgentEngine,
  Compatibility,
  CredentialResolver,
  EngineAttachment,
  EngineCapabilities,
  EngineInfo,
  EngineRunInput,
  ModelDefinition,
  ModelErrorCode,
  ModelTarget,
  PiEngineOptions,
  Protocol,
  ReadOnlyToolName,
  RequestCredentials,
  ToolApproval,
  ToolEvent,
  ToolName,
} from './contracts/index.ts'
export { createMockEngine } from './mock-engine.ts'
// Import directly from guard.ts so authorizeWorkspace does not eagerly load Pi helpers.
export { authorizeWorkspace } from './workspace/guard.ts'

export async function configureRuntimeNetwork(): Promise<void> {
  const { applyNetworkPolicy } = await import('./network.ts')
  applyNetworkPolicy()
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
  Array<Pick<ModelDefinition, 'id' | 'name' | 'supportsImages'>>
> {
  const { getOpenAIModels: list } = await import('./pi/index.ts')
  return list()
}

export async function createPiEngine(options: PiEngineOptions): Promise<AgentEngine> {
  const { createPiEngine: create } = await import('./pi/index.ts')
  return create(options)
}
