import type { CredentialResolver, ModelTarget } from './model.ts'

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
