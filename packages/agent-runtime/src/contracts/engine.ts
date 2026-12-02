import type { CredentialResolver, ModelTarget, ThinkingLevel } from './model.ts'

export type ReadOnlyToolName = 'list_files' | 'find_files' | 'search_text' | 'read_file'

export type ToolCommandVia = 'exe' | 'node_shim' | 'cmd_script'

export type ToolCommand = {
  program: string
  args: string[]
  via?: ToolCommandVia
}

export type ToolApproval =
  | {
      tool: 'edit_file' | 'create_file' | 'delete_file'
      path: string
      preview: { diff: string; truncated?: boolean; createDirs?: string[] }
    }
  | { tool: 'run_command'; path: string; preview: ToolCommand }

export type ToolName = ReadOnlyToolName | ToolApproval['tool']

export type ToolEvent =
  | { type: 'started'; tool: ToolName; path?: string }
  | {
      type: 'finished'
      tool: ToolName
      path?: string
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
}

export interface EngineInfo {
  engine: 'pi' | 'mock'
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
  onDelta: (delta: string) => void
  onThinkingDelta?: (delta: string) => void
  agent?: {
    workspaceRoot: string
    onToolEvent: (event: ToolEvent) => void
    requestApproval?: (approval: ToolApproval, signal: AbortSignal) => Promise<boolean>
  }
}

/** Application port: transports and storage do not depend on Pi session types. */
export interface AgentEngine {
  meta(): Promise<EngineInfo>
  run(input: EngineRunInput): Promise<{ text: string; thinking?: string }>
  testConnection?(target: ModelTarget, signal: AbortSignal): Promise<void>
  deleteConversation?(conversationId: string): Promise<void>
  close(): Promise<void>
}

export interface PiEngineOptions {
  dataDir: string
  credentials?: CredentialResolver
}
