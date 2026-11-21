import { setTimeout as delay } from 'node:timers/promises'
import {
  ModelError,
  type Protocol,
  type RequestCredentials,
  type ModelDefinition,
  type CredentialResolver,
  type ModelTarget,
} from './model.ts'

export { ModelError, normalizeModelDefinition, parseModelDefinition } from './model.ts'
export type {
  Compatibility,
  CredentialResolver,
  ModelDefinition,
  ModelErrorCode,
  ModelTarget,
  Protocol,
  RequestCredentials,
} from './model.ts'
export { authorizeWorkspace } from './workspace.ts'

export type ToolApproval =
  | { tool: 'edit_file' | 'create_file' | 'delete_file'; path: string; preview: { diff: string } }
  | { tool: 'run_command'; path: string; preview: { program: string; args: string[] } }

export interface ToolStep {
  tool: 'list_files' | 'search_text' | 'read_file' | ToolApproval['tool']
  path?: string
  status:
    | 'running'
    | 'waiting_approval'
    | 'applying'
    | 'completed'
    | 'rejected'
    | 'failed'
    | 'interrupted'
  summary?: string
  appliedDiff?: string
  approval?: { id: string } & ToolApproval['preview']
}

export interface EngineInfo {
  engine: 'pi' | 'mock'
  model: { provider: string; id: string }
  configured: boolean
  capabilities: { tools: boolean }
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
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  turn?: { replyId: string; runId: string }
  rewind?: {
    replyId: string
    message: string
    createdAt: string
    // A later send only needs to rewind if this replacement never reached the native session.
    unlessRunId?: string
  }
  target?: ModelTarget
  signal: AbortSignal
  onDelta: (delta: string) => void
  agent?: {
    workspaceRoot: string
    onToolStep: (step: ToolStep) => void
    requestApproval?: (approval: ToolApproval, signal: AbortSignal) => Promise<boolean>
  }
}

/** Application port: transports and storage do not depend on Pi session types. */
export interface AgentEngine {
  meta(): Promise<EngineInfo>
  run(input: EngineRunInput): Promise<{ text: string }>
  testConnection?(target: ModelTarget, signal: AbortSignal): Promise<void>
  deleteConversation?(conversationId: string): Promise<void>
  close(): Promise<void>
}

export interface PiEngineOptions {
  dataDir: string
  credentials?: CredentialResolver
}

export async function discoverEndpointModels(
  { protocol, baseUrl }: { protocol: Protocol; baseUrl: string },
  credentials: RequestCredentials,
  signal: AbortSignal,
): Promise<ModelDefinition[]> {
  try {
    const { protocolAdapters } = await import('./protocols/index.ts')
    return await protocolAdapters[protocol].discover(baseUrl, credentials, signal)
  } catch (error) {
    throw error instanceof ModelError ? error : new ModelError('provider_failed', { cause: error })
  }
}

export async function getOpenAIModels(): Promise<
  Array<Pick<ModelDefinition, 'id' | 'name' | 'supportsImages'>>
> {
  const { openaiProvider } = await import('@earendil-works/pi-ai/providers/openai')
  return openaiProvider()
    .getModels()
    .map(({ id, name, input }) => ({
      id,
      name,
      ...(input.includes('image') ? { supportsImages: true } : {}),
    }))
}

export async function createPiEngine(options: PiEngineOptions): Promise<AgentEngine> {
  const { createPiEngine: create } = await import('./pi-engine.ts')
  return create(options)
}

/** Explicit demo/test engine. It never silently replaces an unconfigured Pi. */
export function createMockEngine(): AgentEngine {
  let closed = false
  return {
    meta() {
      return Promise.resolve<EngineInfo>({
        engine: 'mock',
        model: { provider: 'demo', id: 'deterministic' },
        configured: true,
        capabilities: { tools: false },
      })
    },
    async run(input) {
      if (closed) throw new Error('演示引擎已关闭')
      const text = `演示回复：${input.message}\n\n这是显式启用的模拟引擎，未调用真实模型。`
      for (const delta of text.match(/.{1,5}/gs) ?? []) {
        await delay(18, undefined, { signal: input.signal })
        input.onDelta(delta)
      }
      return { text }
    },
    close() {
      closed = true
      return Promise.resolve()
    },
  }
}
