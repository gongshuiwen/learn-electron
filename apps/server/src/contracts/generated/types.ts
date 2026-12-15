// Generated from api/openapi.yaml. DO NOT EDIT.
// Run pnpm run generate:server-api.

/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ApiVersion".
 */
export type ApiVersion = 1
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Identifier".
 */
export type Identifier = string
/**
 * 统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AgentId".
 */
export type AgentId = string
/**
 * 原始 UTF-16 长度最多 200，拒绝控制字符，解析后去除首尾空白
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelId".
 */
export type ModelId = string
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ThinkingLevel".
 */
export type ThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ServiceMeta".
 */
export type ServiceMeta = ModelStatus & {
  apiVersion: ApiVersion
  engine: 'pi' | 'mock'
  capabilities: {
    tools: boolean
    /**
     * 支持经单次审批创建、修改或删除工作区文件
     */
    editFiles?: boolean
    /**
     * 支持经单次审批从工作区启动本机命令
     */
    runCommands?: boolean
    /**
     * 支持配置与勾选 MCP 工具服务器
     */
    mcp?: boolean
    /**
     * 支持配置与启动本地 Stdio MCP 服务器
     */
    mcpStdio?: boolean
    /**
     * 支持通过 ACP 协议接入外部代理实现
     */
    acp?: boolean
  }
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProjectShortName".
 */
export type ProjectShortName = string
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProjectColor".
 */
export type ProjectColor = 'pine' | 'slate' | 'ochre' | 'plum' | 'rust' | 'moss'
/**
 * 勾选的 MCP 服务器 ID 列表，写入时自动去重
 *
 * @maxItems 32
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpServerIds".
 */
export type McpServerIds = Identifier[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Projects".
 */
export type Projects = Project[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProjectName".
 */
export type ProjectName = string
/**
 * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ExecutionMode".
 */
export type ExecutionMode = 'read_only' | 'auto_edit' | 'full_auto'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConversationActivityStatus".
 */
export type ConversationActivityStatus =
  | 'running'
  | 'waiting_approval'
  | 'cancelling'
  | 'completed'
  | 'failed'
  | 'interrupted'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConversationActivityTool".
 */
export type ConversationActivityTool =
  | 'list_files'
  | 'find_files'
  | 'search_text'
  | 'read_file'
  | 'edit_file'
  | 'create_file'
  | 'delete_file'
  | 'run_command'
  | 'mcp_tool'
  | 'acp_tool'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConversationActivityEvent".
 */
export type ConversationActivityEvent = {
  apiVersion: ApiVersion
} & (
  | {
      type: 'activity.snapshot'
      items: {
        conversationId: string
        activity: ConversationActivity
      }[]
    }
  | {
      type: 'activity.updated'
      conversationId: string
      activity: ConversationActivity | null
    }
)
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Conversations".
 */
export type Conversations = Conversation[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ApprovalId".
 */
export type ApprovalId = string
/**
 * @maxItems 200
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ToolSteps".
 */
export type ToolSteps = {
  tool:
    | 'list_files'
    | 'find_files'
    | 'search_text'
    | 'read_file'
    | 'edit_file'
    | 'create_file'
    | 'delete_file'
    | 'run_command'
    | 'mcp_tool'
    | 'acp_tool'
  /**
   * 工作区相对路径或命令的相对工作目录
   */
  path?: string
  input?: ToolStepInput
  mcp?: McpToolStepMeta
  acp?: AcpToolStepMeta
  status:
    | 'running'
    | 'waiting_approval'
    | 'applying'
    | 'completed'
    | 'rejected'
    | 'superseded'
    | 'failed'
    | 'interrupted'
  summary?: string
  /**
   * 步骤开始执行时的 ISO 8601 时间戳，用于并发步骤合并计算墙钟耗时
   */
  startedAt?: string
  /**
   * 步骤有效执行耗时（毫秒，不含等待审批时间）
   */
  durationMs?: number
  /**
   * 文件操作确认成功后保留的补丁，UTF-8 字节数最多 16 KiB
   */
  appliedDiff?: string
  /**
   * 审批预览或已保留补丁因超过 16 KiB 而被截断时为 true
   */
  diffTruncated?: boolean
  /**
   * create_file 将一并创建的工作区相对父目录列表
   *
   * @maxItems 32
   */
  createDirs?: string[]
  /**
   * 命令步骤已解析的可执行文件与参数，审批结束或完成后保留供回看
   */
  command?: {
    /**
     * 解析后的本机可执行文件路径
     */
    program: string
    /**
     * @maxItems 64
     */
    args: string[]
    /**
     * 命令启动方式：原生 exe、无 shell 的 Node shim 或受控 cmd 脚本
     */
    via?: 'exe' | 'node_shim' | 'cmd_script'
  }
  /**
   * 命令或 MCP 工具执行结束后保留的脱敏输出摘要，UTF-8 字节数最多 16 KiB
   */
  output?: string
  /**
   * 待审批步骤携带的预览，决定提交或任务结束后移除
   */
  approval?:
    | {
        id: ApprovalId
        acp: AcpToolStepMeta
        /**
         * @maxItems 8
         */
        options?: AcpPermissionOption[]
        /**
         * ACP 代理在审批预览中携带的文件补丁，UTF-8 字节数最多 16 KiB
         */
        diff?: string
      }
    | {
        id: ApprovalId
        /**
         * UTF-8 字节数最多 16 KiB
         */
        diff: string
      }
    | {
        id: ApprovalId
        /**
         * 解析后的本机可执行文件路径
         */
        program: string
        /**
         * @maxItems 64
         */
        args: string[]
        /**
         * 命令启动方式：原生 exe、无 shell 的 Node shim 或受控 cmd 脚本
         */
        via?: 'exe' | 'node_shim' | 'cmd_script'
      }
    | {
        id: ApprovalId
        mcp: McpToolStepMeta
      }
}[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProcessEntry".
 */
export type ProcessEntry =
  | {
      kind: 'thinking'
      id: Identifier
      text: string
      startedAt?: string
      durationMs?: number
      /**
       * 流式期间该思考段仍在输出时为 true
       */
      active?: boolean
    }
  | ProcessNoteEntry
  | ProcessSteerEntry
  | {
      kind: 'tool'
      stepIndex: number
    }
/**
 * 同轮直接插话的生效方式：immediate（立即中止当前步骤/轮次切入）、approval_override（取代待审批操作）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProcessSteerDelivery".
 */
export type ProcessSteerDelivery = 'immediate' | 'approval_override'
/**
 * 按真实时间因果交错排列的思考段、Agent 过渡句与工具引用，省略时按 thinking 与 toolSteps 降级展示
 *
 * @maxItems 800
 */
export type ProcessEntries = ProcessEntry[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AttachmentMimeType".
 */
export type AttachmentMimeType = 'text/plain' | 'image/png' | 'image/jpeg'
/**
 * @maxItems 800
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProcessEntries".
 */
export type ProcessEntries1 = ProcessEntry[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "RunRequestId".
 */
export type RunRequestId = string
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "RunStatus".
 */
export type RunStatus =
  | 'running'
  | 'cancelling'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'interrupted'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Sequence".
 */
export type Sequence = number
/**
 * ACP 代理预设类型：agy（Antigravity CLI）、codex（OpenAI Codex ACP 适配器）或 custom（自定义）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpPresetKind".
 */
export type AcpPresetKind = 'agy' | 'codex' | 'custom'
/**
 * snapshot 的会话和 sequence 必须与外层一致；其 run 可为会话的较新任务。
 * run.updated 的 run.id 和 conversationId 必须与外层一致。由语义校验检查。
 *
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "RunEvent".
 */
export type RunEvent = {
  apiVersion: ApiVersion
  conversationId: string
  runId: string
  sequence: Sequence
} & (
  | {
      type: 'snapshot'
      snapshot: ConversationSnapshot
    }
  | {
      type: 'message.delta'
      messageId: string
      delta: string
    }
  | {
      type: 'message.thinking_delta'
      messageId: string
      delta: string
      entryId?: Identifier
      startedAt?: string
    }
  | {
      type: 'message.process_note'
      messageId: string
      entry: ProcessNoteEntry
    }
  | {
      type: 'message.process_note_delta'
      messageId: string
      entryId: Identifier
      delta: string
      startedAt?: string
    }
  | {
      type: 'message.process_steer'
      messageId: string
      entry: ProcessSteerEntry
    }
  | {
      type: 'message.tool_output_delta'
      messageId: string
      stepIndex: number
      outputTail: string
    }
  | {
      type: 'message.completed'
      message: Message
    }
  | {
      type: 'message.tools_updated'
      messageId: string
      toolSteps: ToolSteps
    }
  | {
      type: 'run.updated'
      run: Run
    }
)
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "StartConversationRunRequest".
 */
export type StartConversationRunRequest = StartRunRequest & {
  /**
   * 已登记的桌面项目，省略时为普通对话
   */
  projectId?: string
  /**
   * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
   */
  executionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  mcpServerIds?: McpServerIds
  /**
   * 统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）
   */
  agentId?: string
  sessionOptions?: AcpConfigValues1
  /**
   * 同一份新建草稿各次首发共用的稳定标识
   */
  draftId?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "UpdateConversationRequest".
 */
export type UpdateConversationRequest = UpdateConversationRequest1 & {
  /**
   * trim 后 UTF-16 长度为 1–100
   */
  title?: string
  /**
   * 要设置的置顶状态
   */
  pinned?: boolean
  /**
   * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
   */
  executionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  mcpServerIds?: McpServerIds
}
export type UpdateConversationRequest1 = {
  [k: string]: unknown
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Protocol".
 */
export type Protocol =
  | 'openai-chat'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-generative'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ThinkingFormat".
 */
export type ThinkingFormat =
  | 'openai'
  | 'deepseek'
  | 'qwen'
  | 'qwen-chat-template'
  | 'openrouter'
  | 'zai'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelDefinition".
 */
export type ModelDefinition = ModelDefinitionInput & {
  name: string
  contextWindow: number
  maxOutputTokens: number
}
/**
 * 模型 ID 在 trim 后唯一；由领域校验检查
 *
 * @maxItems 200
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelDefinitions".
 */
export type ModelDefinitions = ModelDefinition[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConnectionConfig".
 */
export type ConnectionConfig = ConnectionConfigInput & {
  vendor: string
  compatibility: Compatibility
  models: ModelDefinitions
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "SaveProviderRequest".
 */
export type SaveProviderRequest = ConnectionConfigInput & {
  /**
   * 缺省保留，字符串替换，null 清除；按字面量保存
   */
  apiKey?: string | null
  headers?: CredentialHeaders
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "CreateProviderRequest".
 */
export type CreateProviderRequest = SaveProviderRequest | CreateChatGPTProviderRequest
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "EndpointInstanceView".
 */
export type EndpointInstanceView = ConnectionConfig & {
  id: Identifier
  kind: 'endpoint'
  revision: number
  hasCredential: boolean
  hasHeaders: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ChatGPTInstanceView".
 */
export type ChatGPTInstanceView = ChatGPTProfile & {
  kind: 'chatgpt'
  vendor: 'openai'
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProviderInstanceView".
 */
export type ProviderInstanceView = EndpointInstanceView | ChatGPTInstanceView
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ChatGPTLogin".
 */
export type ChatGPTLogin = {
  id: Identifier
  authorizationUrl: string
  expiresAt: string
  error?: string
} & (
  | {
      status: 'completed'
      instanceId: Identifier
    }
  | {
      status: 'pending' | 'cancelled' | 'expired' | 'failed'
    }
)
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelAdapters".
 */
export type ModelAdapters = ModelAdapterView[]
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ChatGPTModels".
 */
export type ChatGPTModels = ChatGPTModel[]
/**
 * MCP 服务器默认审批策略：always（默认逐次审批）、read_only_auto（仅声明 readOnlyHint 且非破坏性的工具免审批）、auto（自动执行）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpApprovalPolicy".
 */
export type McpApprovalPolicy = 'always' | 'read_only_auto' | 'auto'
/**
 * MCP 服务器连接状态
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpServerStatus".
 */
export type McpServerStatus =
  | 'disabled'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'failed'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpTransportInput".
 */
export type McpTransportInput = McpStdioTransportInput | McpHttpTransportInput
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpTransportView".
 */
export type McpTransportView = McpStdioTransportView | McpHttpTransportView
/**
 * ACP 代理配置当前运行态
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpAgentStatus".
 */
export type AcpAgentStatus = 'idle' | 'connected' | 'error' | 'disabled'
/**
 * 工作区相对路径（使用 `/` 分隔，`.` 表示根目录）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspacePath".
 */
export type WorkspacePath = string
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceTreeEntryKind".
 */
export type WorkspaceTreeEntryKind = 'dir' | 'file'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceFileEol".
 */
export type WorkspaceFileEol = 'lf' | 'crlf' | 'mixed' | 'none'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceGitUnavailableReason".
 */
export type WorkspaceGitUnavailableReason = 'not_git_repo' | 'git_not_found'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceGitFileStatus".
 */
export type WorkspaceGitFileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceGitDiffScope".
 */
export type WorkspaceGitDiffScope = 'unstaged' | 'staged'

export interface HttpSchemas {
  ApiVersion: ApiVersion
  ServiceVersionInfo: ServiceVersionInfo
  Identifier: Identifier
  AgentId: AgentId
  ModelId: ModelId
  ModelRef: ModelRef
  ModelBinding: ModelBinding
  ModelStatus: ModelStatus
  ServiceMeta: ServiceMeta
  Project: Project
  Projects: Projects
  ProjectName: ProjectName
  ProjectShortName: ProjectShortName
  ProjectColor: ProjectColor
  UpdateProjectRequest: UpdateProjectRequest
  ExecutionMode: ExecutionMode
  ConversationActivityStatus: ConversationActivityStatus
  ConversationActivityTool: ConversationActivityTool
  ConversationActivity: ConversationActivity
  ConversationActivityEvent: ConversationActivityEvent
  Conversation: Conversation
  Conversations: Conversations
  Message: Message
  AttachmentMimeType: AttachmentMimeType
  MessageAttachment: MessageAttachment
  RunAttachment: RunAttachment
  ToolStepInput: ToolStepInput
  McpToolStepMeta: McpToolStepMeta
  ToolSteps: ToolSteps
  ProcessNoteEntry: ProcessNoteEntry
  ProcessSteerDelivery: ProcessSteerDelivery
  ProcessSteerEntry: ProcessSteerEntry
  ProcessEntry: ProcessEntry
  ProcessEntries: ProcessEntries1
  CreateRunSteerRequest: CreateRunSteerRequest
  CreateRunSteerResponse: CreateRunSteerResponse
  ApprovalId: ApprovalId
  ApprovalRequest: ApprovalRequest
  RunStatus: RunStatus
  Run: Run
  Sequence: Sequence
  SessionCapabilities: SessionCapabilities
  SessionView: SessionView
  SetConversationOptionRequest: SetConversationOptionRequest
  ConversationSnapshot: ConversationSnapshot
  RunEvent: RunEvent
  RunRequestId: RunRequestId
  StartRunRequest: StartRunRequest
  StartConversationRunRequest: StartConversationRunRequest
  RegenerateRunRequest: RegenerateRunRequest
  UpdateConversationRequest: UpdateConversationRequest
  MovePinnedConversationRequest: MovePinnedConversationRequest
  CreateConversationRequest: CreateConversationRequest
  ApiError: ApiError
  Protocol: Protocol
  ThinkingLevel: ThinkingLevel
  ThinkingFormat: ThinkingFormat
  ModelDefinitionInput: ModelDefinitionInput
  ModelDefinition: ModelDefinition
  ModelDefinitions: ModelDefinitions
  Compatibility: Compatibility
  ConnectionConfigInput: ConnectionConfigInput
  ConnectionConfig: ConnectionConfig
  CredentialHeaders: CredentialHeaders
  SaveProviderRequest: SaveProviderRequest
  CreateChatGPTProviderRequest: CreateChatGPTProviderRequest
  CreateProviderRequest: CreateProviderRequest
  EndpointInstanceView: EndpointInstanceView
  ChatGPTProfile: ChatGPTProfile
  ChatGPTInstanceView: ChatGPTInstanceView
  ProviderInstanceView: ProviderInstanceView
  ProvidersState: ProvidersState
  ModelAdapterView: ModelAdapterView
  ModelAdapters: ModelAdapters
  ProviderTestRequest: ProviderTestRequest
  ChatGPTModel: ChatGPTModel
  ChatGPTModels: ChatGPTModels
  ChatGPTLogin: ChatGPTLogin
  LogoutResult: LogoutResult
  McpApprovalPolicy: McpApprovalPolicy
  McpServerStatus: McpServerStatus
  McpServerIds: McpServerIds
  McpEnvVars: McpEnvVars
  McpStdioTransportInput: McpStdioTransportInput
  McpHttpTransportInput: McpHttpTransportInput
  McpTransportInput: McpTransportInput
  McpStdioTransportView: McpStdioTransportView
  McpHttpTransportView: McpHttpTransportView
  McpTransportView: McpTransportView
  McpToolAnnotations: McpToolAnnotations
  McpToolSummary: McpToolSummary
  SaveMcpServerRequest: SaveMcpServerRequest
  McpServerView: McpServerView
  McpServersState: McpServersState
  AcpPresetKind: AcpPresetKind
  AcpAgentStatus: AcpAgentStatus
  AcpEnvVars: AcpEnvVars
  SaveAcpAgentRequest: SaveAcpAgentRequest
  AcpAgentView: AcpAgentView
  AcpAgentsState: AcpAgentsState
  AcpPermissionOption: AcpPermissionOption
  AcpConfigOptionChoice: AcpConfigOptionChoice
  AcpConfigOption: AcpConfigOption
  AcpConfigValues: AcpConfigValues3
  AcpToolStepMeta: AcpToolStepMeta
  WorkspacePath: WorkspacePath
  WorkspaceTreeEntryKind: WorkspaceTreeEntryKind
  WorkspaceTreeEntry: WorkspaceTreeEntry
  WorkspaceTreeResponse: WorkspaceTreeResponse
  WorkspaceFileEol: WorkspaceFileEol
  WorkspaceFileResponse: WorkspaceFileResponse
  WorkspaceSearchMatch: WorkspaceSearchMatch
  WorkspaceSearchResponse: WorkspaceSearchResponse
  WorkspaceGitUnavailableReason: WorkspaceGitUnavailableReason
  WorkspaceGitFileStatus: WorkspaceGitFileStatus
  WorkspaceGitDiffScope: WorkspaceGitDiffScope
  WorkspaceGitEntry: WorkspaceGitEntry
  WorkspaceGitStatusResponse: WorkspaceGitStatusResponse
  WorkspaceGitDiffResponse: WorkspaceGitDiffResponse
}
/**
 * 在完整元数据校验前识别版本不兼容，仅用于协议诊断
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ServiceVersionInfo".
 */
export interface ServiceVersionInfo {
  apiVersion: number
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelRef".
 */
export interface ModelRef {
  instanceId: Identifier
  modelId: ModelId
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelBinding".
 */
export interface ModelBinding {
  instanceId: Identifier
  modelId: ModelId | null
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelStatus".
 */
export interface ModelStatus {
  selection: ModelRef | null
  target: ModelRef | null
  model: {
    provider: string
    id: string
  }
  configured: boolean
  /**
   * 当前模型支持图片输入，缺省视为不支持
   */
  supportsImages?: boolean
  /**
   * 当前模型支持的思考等级，按规范顺序排列；缺省或为空表示不支持思考调节
   *
   * @maxItems 7
   */
  thinkingLevels?: ThinkingLevel[]
  reason?: string
  authMode?: 'chatgpt'
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Project".
 */
export interface Project {
  id: Identifier
  /**
   * 显示名称，默认取工作区目录名
   */
  name: string
  /**
   * 工作区目录名
   */
  workspaceName: string
  shortName?: ProjectShortName
  color?: ProjectColor
  /**
   * 项目新建会话的默认执行权限模式，省略时跟随平台默认（Windows 为 auto_edit，其余平台为 read_only）
   */
  executionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  mcpServerIds?: McpServerIds
  /**
   * 统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）
   */
  defaultAgentId?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "UpdateProjectRequest".
 */
export interface UpdateProjectRequest {
  name?: ProjectName
  /**
   * 自定义短名，null 恢复自动生成
   */
  shortName?: ProjectShortName | null
  /**
   * 自定义色标，null 恢复自动生成
   */
  color?: ProjectColor | null
  /**
   * 项目新建会话的默认执行权限模式，null 恢复平台默认
   */
  executionMode?: ExecutionMode | null
  mcpServerIds?: McpServerIds
  /**
   * 项目新建会话默认使用的执行代理标识，null 恢复使用内置 Pi
   */
  defaultAgentId?: AgentId | null
}
/**
 * 会话最新任务或实时运行状态的轻量投影，供侧栏、左轨与筛选使用
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConversationActivity".
 */
export interface ConversationActivity {
  status: ConversationActivityStatus
  runId: string
  updatedAt: string
  tool?: ConversationActivityTool
  summary?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Conversation".
 */
export interface Conversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  /**
   * 置顶状态，省略时视为未置顶
   */
  pinned?: boolean
  selection?: ModelRef
  binding?: ModelBinding
  agent?: {
    projectId: Identifier
    /**
     * 工作区目录名
     */
    workspaceName: string
    /**
     * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
     */
    executionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  }
  mcpServerIds?: McpServerIds
  /**
   * 统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）
   */
  agentId?: string
  /**
   * 外部代理会话绑定 ID（存在外部上下文时返回）
   */
  externalSessionId?: string
  sessionOptions?: AcpConfigValues
  activity?: ConversationActivity1
}
/**
 * 会话级代理配置覆盖映射（optionId -> value）
 */
export interface AcpConfigValues {
  [k: string]: string
}
/**
 * 会话最新任务或实时运行状态的轻量投影，供侧栏、左轨与筛选使用
 */
export interface ConversationActivity1 {
  status: ConversationActivityStatus
  runId: string
  updatedAt: string
  tool?: ConversationActivityTool
  summary?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Message".
 */
export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  /**
   * 助手回复的思考过程文本，省略表示无思考过程
   */
  thinking?: string
  createdAt: string
  status: 'streaming' | 'complete' | 'interrupted'
  /**
   * 未完成助手回复的任务终态。steered 表示正文流式输出期间被后续补充平滑转向；缺省表示消息正常、仍在生成或没有可用的历史任务状态。
   */
  finishReason?: 'cancelled' | 'steered' | 'failed' | 'interrupted'
  toolSteps?: ToolSteps
  process?: ProcessEntries
  /**
   * 用户消息的附件，遵循提交时的顺序
   */
  attachments?: MessageAttachment[]
}
/**
 * 只读工具的结构化查询与范围参数，供过程轨迹回看
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ToolStepInput".
 */
export interface ToolStepInput {
  query?: string
  regex?: boolean
  include?: string
  pattern?: string
  startLine?: number
  lineCount?: number
}
/**
 * MCP 工具调用步骤的结构化元信息与截断参数预览
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpToolStepMeta".
 */
export interface McpToolStepMeta {
  serverId: Identifier
  serverName: string
  toolName: string
  argsPreview?: string
  argsTruncated?: boolean
  readOnlyHint?: boolean
  destructiveHint?: boolean
}
/**
 * ACP 外部代理工具调用步骤的结构化元信息与截断输入预览
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpToolStepMeta".
 */
export interface AcpToolStepMeta {
  profileId: Identifier
  profileName: string
  toolName: string
  title: string
  kind?: string
  /**
   * @maxItems 12
   */
  locations?: string[]
  inputPreview?: string
  inputTruncated?: boolean
}
/**
 * ACP 外部代理下发的单条权限审批选项
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpPermissionOption".
 */
export interface AcpPermissionOption {
  optionId: string
  name: string
  kind?: string
}
/**
 * Agent 在工具调用前输出的简短意图过渡句，或流式生成中的待定草稿
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProcessNoteEntry".
 */
export interface ProcessNoteEntry {
  kind: 'note'
  id: Identifier
  text: string
  startedAt?: string
  /**
   * 流式期间该段文本尚未确定归属（过渡句或最终答复）时为 true；定格或终态时省略
   */
  active?: boolean
}
/**
 * 用户在活动任务执行途中提交的同轮插话转向锚点
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProcessSteerEntry".
 */
export interface ProcessSteerEntry {
  kind: 'steer'
  id: Identifier
  text: string
  createdAt?: string
  delivery?: ProcessSteerDelivery
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "MessageAttachment".
 */
export interface MessageAttachment {
  name: string
  mimeType: AttachmentMimeType
  /**
   * 原始文件字节数
   */
  size: number
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "RunAttachment".
 */
export interface RunAttachment {
  /**
   * 文件名，拒绝路径分隔符和控制字符
   */
  name: string
  mimeType: AttachmentMimeType
  /**
   * 原始文件的标准带填充 Base64。文本须为 UTF-8，图片须符合声明的文件格式。
   */
  data: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "CreateRunSteerRequest".
 */
export interface CreateRunSteerRequest {
  /**
   * 同轮直接插话正文，trim 后不可为空
   */
  text: string
  requestId: RunRequestId
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "CreateRunSteerResponse".
 */
export interface CreateRunSteerResponse {
  delivery: ProcessSteerDelivery
  entry: ProcessSteerEntry
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ApprovalRequest".
 */
export interface ApprovalRequest {
  approvalId: ApprovalId
  decision: 'approve' | 'reject'
  /**
   * ACP 多选审批时显式选择的目标 optionId；省略时按 decision 回退匹配
   */
  optionId?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Run".
 */
export interface Run {
  id: string
  conversationId: string
  status: RunStatus
  createdAt: string
  updatedAt: string
  error?: string
  errorCode?: string
  target?: ModelRef
  /**
   * 本次任务实际生效的思考等级
   */
  thinkingLevel?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  /**
   * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
   */
  executionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  mcpServerIds?: McpServerIds
  /**
   * 统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）
   */
  agentId?: string
  /**
   * 首发草稿接纳和发送恢复返回实际接纳的发送标识
   */
  requestId?: string
}
/**
 * 当前会话有效执行代理的能力集，用于统一驱动界面与校验
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "SessionCapabilities".
 */
export interface SessionCapabilities {
  /**
   * workspace_tiers 表示三档工作区权限；approval_gate 表示逐次确认/自动放行二态审批门控
   */
  approvalModel: 'workspace_tiers' | 'approval_gate'
  supportsImages: boolean
  supportsMcp: boolean
  supportsMcpHttp: boolean
  supportsRegenerate: boolean
}
/**
 * 会话执行代理的统一权威状态视图
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "SessionView".
 */
export interface SessionView {
  agent: {
    id: AgentId
    kind: 'pi' | 'acp'
    label: string
    preset?: AcpPresetKind
  }
  ready: boolean
  unavailableReason?: string
  recoveryTarget?: 'models' | 'acp'
  capabilities: SessionCapabilities
  /**
   * 当前会话可调整的代理配置项列表（如模型、思考等级或协作模式）
   *
   * @maxItems 16
   */
  options?: AcpConfigOption[]
}
/**
 * ACP 外部代理声明的会话级单选配置项（如模型、思考等级或协作模式）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpConfigOption".
 */
export interface AcpConfigOption {
  id: string
  name: string
  category?: string
  description?: string
  currentValue: string
  /**
   * @maxItems 100
   */
  options: AcpConfigOptionChoice[]
}
/**
 * ACP 会话级配置项的单个可选值
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpConfigOptionChoice".
 */
export interface AcpConfigOptionChoice {
  value: string
  name: string
  description?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "SetConversationOptionRequest".
 */
export interface SetConversationOptionRequest {
  optionId: string
  value: string
}
/**
 * run 非空时 conversationId 必须等于 conversation.id；由语义校验检查
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConversationSnapshot".
 */
export interface ConversationSnapshot {
  conversation: Conversation
  messages: Message[]
  run: Run | null
  sequence: Sequence
  model?: ModelStatus1
  session?: SessionView
}
/**
 * 仅内置 Pi 会话返回模型状态，外部 ACP 会话省略此字段
 */
export interface ModelStatus1 {
  selection: ModelRef | null
  target: ModelRef | null
  model: {
    provider: string
    id: string
  }
  configured: boolean
  /**
   * 当前模型支持图片输入，缺省视为不支持
   */
  supportsImages?: boolean
  /**
   * 当前模型支持的思考等级，按规范顺序排列；缺省或为空表示不支持思考调节
   *
   * @maxItems 7
   */
  thinkingLevels?: ThinkingLevel[]
  reason?: string
  authMode?: 'chatgpt'
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "StartRunRequest".
 */
export interface StartRunRequest {
  /**
   * 原始 UTF-16 长度最多 32000。保存和幂等比较前 trim。有附件时可为空。
   */
  message: string
  requestId: RunRequestId
  expectedTarget?: ModelRef
  /**
   * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
   */
  expectedExecutionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  expectedMcpServerIds?: McpServerIds
  thinkingLevel?: ThinkingLevel
  /**
   * 显式指定要取代的当前活动任务标识，仅在非 applying 阶段允许直接追问取代
   */
  supersedeRunId?: string
  /**
   * 普通对话可附加 UTF-8 文本或当前模型支持的图片。附件总量和单个文本附件限额见 x-attachment-limits。
   *
   * @minItems 1
   * @maxItems 4
   */
  attachments?: RunAttachment[]
}
/**
 * 新建会话时的初始会话级代理配置覆盖
 */
export interface AcpConfigValues1 {
  [k: string]: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "RegenerateRunRequest".
 */
export interface RegenerateRunRequest {
  requestId: RunRequestId
  expectedTarget?: ModelRef
  thinkingLevel?: ThinkingLevel
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "MovePinnedConversationRequest".
 */
export interface MovePinnedConversationRequest {
  targetId: Identifier
  position: 'before' | 'after'
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "CreateConversationRequest".
 */
export interface CreateConversationRequest {
  selection?: ModelRef
  projectId?: Identifier
  /**
   * 项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）
   */
  executionMode?: 'read_only' | 'auto_edit' | 'full_auto'
  mcpServerIds?: McpServerIds
  /**
   * 统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）
   */
  agentId?: string
  sessionOptions?: AcpConfigValues2
}
/**
 * 新建会话时的初始会话级代理配置覆盖
 */
export interface AcpConfigValues2 {
  [k: string]: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ApiError".
 */
export interface ApiError {
  error: {
    code: string
    message: string
  }
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelDefinitionInput".
 */
export interface ModelDefinitionInput {
  id: ModelId
  name?: ModelId
  /**
   * 供应商模型支持图片输入，缺省视为不支持
   */
  supportsImages?: boolean
  /**
   * 供应商模型支持的思考等级，缺省或为空表示不支持思考调节；由领域规范化去重排序
   *
   * @maxItems 7
   */
  thinkingLevels?: ThinkingLevel[]
  contextWindow?: number
  /**
   * 缺省为 min(4096, contextWindow)，不得超过上下文；由领域规范化检查
   */
  maxOutputTokens?: number
}
/**
 * 缺省为空；只有 openai-chat 可以使用非空兼容选项
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "Compatibility".
 */
export interface Compatibility {
  maxTokensField?: 'max_tokens' | 'max_completion_tokens'
  supportsDeveloperRole?: boolean
  supportsReasoningEffort?: boolean
  supportsUsageInStreaming?: boolean
  supportsStore?: boolean
  thinkingFormat?: ThinkingFormat
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ConnectionConfigInput".
 */
export interface ConnectionConfigInput {
  vendor?: string
  name: string
  protocol: Protocol
  /**
   * HTTP(S) 地址，无用户名、密码、查询和片段；解析后移除末尾斜杠
   */
  baseUrl: string
  /**
   * none 仅适用于 OpenAI 兼容协议
   */
  authentication: 'api-key' | 'none'
  /**
   * @maxItems 200
   */
  models: ModelDefinitionInput[]
  compatibility?: Compatibility
}
/**
 * 值按字面量处理。缺省保留，空对象清除。拒绝 Host、Content-Length、Connection、
 * Transfer-Encoding、Proxy-Authorization、__proto__、constructor、prototype（忽略大小写），
 * 请求头仅用于写入。
 *
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "CredentialHeaders".
 */
export interface CredentialHeaders {
  [k: string]: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "CreateChatGPTProviderRequest".
 */
export interface CreateChatGPTProviderRequest {
  kind: 'chatgpt'
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ChatGPTProfile".
 */
export interface ChatGPTProfile {
  id: Identifier
  name: string
  status: 'signed_out' | 'connected' | 'reauth_required' | 'authorizing' | 'busy'
  planUsage: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProvidersState".
 */
export interface ProvidersState {
  defaultSelection: ModelRef | null
  instances: ProviderInstanceView[]
  chatgpt: {
    enabled: boolean
    pendingLogin?: ChatGPTLogin & {
      status?: 'pending'
    }
  }
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ModelAdapterView".
 */
export interface ModelAdapterView {
  id: Protocol
  name: string
  /**
   * @minItems 1
   */
  authentication: ('api-key' | 'none')[]
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ProviderTestRequest".
 */
export interface ProviderTestRequest {
  modelId: ModelId
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "ChatGPTModel".
 */
export interface ChatGPTModel {
  id: string
  name: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "LogoutResult".
 */
export interface LogoutResult {
  revoked: boolean
}
/**
 * 本地 Stdio MCP 进程的附加环境变量，值按字面量保存，不插值宿主机环境。
 * 缺省保留已有值，空对象清除；仅用于写入。
 *
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpEnvVars".
 */
export interface McpEnvVars {
  [k: string]: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpStdioTransportInput".
 */
export interface McpStdioTransportInput {
  type: 'stdio'
  command: string
  /**
   * @maxItems 64
   */
  args?: string[]
  cwd?: string
  env?: McpEnvVars
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpHttpTransportInput".
 */
export interface McpHttpTransportInput {
  type: 'http'
  /**
   * Streamable HTTP 端点 URL（http/https，无内嵌用户名和密码）
   */
  url: string
  headers?: CredentialHeaders
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpStdioTransportView".
 */
export interface McpStdioTransportView {
  type: 'stdio'
  command: string
  args: string[]
  cwd?: string
  hasEnv: boolean
  envKeys: string[]
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpHttpTransportView".
 */
export interface McpHttpTransportView {
  type: 'http'
  url: string
  hasHeaders: boolean
  headerNames: string[]
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpToolAnnotations".
 */
export interface McpToolAnnotations {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpToolSummary".
 */
export interface McpToolSummary {
  name: string
  title?: string
  description?: string
  annotations?: McpToolAnnotations
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "SaveMcpServerRequest".
 */
export interface SaveMcpServerRequest {
  name: string
  description?: string
  enabled?: boolean
  transport: McpTransportInput
  timeoutSeconds?: number
  approvalPolicy?: McpApprovalPolicy
  /**
   * @maxItems 200
   */
  disabledTools?: string[]
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpServerView".
 */
export interface McpServerView {
  id: Identifier
  revision: number
  name: string
  description?: string
  enabled: boolean
  transport: McpTransportView
  timeoutSeconds: number
  approvalPolicy: McpApprovalPolicy
  disabledTools: string[]
  status: McpServerStatus
  lastError?: string
  tools: McpToolSummary[]
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "McpServersState".
 */
export interface McpServersState {
  enabled: boolean
  stdioEnabled: boolean
  servers: McpServerView[]
}
/**
 * 本地 ACP 代理进程的附加环境变量，值按字面量保存，不插值宿主机环境。
 * 缺省保留已有值，空对象清除；仅用于写入。
 *
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpEnvVars".
 */
export interface AcpEnvVars {
  [k: string]: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "SaveAcpAgentRequest".
 */
export interface SaveAcpAgentRequest {
  name: string
  preset: AcpPresetKind
  enabled?: boolean
  command: string
  /**
   * @maxItems 64
   */
  args?: string[]
  env?: AcpEnvVars
  timeoutMs?: number
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpAgentView".
 */
export interface AcpAgentView {
  id: Identifier
  name: string
  preset: AcpPresetKind
  enabled: boolean
  command: string
  args: string[]
  hasEnv: boolean
  envKeys: string[]
  timeoutMs: number
  status: AcpAgentStatus
  agentName?: string
  agentVersion?: string
  supportsLoadSession?: boolean
  supportsImages?: boolean
  /**
   * 该 ACP 代理是否声明支持 HTTP 传输类型的 MCP 服务器透传
   */
  supportsMcpHttp?: boolean
  /**
   * 最近一次连接探测或真实会话缓存的代理配置项，供草稿态预先选择
   *
   * @maxItems 16
   */
  configOptions?: AcpConfigOption[]
  lastError?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpAgentsState".
 */
export interface AcpAgentsState {
  enabled: boolean
  profiles: AcpAgentView[]
}
/**
 * 会话级代理配置覆盖映射（optionId -> value）
 *
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "AcpConfigValues".
 */
export interface AcpConfigValues3 {
  [k: string]: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceTreeEntry".
 */
export interface WorkspaceTreeEntry {
  name: string
  path: WorkspacePath
  kind: WorkspaceTreeEntryKind
  size?: number
  locked?: boolean
  lockedReason?: string
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceTreeResponse".
 */
export interface WorkspaceTreeResponse {
  path: WorkspacePath
  entries: WorkspaceTreeEntry[]
  truncated: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceFileResponse".
 */
export interface WorkspaceFileResponse {
  path: WorkspacePath
  content: string
  language: string
  lineCount: number
  bytes: number
  truncated: boolean
  eol: WorkspaceFileEol
  binary: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceSearchMatch".
 */
export interface WorkspaceSearchMatch {
  path: WorkspacePath
  line: number
  text: string
  matchStart: number
  matchEnd: number
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceSearchResponse".
 */
export interface WorkspaceSearchResponse {
  query: string
  path: WorkspacePath
  matches: WorkspaceSearchMatch[]
  truncated: boolean
  incomplete: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceGitEntry".
 */
export interface WorkspaceGitEntry {
  path: WorkspacePath
  status: WorkspaceGitFileStatus
  staged: boolean
  unstaged: boolean
  originalPath?: WorkspacePath
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceGitStatusResponse".
 */
export interface WorkspaceGitStatusResponse {
  available: boolean
  reason?: WorkspaceGitUnavailableReason
  branch?: string
  headShort?: string
  entries: WorkspaceGitEntry[]
  truncated: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "WorkspaceGitDiffResponse".
 */
export interface WorkspaceGitDiffResponse {
  path: WorkspacePath
  scope: WorkspaceGitDiffScope
  status: WorkspaceGitFileStatus
  diff: string
  truncated: boolean
  binary: boolean
}
/**
 * This interface was referenced by `HttpSchemas`'s JSON-Schema
 * via the `definition` "HttpPathParameters".
 */
export interface HttpPathParameters {
  updateProject: {
    id: string
  }
  deleteProject: {
    id: string
  }
  getWorkspaceTree: {
    id: string
  }
  getWorkspaceFile: {
    id: string
  }
  searchWorkspace: {
    id: string
  }
  getWorkspaceGitStatus: {
    id: string
  }
  getWorkspaceGitDiff: {
    id: string
  }
  getConversation: {
    id: string
  }
  updateConversation: {
    id: string
  }
  deleteConversation: {
    id: string
  }
  movePinnedConversation: {
    id: string
  }
  selectConversationModel: {
    id: string
  }
  setConversationOption: {
    id: string
  }
  startRun: {
    id: string
  }
  getSubmittedRun: {
    id: string
    requestId: string
  }
  getDraftRun: {
    id: string
  }
  regenerateRun: {
    id: string
  }
  streamRunEvents: {
    id: string
  }
  cancelRun: {
    id: string
  }
  decideApproval: {
    id: string
  }
  createRunSteer: {
    id: string
  }
  updateProvider: {
    id: string
  }
  deleteProvider: {
    id: string
  }
  listProviderModels: {
    id: string
  }
  refreshProviderModels: {
    id: string
  }
  testProvider: {
    id: string
  }
  beginProviderLogin: {
    id: string
  }
  logoutProvider: {
    id: string
  }
  getLoginAttempt: {
    id: string
  }
  cancelLoginAttempt: {
    id: string
  }
  updateMcpServer: {
    id: string
  }
  deleteMcpServer: {
    id: string
  }
  testMcpServer: {
    id: string
  }
  reconnectMcpServer: {
    id: string
  }
  updateAcpAgent: {
    id: string
  }
  deleteAcpAgent: {
    id: string
  }
  testAcpAgent: {
    id: string
  }
}
