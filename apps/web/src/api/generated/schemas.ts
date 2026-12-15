/**
 * Generated from api/openapi.yaml by Orval. DO NOT EDIT.
 * Run pnpm run generate:client.
 */
import * as zod from 'zod'

export const ApiVersion = zod.literal(1)

export type ApiVersion = zod.input<typeof ApiVersion>
export type ApiVersionOutput = zod.output<typeof ApiVersion>

export const ServiceVersionInfo = zod
  .object({
    apiVersion: zod.number(),
  })
  .describe('在完整元数据校验前识别版本不兼容，仅用于协议诊断')

export type ServiceVersionInfo = zod.input<typeof ServiceVersionInfo>
export type ServiceVersionInfoOutput = zod.output<typeof ServiceVersionInfo>

export const IdentifierRegExp = new RegExp('^[A-Za-z0-9_-]{1,128}$')

export const Identifier = zod.string().regex(IdentifierRegExp)

export type Identifier = zod.input<typeof Identifier>
export type IdentifierOutput = zod.output<typeof Identifier>

export const AgentIdRegExp = new RegExp('^(?:builtin:pi|acp:[A-Za-z0-9_-]{1,128})$')

export const AgentId = zod
  .string()
  .regex(AgentIdRegExp)
  .describe('统一执行代理标识：builtin:pi（内置 Pi）或 acp:<profileId>（外部 ACP 代理）')

export type AgentId = zod.input<typeof AgentId>
export type AgentIdOutput = zod.output<typeof AgentId>

export const ModelIdRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')

export const ModelId = (() => {
  const raw = 200
  return zod
    .stringFormat('utf16-length', ModelIdRegExp)
    .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
})().describe('原始 UTF-16 长度最多 200，拒绝控制字符，解析后去除首尾空白')

export type ModelId = zod.input<typeof ModelId>
export type ModelIdOutput = zod.output<typeof ModelId>

export const ModelRef = zod.object({
  instanceId: Identifier,
  modelId: ModelId,
})

export type ModelRef = zod.input<typeof ModelRef>
export type ModelRefOutput = zod.output<typeof ModelRef>

export const ModelBinding = zod.object({
  instanceId: Identifier,
  modelId: zod.union([ModelId, zod.null()]),
})

export type ModelBinding = zod.input<typeof ModelBinding>
export type ModelBindingOutput = zod.output<typeof ModelBinding>

export const ThinkingLevel = zod.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

export type ThinkingLevel = zod.input<typeof ThinkingLevel>
export type ThinkingLevelOutput = zod.output<typeof ThinkingLevel>

export const modelStatusThinkingLevelsMax = 7

export const ModelStatus = zod.object({
  selection: zod.union([ModelRef, zod.null()]),
  target: zod.union([ModelRef, zod.null()]),
  model: zod.object({
    provider: zod.string(),
    id: zod.string(),
  }),
  configured: zod.boolean(),
  supportsImages: zod.boolean().exactOptional().describe('当前模型支持图片输入，缺省视为不支持'),
  thinkingLevels: zod
    .array(ThinkingLevel)
    .max(modelStatusThinkingLevelsMax)
    .exactOptional()
    .describe('当前模型支持的思考等级，按规范顺序排列；缺省或为空表示不支持思考调节'),
  reason: zod.string().exactOptional(),
  authMode: zod.literal('chatgpt').exactOptional(),
})

export type ModelStatus = zod.input<typeof ModelStatus>
export type ModelStatusOutput = zod.output<typeof ModelStatus>

export const ServiceMeta = ModelStatus.and(
  zod.object({
    apiVersion: ApiVersion,
    engine: zod.enum(['pi', 'mock']),
    capabilities: zod.object({
      tools: zod.boolean(),
      editFiles: zod.boolean().exactOptional().describe('支持经单次审批创建、修改或删除工作区文件'),
      runCommands: zod.boolean().exactOptional().describe('支持经单次审批从工作区启动本机命令'),
      mcp: zod.boolean().exactOptional().describe('支持配置与勾选 MCP 工具服务器'),
      mcpStdio: zod.boolean().exactOptional().describe('支持配置与启动本地 Stdio MCP 服务器'),
      acp: zod.boolean().exactOptional().describe('支持通过 ACP 协议接入外部代理实现'),
    }),
  }),
)

export type ServiceMeta = zod.input<typeof ServiceMeta>
export type ServiceMetaOutput = zod.output<typeof ServiceMeta>

export const ProjectShortNameRegExp = new RegExp('^[^\\s\\p{Cc}]{1,2}$', 'u')

export const ProjectShortName = zod.string().regex(ProjectShortNameRegExp)

export type ProjectShortName = zod.input<typeof ProjectShortName>
export type ProjectShortNameOutput = zod.output<typeof ProjectShortName>

export const ProjectColor = zod.enum(['pine', 'slate', 'ochre', 'plum', 'rust', 'moss'])

export type ProjectColor = zod.input<typeof ProjectColor>
export type ProjectColorOutput = zod.output<typeof ProjectColor>

export const ExecutionMode = zod
  .enum(['read_only', 'auto_edit', 'full_auto'])
  .describe(
    '项目会话执行权限模式：read_only（只读）、auto_edit（自动编辑，默认，新建与编辑文件自动生效，删除与命令仍需确认）、full_auto（全自动）',
  )

export type ExecutionMode = zod.input<typeof ExecutionMode>
export type ExecutionModeOutput = zod.output<typeof ExecutionMode>

export const McpServerIdsMax = 32

export const McpServerIds = zod
  .array(Identifier)
  .max(McpServerIdsMax)
  .describe('勾选的 MCP 服务器 ID 列表，写入时自动去重')

export type McpServerIds = zod.input<typeof McpServerIds>
export type McpServerIdsOutput = zod.output<typeof McpServerIds>

export const Project = zod.object({
  id: Identifier,
  name: zod.string().describe('显示名称，默认取工作区目录名'),
  workspaceName: zod.string().describe('工作区目录名'),
  shortName: ProjectShortName.exactOptional(),
  color: ProjectColor.exactOptional(),
  executionMode: ExecutionMode.exactOptional().describe(
    '项目新建会话的默认执行权限模式，省略时跟随平台默认（Windows 为 auto_edit，其余平台为 read_only）',
  ),
  mcpServerIds: McpServerIds.exactOptional(),
  defaultAgentId: AgentId.exactOptional().describe(
    '项目新建会话默认使用的执行代理标识，省略表示使用内置 Pi（builtin:pi）',
  ),
})

export type Project = zod.input<typeof Project>
export type ProjectOutput = zod.output<typeof Project>

export const Projects = zod.array(Project)

export type Projects = zod.input<typeof Projects>
export type ProjectsOutput = zod.output<typeof Projects>

export const ProjectNameRegExp = new RegExp('\\S')

export const ProjectName = (() => {
  const trimmed = 80
  return zod
    .stringFormat('utf16-length', ProjectNameRegExp)
    .refine((value) => value.trim().length <= trimmed, {
      error: 'trimmed UTF-16 length exceeds the contract limit',
    })
})()

export type ProjectName = zod.input<typeof ProjectName>
export type ProjectNameOutput = zod.output<typeof ProjectName>

export const UpdateProjectRequest = zod.object({
  name: ProjectName.exactOptional(),
  shortName: zod
    .union([ProjectShortName, zod.null()])
    .exactOptional()
    .describe('自定义短名，null 恢复自动生成'),
  color: zod
    .union([ProjectColor, zod.null()])
    .exactOptional()
    .describe('自定义色标，null 恢复自动生成'),
  executionMode: zod
    .union([ExecutionMode, zod.null()])
    .exactOptional()
    .describe('项目新建会话的默认执行权限模式，null 恢复平台默认'),
  mcpServerIds: McpServerIds.exactOptional(),
  defaultAgentId: zod
    .union([AgentId, zod.null()])
    .exactOptional()
    .describe('项目新建会话默认使用的执行代理标识，null 恢复使用内置 Pi'),
})

export type UpdateProjectRequest = zod.input<typeof UpdateProjectRequest>
export type UpdateProjectRequestOutput = zod.output<typeof UpdateProjectRequest>

export const ConversationActivityStatus = zod.enum([
  'running',
  'waiting_approval',
  'cancelling',
  'completed',
  'failed',
  'interrupted',
])

export type ConversationActivityStatus = zod.input<typeof ConversationActivityStatus>
export type ConversationActivityStatusOutput = zod.output<typeof ConversationActivityStatus>

export const ConversationActivityTool = zod.enum([
  'list_files',
  'find_files',
  'search_text',
  'read_file',
  'edit_file',
  'create_file',
  'delete_file',
  'run_command',
  'mcp_tool',
  'acp_tool',
])

export type ConversationActivityTool = zod.input<typeof ConversationActivityTool>
export type ConversationActivityToolOutput = zod.output<typeof ConversationActivityTool>

export const conversationActivitySummaryMax = 120

export const ConversationActivity = zod
  .object({
    status: ConversationActivityStatus,
    runId: zod.string(),
    updatedAt: zod.string(),
    tool: ConversationActivityTool.exactOptional(),
    summary: zod.string().max(conversationActivitySummaryMax).exactOptional(),
  })
  .describe('会话最新任务或实时运行状态的轻量投影，供侧栏、左轨与筛选使用')

export type ConversationActivity = zod.input<typeof ConversationActivity>
export type ConversationActivityOutput = zod.output<typeof ConversationActivity>

export const ConversationActivityEvent = zod
  .object({
    apiVersion: ApiVersion,
  })
  .and(
    zod.union([
      zod.object({
        type: zod.literal('activity.snapshot'),
        items: zod.array(
          zod.object({
            conversationId: zod.string(),
            activity: ConversationActivity,
          }),
        ),
      }),
      zod.object({
        type: zod.literal('activity.updated'),
        conversationId: zod.string(),
        activity: zod.union([ConversationActivity, zod.null()]),
      }),
    ]),
  )

export type ConversationActivityEvent = zod.input<typeof ConversationActivityEvent>
export type ConversationActivityEventOutput = zod.output<typeof ConversationActivityEvent>

export const acpConfigValuesTwoRegExpOne = new RegExp('^[^\\u0000-\\u001f\\u007f]*$')

export const AcpConfigValues = (() => {
  const allowedPattern = '^[A-Za-z0-9_.:-]{1,128}$'
  const forbiddenPattern =
    '^(?:__[Pp][Rr][Oo][Tt][Oo]__|[Cc][Oo][Nn][Ss][Tt][Rr][Uu][Cc][Tt][Oo][Rr]|[Pp][Rr][Oo][Tt][Oo][Tt][Yy][Pp][Ee])$'
  const maxProperties = 16
  return zod.unknown().refine(
    (value) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const names = Object.keys(value)
      const allowed = new RegExp(allowedPattern, 'u')
      const forbidden = new RegExp(forbiddenPattern, 'u')
      return (
        names.length <= maxProperties &&
        names.every((name) => allowed.test(name) && !forbidden.test(name))
      )
    },
    { error: '自定义请求头名称或内容无效' },
  )
})()
  .and(
    zod.record(
      zod.string(),
      (() => {
        const raw = 256
        return zod
          .stringFormat('utf16-length', acpConfigValuesTwoRegExpOne)
          .min(1)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    ),
  )
  .describe('会话级代理配置覆盖映射（optionId -> value）')

export type AcpConfigValues = zod.input<typeof AcpConfigValues>
export type AcpConfigValuesOutput = zod.output<typeof AcpConfigValues>

export const Conversation = zod.object({
  id: zod.string(),
  title: zod.string(),
  createdAt: zod.string(),
  updatedAt: zod.string(),
  pinned: zod.boolean().exactOptional().describe('置顶状态，省略时视为未置顶'),
  selection: ModelRef.exactOptional(),
  binding: ModelBinding.exactOptional(),
  agent: zod
    .object({
      projectId: Identifier,
      workspaceName: zod.string().describe('工作区目录名'),
      executionMode: ExecutionMode.exactOptional().describe(
        '项目会话执行权限模式，省略时视为 auto_edit',
      ),
    })
    .exactOptional(),
  mcpServerIds: McpServerIds.exactOptional(),
  agentId: AgentId.exactOptional().describe('会话所属执行代理标识，省略时视为 builtin:pi'),
  externalSessionId: zod
    .string()
    .exactOptional()
    .describe('外部代理会话绑定 ID（存在外部上下文时返回）'),
  sessionOptions: AcpConfigValues.exactOptional().describe(
    '会话级代理配置覆盖映射（optionId -> value）',
  ),
  activity: ConversationActivity.exactOptional().describe(
    '会话最新非取消任务或实时运行状态的轻量投影，无任务或已取消时省略',
  ),
})

export type Conversation = zod.input<typeof Conversation>
export type ConversationOutput = zod.output<typeof Conversation>

export const Conversations = zod.array(Conversation)

export type Conversations = zod.input<typeof Conversations>
export type ConversationsOutput = zod.output<typeof Conversations>

export const toolStepInputQueryMax = 256

export const toolStepInputIncludeMax = 256

export const toolStepInputPatternMax = 256

export const toolStepInputStartLineMax = 262144

export const toolStepInputLineCountMax = 400

export const ToolStepInput = zod
  .object({
    query: zod.string().max(toolStepInputQueryMax).exactOptional(),
    regex: zod.boolean().exactOptional(),
    include: zod.string().max(toolStepInputIncludeMax).exactOptional(),
    pattern: zod.string().max(toolStepInputPatternMax).exactOptional(),
    startLine: zod.int().min(1).max(toolStepInputStartLineMax).exactOptional(),
    lineCount: zod.int().min(1).max(toolStepInputLineCountMax).exactOptional(),
  })
  .describe('只读工具的结构化查询与范围参数，供过程轨迹回看')

export type ToolStepInput = zod.input<typeof ToolStepInput>
export type ToolStepInputOutput = zod.output<typeof ToolStepInput>

export const mcpToolStepMetaServerNameMax = 100

export const mcpToolStepMetaToolNameMax = 200

export const mcpToolStepMetaArgsPreviewMax = 16384

export const McpToolStepMeta = zod
  .object({
    serverId: Identifier,
    serverName: zod.string().max(mcpToolStepMetaServerNameMax),
    toolName: zod.string().max(mcpToolStepMetaToolNameMax),
    argsPreview: zod.string().max(mcpToolStepMetaArgsPreviewMax).exactOptional(),
    argsTruncated: zod.boolean().exactOptional(),
    readOnlyHint: zod.boolean().exactOptional(),
    destructiveHint: zod.boolean().exactOptional(),
  })
  .describe('MCP 工具调用步骤的结构化元信息与截断参数预览')

export type McpToolStepMeta = zod.input<typeof McpToolStepMeta>
export type McpToolStepMetaOutput = zod.output<typeof McpToolStepMeta>

export const acpToolStepMetaProfileNameMax = 100

export const acpToolStepMetaToolNameMax = 200

export const acpToolStepMetaTitleMax = 300

export const acpToolStepMetaKindMax = 64

export const acpToolStepMetaLocationsItemMax = 1024

export const acpToolStepMetaLocationsMax = 12

export const acpToolStepMetaInputPreviewMax = 16384

export const AcpToolStepMeta = zod
  .object({
    profileId: Identifier,
    profileName: zod.string().max(acpToolStepMetaProfileNameMax),
    toolName: zod.string().max(acpToolStepMetaToolNameMax),
    title: zod.string().max(acpToolStepMetaTitleMax),
    kind: zod.string().max(acpToolStepMetaKindMax).exactOptional(),
    locations: zod
      .array(zod.string().max(acpToolStepMetaLocationsItemMax))
      .max(acpToolStepMetaLocationsMax)
      .exactOptional(),
    inputPreview: zod.string().max(acpToolStepMetaInputPreviewMax).exactOptional(),
    inputTruncated: zod.boolean().exactOptional(),
  })
  .describe('ACP 外部代理工具调用步骤的结构化元信息与截断输入预览')

export type AcpToolStepMeta = zod.input<typeof AcpToolStepMeta>
export type AcpToolStepMetaOutput = zod.output<typeof AcpToolStepMeta>

export const ApprovalIdRegExp = new RegExp(
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
)

export const ApprovalId = zod.string().regex(ApprovalIdRegExp)

export type ApprovalId = zod.input<typeof ApprovalId>
export type ApprovalIdOutput = zod.output<typeof ApprovalId>

export const acpPermissionOptionOptionIdMax = 128

export const acpPermissionOptionNameMax = 120

export const acpPermissionOptionKindMax = 64

export const AcpPermissionOption = zod
  .object({
    optionId: zod.string().min(1).max(acpPermissionOptionOptionIdMax),
    name: zod.string().min(1).max(acpPermissionOptionNameMax),
    kind: zod.string().max(acpPermissionOptionKindMax).exactOptional(),
  })
  .describe('ACP 外部代理下发的单条权限审批选项')

export type AcpPermissionOption = zod.input<typeof AcpPermissionOption>
export type AcpPermissionOptionOutput = zod.output<typeof AcpPermissionOption>

export const ToolStepsMax = 200

export const toolStepsItemPathMax = 1024

export const toolStepsItemSummaryMax = 120

export const toolStepsItemDurationMsMin = 0

export const toolStepsItemAppliedDiffMax = 16384

export const toolStepsItemCreateDirsItemMax = 1024

export const toolStepsItemCreateDirsMax = 32

export const toolStepsItemCommandProgramMax = 4096

export const toolStepsItemCommandArgsItemMax = 4096

export const toolStepsItemCommandArgsMax = 64

export const toolStepsItemOutputMax = 16384

export const toolStepsItemApprovalOneOptionsMax = 8

export const toolStepsItemApprovalOneDiffMax = 16384

export const toolStepsItemApprovalTwoDiffMax = 16384

export const toolStepsItemApprovalThreeProgramMax = 4096

export const toolStepsItemApprovalThreeArgsItemMax = 4096

export const toolStepsItemApprovalThreeArgsMax = 64

export const ToolSteps = zod
  .array(
    zod.object({
      tool: zod.enum([
        'list_files',
        'find_files',
        'search_text',
        'read_file',
        'edit_file',
        'create_file',
        'delete_file',
        'run_command',
        'mcp_tool',
        'acp_tool',
      ]),
      path: zod
        .string()
        .max(toolStepsItemPathMax)
        .exactOptional()
        .describe('工作区相对路径或命令的相对工作目录'),
      input: ToolStepInput.exactOptional(),
      mcp: McpToolStepMeta.exactOptional(),
      acp: AcpToolStepMeta.exactOptional(),
      status: zod.enum([
        'running',
        'waiting_approval',
        'applying',
        'completed',
        'rejected',
        'superseded',
        'failed',
        'interrupted',
      ]),
      summary: zod.string().max(toolStepsItemSummaryMax).exactOptional(),
      startedAt: zod
        .string()
        .exactOptional()
        .describe('步骤开始执行时的 ISO 8601 时间戳，用于并发步骤合并计算墙钟耗时'),
      durationMs: zod
        .int()
        .min(toolStepsItemDurationMsMin)
        .exactOptional()
        .describe('步骤有效执行耗时（毫秒，不含等待审批时间）'),
      appliedDiff: zod
        .string()
        .max(toolStepsItemAppliedDiffMax)
        .exactOptional()
        .describe('文件操作确认成功后保留的补丁，UTF-8 字节数最多 16 KiB'),
      diffTruncated: zod
        .boolean()
        .exactOptional()
        .describe('审批预览或已保留补丁因超过 16 KiB 而被截断时为 true'),
      createDirs: zod
        .array(zod.string().max(toolStepsItemCreateDirsItemMax))
        .max(toolStepsItemCreateDirsMax)
        .exactOptional()
        .describe('create_file 将一并创建的工作区相对父目录列表'),
      command: zod
        .object({
          program: zod
            .string()
            .max(toolStepsItemCommandProgramMax)
            .describe('解析后的本机可执行文件路径'),
          args: zod
            .array(zod.string().max(toolStepsItemCommandArgsItemMax))
            .max(toolStepsItemCommandArgsMax),
          via: zod
            .enum(['exe', 'node_shim', 'cmd_script'])
            .exactOptional()
            .describe('命令启动方式：原生 exe、无 shell 的 Node shim 或受控 cmd 脚本'),
        })
        .exactOptional()
        .describe('命令步骤已解析的可执行文件与参数，审批结束或完成后保留供回看'),
      output: zod
        .string()
        .max(toolStepsItemOutputMax)
        .exactOptional()
        .describe('命令或 MCP 工具执行结束后保留的脱敏输出摘要，UTF-8 字节数最多 16 KiB'),
      approval: zod
        .union([
          zod.object({
            id: ApprovalId,
            acp: AcpToolStepMeta,
            options: zod
              .array(AcpPermissionOption)
              .max(toolStepsItemApprovalOneOptionsMax)
              .exactOptional(),
            diff: zod
              .string()
              .max(toolStepsItemApprovalOneDiffMax)
              .exactOptional()
              .describe('ACP 代理在审批预览中携带的文件补丁，UTF-8 字节数最多 16 KiB'),
          }),
          zod.object({
            id: ApprovalId,
            diff: zod
              .string()
              .max(toolStepsItemApprovalTwoDiffMax)
              .describe('UTF-8 字节数最多 16 KiB'),
          }),
          zod.object({
            id: ApprovalId,
            program: zod
              .string()
              .max(toolStepsItemApprovalThreeProgramMax)
              .describe('解析后的本机可执行文件路径'),
            args: zod
              .array(zod.string().max(toolStepsItemApprovalThreeArgsItemMax))
              .max(toolStepsItemApprovalThreeArgsMax),
            via: zod
              .enum(['exe', 'node_shim', 'cmd_script'])
              .exactOptional()
              .describe('命令启动方式：原生 exe、无 shell 的 Node shim 或受控 cmd 脚本'),
          }),
          zod.object({
            id: ApprovalId,
            mcp: McpToolStepMeta,
          }),
        ])
        .exactOptional()
        .describe('待审批步骤携带的预览，决定提交或任务结束后移除'),
    }),
  )
  .max(ToolStepsMax)

export type ToolSteps = zod.input<typeof ToolSteps>
export type ToolStepsOutput = zod.output<typeof ToolSteps>

export const processNoteEntryTextMax = 4000

export const ProcessNoteEntry = zod
  .object({
    kind: zod.literal('note'),
    id: Identifier,
    text: zod.string().max(processNoteEntryTextMax),
    startedAt: zod.string().exactOptional(),
    active: zod
      .boolean()
      .exactOptional()
      .describe('流式期间该段文本尚未确定归属（过渡句或最终答复）时为 true；定格或终态时省略'),
  })
  .describe('Agent 在工具调用前输出的简短意图过渡句，或流式生成中的待定草稿')

export type ProcessNoteEntry = zod.input<typeof ProcessNoteEntry>
export type ProcessNoteEntryOutput = zod.output<typeof ProcessNoteEntry>

export const ProcessSteerDelivery = zod
  .enum(['immediate', 'approval_override'])
  .describe(
    '同轮直接插话的生效方式：immediate（立即中止当前步骤/轮次切入）、approval_override（取代待审批操作）',
  )

export type ProcessSteerDelivery = zod.input<typeof ProcessSteerDelivery>
export type ProcessSteerDeliveryOutput = zod.output<typeof ProcessSteerDelivery>

export const processSteerEntryTextMax = 32000

export const ProcessSteerEntry = zod
  .object({
    kind: zod.literal('steer'),
    id: Identifier,
    text: zod.string().min(1).max(processSteerEntryTextMax),
    createdAt: zod.string().exactOptional(),
    delivery: ProcessSteerDelivery.exactOptional(),
  })
  .describe('用户在活动任务执行途中提交的同轮插话转向锚点')

export type ProcessSteerEntry = zod.input<typeof ProcessSteerEntry>
export type ProcessSteerEntryOutput = zod.output<typeof ProcessSteerEntry>

export const processEntryOneDurationMsMin = 0

export const processEntryFourStepIndexMin = 0
export const processEntryFourStepIndexMax = 199

export const ProcessEntry = zod.union([
  zod.object({
    kind: zod.literal('thinking'),
    id: Identifier,
    text: zod.string(),
    startedAt: zod.string().exactOptional(),
    durationMs: zod.int().min(processEntryOneDurationMsMin).exactOptional(),
    active: zod.boolean().exactOptional().describe('流式期间该思考段仍在输出时为 true'),
  }),
  ProcessNoteEntry,
  ProcessSteerEntry,
  zod.object({
    kind: zod.literal('tool'),
    stepIndex: zod.int().min(processEntryFourStepIndexMin).max(processEntryFourStepIndexMax),
  }),
])

export type ProcessEntry = zod.input<typeof ProcessEntry>
export type ProcessEntryOutput = zod.output<typeof ProcessEntry>

export const ProcessEntriesMax = 800

export const ProcessEntries = zod.array(ProcessEntry).max(ProcessEntriesMax)

export type ProcessEntries = zod.input<typeof ProcessEntries>
export type ProcessEntriesOutput = zod.output<typeof ProcessEntries>

export const AttachmentMimeType = zod.enum(['text/plain', 'image/png', 'image/jpeg'])

export type AttachmentMimeType = zod.input<typeof AttachmentMimeType>
export type AttachmentMimeTypeOutput = zod.output<typeof AttachmentMimeType>

export const MessageAttachment = zod.object({
  name: zod.string(),
  mimeType: AttachmentMimeType,
  size: zod.int().min(1).describe('原始文件字节数'),
})

export type MessageAttachment = zod.input<typeof MessageAttachment>
export type MessageAttachmentOutput = zod.output<typeof MessageAttachment>

export const Message = zod.object({
  id: zod.string(),
  role: zod.enum(['user', 'assistant']),
  content: zod.string(),
  thinking: zod.string().exactOptional().describe('助手回复的思考过程文本，省略表示无思考过程'),
  createdAt: zod.string(),
  status: zod.enum(['streaming', 'complete', 'interrupted']),
  finishReason: zod
    .enum(['cancelled', 'steered', 'failed', 'interrupted'])
    .exactOptional()
    .describe(
      '未完成助手回复的任务终态。steered 表示正文流式输出期间被后续补充平滑转向；缺省表示消息正常、仍在生成或没有可用的历史任务状态。',
    ),
  toolSteps: ToolSteps.exactOptional(),
  process: ProcessEntries.exactOptional().describe(
    '按真实时间因果交错排列的思考段、Agent 过渡句与工具引用，省略时按 thinking 与 toolSteps 降级展示',
  ),
  attachments: zod
    .array(MessageAttachment)
    .exactOptional()
    .describe('用户消息的附件，遵循提交时的顺序'),
})

export type Message = zod.input<typeof Message>
export type MessageOutput = zod.output<typeof Message>

export const runAttachmentNameRegExp = new RegExp('^(?=.*\\S)[^/\\\\\\u0000-\\u001f\\u007f]+$')
export const runAttachmentDataMin = 4

export const RunAttachment = zod.object({
  name: (() => {
    const raw = 255
    return zod
      .stringFormat('utf16-length', runAttachmentNameRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().describe('文件名，拒绝路径分隔符和控制字符'),
  mimeType: AttachmentMimeType,
  data: zod
    .string()
    .min(runAttachmentDataMin)
    .describe('原始文件的标准带填充 Base64。文本须为 UTF-8，图片须符合声明的文件格式。'),
})

export type RunAttachment = zod.input<typeof RunAttachment>
export type RunAttachmentOutput = zod.output<typeof RunAttachment>

export const RunRequestIdRegExp = new RegExp('^[A-Za-z0-9_-]{8,128}$')

export const RunRequestId = zod.string().regex(RunRequestIdRegExp)

export type RunRequestId = zod.input<typeof RunRequestId>
export type RunRequestIdOutput = zod.output<typeof RunRequestId>

export const createRunSteerRequestTextRegExp = new RegExp('\\S')

export const CreateRunSteerRequest = zod.object({
  text: (() => {
    const raw = 32000
    return zod
      .stringFormat('utf16-length', createRunSteerRequestTextRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().describe('同轮直接插话正文，trim 后不可为空'),
  requestId: RunRequestId,
})

export type CreateRunSteerRequest = zod.input<typeof CreateRunSteerRequest>
export type CreateRunSteerRequestOutput = zod.output<typeof CreateRunSteerRequest>

export const CreateRunSteerResponse = zod.object({
  delivery: ProcessSteerDelivery,
  entry: ProcessSteerEntry,
})

export type CreateRunSteerResponse = zod.input<typeof CreateRunSteerResponse>
export type CreateRunSteerResponseOutput = zod.output<typeof CreateRunSteerResponse>

export const approvalRequestOptionIdMax = 128

export const ApprovalRequest = zod.object({
  approvalId: ApprovalId,
  decision: zod.enum(['approve', 'reject']),
  optionId: zod
    .string()
    .min(1)
    .max(approvalRequestOptionIdMax)
    .exactOptional()
    .describe('ACP 多选审批时显式选择的目标 optionId；省略时按 decision 回退匹配'),
})

export type ApprovalRequest = zod.input<typeof ApprovalRequest>
export type ApprovalRequestOutput = zod.output<typeof ApprovalRequest>

export const RunStatus = zod.enum([
  'running',
  'cancelling',
  'completed',
  'cancelled',
  'failed',
  'interrupted',
])

export type RunStatus = zod.input<typeof RunStatus>
export type RunStatusOutput = zod.output<typeof RunStatus>

export const Run = zod.object({
  id: zod.string(),
  conversationId: zod.string(),
  status: RunStatus,
  createdAt: zod.string(),
  updatedAt: zod.string(),
  error: zod.string().exactOptional(),
  errorCode: zod.string().exactOptional(),
  target: ModelRef.exactOptional(),
  thinkingLevel: ThinkingLevel.exactOptional().describe('本次任务实际生效的思考等级'),
  executionMode: ExecutionMode.exactOptional().describe('本次项目任务实际生效的执行权限模式'),
  mcpServerIds: McpServerIds.exactOptional(),
  agentId: AgentId.exactOptional().describe(
    '本次任务实际使用的执行代理标识，省略时视为 builtin:pi',
  ),
  requestId: RunRequestId.exactOptional().describe('首发草稿接纳和发送恢复返回实际接纳的发送标识'),
})

export type Run = zod.input<typeof Run>
export type RunOutput = zod.output<typeof Run>

export const SequenceMin = 0
export const SequenceMax = 9007199254740991

export const Sequence = zod.int().min(SequenceMin).max(SequenceMax)

export type Sequence = zod.input<typeof Sequence>
export type SequenceOutput = zod.output<typeof Sequence>

export const SessionCapabilities = zod
  .object({
    approvalModel: zod
      .enum(['workspace_tiers', 'approval_gate'])
      .describe(
        'workspace_tiers 表示三档工作区权限；approval_gate 表示逐次确认/自动放行二态审批门控',
      ),
    supportsImages: zod.boolean(),
    supportsMcp: zod.boolean(),
    supportsMcpHttp: zod.boolean(),
    supportsRegenerate: zod.boolean(),
  })
  .describe('当前会话有效执行代理的能力集，用于统一驱动界面与校验')

export type SessionCapabilities = zod.input<typeof SessionCapabilities>
export type SessionCapabilitiesOutput = zod.output<typeof SessionCapabilities>

export const AcpPresetKind = zod
  .enum(['agy', 'codex', 'custom'])
  .describe(
    'ACP 代理预设类型：agy（Antigravity CLI）、codex（OpenAI Codex ACP 适配器）或 custom（自定义）',
  )

export type AcpPresetKind = zod.input<typeof AcpPresetKind>
export type AcpPresetKindOutput = zod.output<typeof AcpPresetKind>

export const acpConfigOptionChoiceValueMax = 256

export const acpConfigOptionChoiceNameMax = 120

export const acpConfigOptionChoiceDescriptionMax = 400

export const AcpConfigOptionChoice = zod
  .object({
    value: zod.string().min(1).max(acpConfigOptionChoiceValueMax),
    name: zod.string().min(1).max(acpConfigOptionChoiceNameMax),
    description: zod.string().max(acpConfigOptionChoiceDescriptionMax).exactOptional(),
  })
  .describe('ACP 会话级配置项的单个可选值')

export type AcpConfigOptionChoice = zod.input<typeof AcpConfigOptionChoice>
export type AcpConfigOptionChoiceOutput = zod.output<typeof AcpConfigOptionChoice>

export const acpConfigOptionIdMax = 128

export const acpConfigOptionNameMax = 120

export const acpConfigOptionCategoryMax = 64

export const acpConfigOptionDescriptionMax = 400

export const acpConfigOptionCurrentValueMax = 256

export const acpConfigOptionOptionsMax = 100

export const AcpConfigOption = zod
  .object({
    id: zod.string().min(1).max(acpConfigOptionIdMax),
    name: zod.string().min(1).max(acpConfigOptionNameMax),
    category: zod.string().max(acpConfigOptionCategoryMax).exactOptional(),
    description: zod.string().max(acpConfigOptionDescriptionMax).exactOptional(),
    currentValue: zod.string().min(1).max(acpConfigOptionCurrentValueMax),
    options: zod.array(AcpConfigOptionChoice).max(acpConfigOptionOptionsMax),
  })
  .describe('ACP 外部代理声明的会话级单选配置项（如模型、思考等级或协作模式）')

export type AcpConfigOption = zod.input<typeof AcpConfigOption>
export type AcpConfigOptionOutput = zod.output<typeof AcpConfigOption>

export const sessionViewOptionsMax = 16

export const SessionView = zod
  .object({
    agent: zod.object({
      id: AgentId,
      kind: zod.enum(['pi', 'acp']),
      label: zod.string(),
      preset: AcpPresetKind.exactOptional(),
    }),
    ready: zod.boolean(),
    unavailableReason: zod.string().exactOptional(),
    recoveryTarget: zod.enum(['models', 'acp']).exactOptional(),
    capabilities: SessionCapabilities,
    options: zod
      .array(AcpConfigOption)
      .max(sessionViewOptionsMax)
      .exactOptional()
      .describe('当前会话可调整的代理配置项列表（如模型、思考等级或协作模式）'),
  })
  .describe('会话执行代理的统一权威状态视图')

export type SessionView = zod.input<typeof SessionView>
export type SessionViewOutput = zod.output<typeof SessionView>

export const setConversationOptionRequestOptionIdRegExp = new RegExp('^[A-Za-z0-9_.:-]{1,128}$')
export const setConversationOptionRequestValueRegExp = new RegExp('^[^\\u0000-\\u001f\\u007f]*$')

export const SetConversationOptionRequest = zod.object({
  optionId: zod.string().regex(setConversationOptionRequestOptionIdRegExp),
  value: (() => {
    const raw = 256
    return zod
      .stringFormat('utf16-length', setConversationOptionRequestValueRegExp)
      .min(1)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })(),
})

export type SetConversationOptionRequest = zod.input<typeof SetConversationOptionRequest>
export type SetConversationOptionRequestOutput = zod.output<typeof SetConversationOptionRequest>

export const ConversationSnapshot = zod
  .object({
    conversation: Conversation,
    messages: zod.array(Message),
    run: zod.union([Run, zod.null()]),
    sequence: Sequence,
    model: ModelStatus.exactOptional().describe(
      '仅内置 Pi 会话返回模型状态，外部 ACP 会话省略此字段',
    ),
    session: SessionView.exactOptional(),
  })
  .refine((value) => !value.run || value.run.conversationId === value.conversation.id, {
    error: '会话快照的任务标识不一致',
  })
  .describe('run 非空时 conversationId 必须等于 conversation.id；由语义校验检查')

export type ConversationSnapshot = zod.input<typeof ConversationSnapshot>
export type ConversationSnapshotOutput = zod.output<typeof ConversationSnapshot>

export const runEventTwoSevenStepIndexMin = 0
export const runEventTwoSevenStepIndexMax = 199

export const runEventTwoSevenOutputTailMax = 4096

export const RunEvent = zod
  .object({
    apiVersion: ApiVersion,
    conversationId: zod.string(),
    runId: zod.string(),
    sequence: Sequence,
  })
  .and(
    zod.union([
      zod.object({
        type: zod.literal('snapshot'),
        snapshot: ConversationSnapshot,
      }),
      zod.object({
        type: zod.literal('message.delta'),
        messageId: zod.string(),
        delta: zod.string(),
      }),
      zod.object({
        type: zod.literal('message.thinking_delta'),
        messageId: zod.string(),
        delta: zod.string(),
        entryId: Identifier.exactOptional(),
        startedAt: zod.string().exactOptional(),
      }),
      zod.object({
        type: zod.literal('message.process_note'),
        messageId: zod.string(),
        entry: ProcessNoteEntry,
      }),
      zod.object({
        type: zod.literal('message.process_note_delta'),
        messageId: zod.string(),
        entryId: Identifier,
        delta: zod.string(),
        startedAt: zod.string().exactOptional(),
      }),
      zod.object({
        type: zod.literal('message.process_steer'),
        messageId: zod.string(),
        entry: ProcessSteerEntry,
      }),
      zod.object({
        type: zod.literal('message.tool_output_delta'),
        messageId: zod.string(),
        stepIndex: zod.int().min(runEventTwoSevenStepIndexMin).max(runEventTwoSevenStepIndexMax),
        outputTail: zod.string().max(runEventTwoSevenOutputTailMax),
      }),
      zod.object({
        type: zod.literal('message.completed'),
        message: Message,
      }),
      zod.object({
        type: zod.literal('message.tools_updated'),
        messageId: zod.string(),
        toolSteps: ToolSteps,
      }),
      zod.object({
        type: zod.literal('run.updated'),
        run: Run,
      }),
    ]),
  )
  .refine(
    (value) =>
      value.type === 'snapshot'
        ? value.snapshot.conversation.id === value.conversationId &&
          value.snapshot.sequence === value.sequence
        : value.type !== 'run.updated' ||
          (value.run.id === value.runId && value.run.conversationId === value.conversationId),
    { error: '事件标识或序列不一致' },
  )
  .describe(
    'snapshot 的会话和 sequence 必须与外层一致；其 run 可为会话的较新任务。\nrun.updated 的 run.id 和 conversationId 必须与外层一致。由语义校验检查。\n',
  )

export type RunEvent = zod.input<typeof RunEvent>
export type RunEventOutput = zod.output<typeof RunEvent>

export const startRunRequestAttachmentsMax = 4

export const StartRunRequest = zod.object({
  message: (() => {
    const raw = 32000
    return zod
      .string()
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().describe('原始 UTF-16 长度最多 32000。保存和幂等比较前 trim。有附件时可为空。'),
  requestId: RunRequestId,
  expectedTarget: ModelRef.exactOptional(),
  expectedExecutionMode: ExecutionMode.exactOptional().describe(
    '项目会话续聊时可选提交界面显示的执行权限模式，不匹配时返回 409 execution_mode_changed',
  ),
  expectedMcpServerIds: McpServerIds.exactOptional(),
  thinkingLevel: ThinkingLevel.exactOptional(),
  supersedeRunId: Identifier.exactOptional().describe(
    '显式指定要取代的当前活动任务标识，仅在非 applying 阶段允许直接追问取代',
  ),
  attachments: zod
    .array(RunAttachment)
    .min(1)
    .max(startRunRequestAttachmentsMax)
    .exactOptional()
    .describe(
      '普通对话可附加 UTF-8 文本或当前模型支持的图片。附件总量和单个文本附件限额见 x-attachment-limits。',
    ),
})

export type StartRunRequest = zod.input<typeof StartRunRequest>
export type StartRunRequestOutput = zod.output<typeof StartRunRequest>

export const StartConversationRunRequest = StartRunRequest.and(
  zod.object({
    projectId: Identifier.exactOptional().describe('已登记的桌面项目，省略时为普通对话'),
    executionMode: ExecutionMode.exactOptional().describe(
      '新建项目会话的初始执行权限模式，仅在提供 projectId 时可用',
    ),
    mcpServerIds: McpServerIds.exactOptional(),
    agentId: AgentId.exactOptional().describe(
      '新建会话使用的执行代理标识；指定 acp:* 时需提供 projectId 且与 expectedTarget 互斥',
    ),
    sessionOptions: AcpConfigValues.exactOptional().describe('新建会话时的初始会话级代理配置覆盖'),
    draftId: RunRequestId.exactOptional().describe('同一份新建草稿各次首发共用的稳定标识'),
  }),
)

export type StartConversationRunRequest = zod.input<typeof StartConversationRunRequest>
export type StartConversationRunRequestOutput = zod.output<typeof StartConversationRunRequest>

export const RegenerateRunRequest = zod.object({
  requestId: RunRequestId,
  expectedTarget: ModelRef.exactOptional(),
  thinkingLevel: ThinkingLevel.exactOptional(),
})

export type RegenerateRunRequest = zod.input<typeof RegenerateRunRequest>
export type RegenerateRunRequestOutput = zod.output<typeof RegenerateRunRequest>

export const updateConversationRequestOneTitleRegExp = new RegExp('\\S')
export const updateConversationRequestTwoTitleRegExp = new RegExp('\\S')
export const updateConversationRequestThreeTitleRegExp = new RegExp('\\S')
export const updateConversationRequestFourTitleRegExp = new RegExp('\\S')
export const updateConversationRequestFiveTitleRegExp = new RegExp('\\S')

export const UpdateConversationRequest = zod
  .union([
    zod.object({
      title: (() => {
        const trimmed = 100
        return zod
          .stringFormat('utf16-length', updateConversationRequestOneTitleRegExp)
          .refine((value) => value.trim().length <= trimmed, {
            error: 'trimmed UTF-16 length exceeds the contract limit',
          })
      })().describe('trim 后 UTF-16 长度为 1–100'),
      pinned: zod.boolean().exactOptional().describe('要设置的置顶状态'),
      executionMode: ExecutionMode.exactOptional().describe(
        '要设置的项目会话执行权限模式；仅项目会话空闲时可修改',
      ),
      mcpServerIds: McpServerIds.exactOptional(),
    }),
    zod.object({
      title: (() => {
        const trimmed = 100
        return zod
          .stringFormat('utf16-length', updateConversationRequestTwoTitleRegExp)
          .refine((value) => value.trim().length <= trimmed, {
            error: 'trimmed UTF-16 length exceeds the contract limit',
          })
      })()
        .exactOptional()
        .describe('trim 后 UTF-16 长度为 1–100'),
      pinned: zod.boolean().describe('要设置的置顶状态'),
      executionMode: ExecutionMode.exactOptional().describe(
        '要设置的项目会话执行权限模式；仅项目会话空闲时可修改',
      ),
      mcpServerIds: McpServerIds.exactOptional(),
    }),
    zod.object({
      title: (() => {
        const trimmed = 100
        return zod
          .stringFormat('utf16-length', updateConversationRequestThreeTitleRegExp)
          .refine((value) => value.trim().length <= trimmed, {
            error: 'trimmed UTF-16 length exceeds the contract limit',
          })
      })()
        .exactOptional()
        .describe('trim 后 UTF-16 长度为 1–100'),
      pinned: zod.boolean().exactOptional().describe('要设置的置顶状态'),
      executionMode: ExecutionMode.describe('要设置的项目会话执行权限模式；仅项目会话空闲时可修改'),
      mcpServerIds: McpServerIds.exactOptional(),
    }),
    zod.object({
      title: (() => {
        const trimmed = 100
        return zod
          .stringFormat('utf16-length', updateConversationRequestFourTitleRegExp)
          .refine((value) => value.trim().length <= trimmed, {
            error: 'trimmed UTF-16 length exceeds the contract limit',
          })
      })()
        .exactOptional()
        .describe('trim 后 UTF-16 长度为 1–100'),
      pinned: zod.boolean().exactOptional().describe('要设置的置顶状态'),
      executionMode: ExecutionMode.exactOptional().describe(
        '要设置的项目会话执行权限模式；仅项目会话空闲时可修改',
      ),
      mcpServerIds: McpServerIds,
    }),
  ])
  .and(
    zod.object({
      title: (() => {
        const trimmed = 100
        return zod
          .stringFormat('utf16-length', updateConversationRequestFiveTitleRegExp)
          .refine((value) => value.trim().length <= trimmed, {
            error: 'trimmed UTF-16 length exceeds the contract limit',
          })
      })()
        .exactOptional()
        .describe('trim 后 UTF-16 长度为 1–100'),
      pinned: zod.boolean().exactOptional().describe('要设置的置顶状态'),
      executionMode: ExecutionMode.exactOptional().describe(
        '要设置的项目会话执行权限模式；仅项目会话空闲时可修改',
      ),
      mcpServerIds: McpServerIds.exactOptional(),
    }),
  )

export type UpdateConversationRequest = zod.input<typeof UpdateConversationRequest>
export type UpdateConversationRequestOutput = zod.output<typeof UpdateConversationRequest>

export const MovePinnedConversationRequest = zod.object({
  targetId: Identifier,
  position: zod.enum(['before', 'after']),
})

export type MovePinnedConversationRequest = zod.input<typeof MovePinnedConversationRequest>
export type MovePinnedConversationRequestOutput = zod.output<typeof MovePinnedConversationRequest>

export const CreateConversationRequest = zod.object({
  selection: ModelRef.exactOptional(),
  projectId: Identifier.exactOptional(),
  executionMode: ExecutionMode.exactOptional().describe(
    '仅在提供 projectId 时可用，设置新项目会话的初始执行权限模式',
  ),
  mcpServerIds: McpServerIds.exactOptional(),
  agentId: AgentId.exactOptional().describe(
    '新建会话使用的执行代理标识；指定 acp:* 时需提供 projectId 且与 selection 互斥',
  ),
  sessionOptions: AcpConfigValues.exactOptional().describe('新建会话时的初始会话级代理配置覆盖'),
})

export type CreateConversationRequest = zod.input<typeof CreateConversationRequest>
export type CreateConversationRequestOutput = zod.output<typeof CreateConversationRequest>

export const ApiError = zod.object({
  error: zod.object({
    code: zod.string(),
    message: zod.string(),
  }),
})

export type ApiError = zod.input<typeof ApiError>
export type ApiErrorOutput = zod.output<typeof ApiError>

export const Protocol = zod.enum([
  'openai-chat',
  'openai-responses',
  'anthropic-messages',
  'google-generative',
])

export type Protocol = zod.input<typeof Protocol>
export type ProtocolOutput = zod.output<typeof Protocol>

export const ThinkingFormat = zod.enum([
  'openai',
  'deepseek',
  'qwen',
  'qwen-chat-template',
  'openrouter',
  'zai',
])

export type ThinkingFormat = zod.input<typeof ThinkingFormat>
export type ThinkingFormatOutput = zod.output<typeof ThinkingFormat>

export const modelDefinitionInputThinkingLevelsMax = 7

export const modelDefinitionInputContextWindowMax = 10000000

export const modelDefinitionInputMaxOutputTokensMax = 10000000

export const ModelDefinitionInput = zod.object({
  id: ModelId,
  name: ModelId.exactOptional(),
  supportsImages: zod.boolean().exactOptional().describe('供应商模型支持图片输入，缺省视为不支持'),
  thinkingLevels: zod
    .array(ThinkingLevel)
    .max(modelDefinitionInputThinkingLevelsMax)
    .exactOptional()
    .describe('供应商模型支持的思考等级，缺省或为空表示不支持思考调节；由领域规范化去重排序'),
  contextWindow: zod.int().min(1).max(modelDefinitionInputContextWindowMax).exactOptional(),
  maxOutputTokens: zod
    .int()
    .min(1)
    .max(modelDefinitionInputMaxOutputTokensMax)
    .exactOptional()
    .describe('缺省为 min(4096, contextWindow)，不得超过上下文；由领域规范化检查'),
})

export type ModelDefinitionInput = zod.input<typeof ModelDefinitionInput>
export type ModelDefinitionInputOutput = zod.output<typeof ModelDefinitionInput>

export const modelDefinitionOneThinkingLevelsMax = 7

export const modelDefinitionOneContextWindowMax = 10000000

export const modelDefinitionOneMaxOutputTokensMax = 10000000

export const ModelDefinition = zod
  .object({
    id: ModelId,
    name: ModelId,
    supportsImages: zod
      .boolean()
      .exactOptional()
      .describe('供应商模型支持图片输入，缺省视为不支持'),
    thinkingLevels: zod
      .array(ThinkingLevel)
      .max(modelDefinitionOneThinkingLevelsMax)
      .exactOptional()
      .describe('供应商模型支持的思考等级，缺省或为空表示不支持思考调节；由领域规范化去重排序'),
    contextWindow: zod.int().min(1).max(modelDefinitionOneContextWindowMax),
    maxOutputTokens: zod
      .int()
      .min(1)
      .max(modelDefinitionOneMaxOutputTokensMax)
      .describe('缺省为 min(4096, contextWindow)，不得超过上下文；由领域规范化检查'),
  })
  .and(
    zod.object({
      name: zod.string(),
      contextWindow: zod.int(),
      maxOutputTokens: zod.int(),
    }),
  )
  .refine((value) => value.maxOutputTokens <= value.contextWindow, {
    error: '最大输出超过上下文长度',
  })

export type ModelDefinition = zod.input<typeof ModelDefinition>
export type ModelDefinitionOutput = zod.output<typeof ModelDefinition>

export const ModelDefinitionsMax = 200

export const ModelDefinitions = zod
  .array(ModelDefinition)
  .max(ModelDefinitionsMax)
  .refine((value) => new Set(value.map((model) => model.id.trim())).size === value.length, {
    error: '模型 ID 重复',
  })
  .describe('模型 ID 在 trim 后唯一；由领域校验检查')

export type ModelDefinitions = zod.input<typeof ModelDefinitions>
export type ModelDefinitionsOutput = zod.output<typeof ModelDefinitions>

export const Compatibility = zod
  .object({
    maxTokensField: zod.enum(['max_tokens', 'max_completion_tokens']).exactOptional(),
    supportsDeveloperRole: zod.boolean().exactOptional(),
    supportsReasoningEffort: zod.boolean().exactOptional(),
    supportsUsageInStreaming: zod.boolean().exactOptional(),
    supportsStore: zod.boolean().exactOptional(),
    thinkingFormat: ThinkingFormat.exactOptional(),
  })
  .describe('缺省为空；只有 openai-chat 可以使用非空兼容选项')

export type Compatibility = zod.input<typeof Compatibility>
export type CompatibilityOutput = zod.output<typeof Compatibility>

export const connectionConfigInputVendorRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const connectionConfigInputNameRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const connectionConfigInputBaseUrlRegExp = new RegExp(
  '^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$',
)
export const connectionConfigInputModelsMax = 200

export const ConnectionConfigInput = zod.object({
  vendor: (() => {
    const raw = 100
    return zod
      .stringFormat('utf16-length', connectionConfigInputVendorRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().exactOptional(),
  name: (() => {
    const raw = 100
    return zod
      .stringFormat('utf16-length', connectionConfigInputNameRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })(),
  protocol: Protocol,
  baseUrl: (() => {
    const raw = 2000
    return zod
      .stringFormat('utf16-length', connectionConfigInputBaseUrlRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().describe('HTTP(S) 地址，无用户名、密码、查询和片段；解析后移除末尾斜杠'),
  authentication: zod.enum(['api-key', 'none']).describe('none 仅适用于 OpenAI 兼容协议'),
  models: zod.array(ModelDefinitionInput).max(connectionConfigInputModelsMax),
  compatibility: Compatibility.exactOptional(),
})

export type ConnectionConfigInput = zod.input<typeof ConnectionConfigInput>
export type ConnectionConfigInputOutput = zod.output<typeof ConnectionConfigInput>

export const connectionConfigOneVendorRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const connectionConfigOneNameRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const connectionConfigOneBaseUrlRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const connectionConfigOneModelsMax = 200

export const ConnectionConfig = zod
  .object({
    vendor: (() => {
      const raw = 100
      return zod
        .stringFormat('utf16-length', connectionConfigOneVendorRegExp)
        .refine((value) => value.length <= raw, {
          error: 'UTF-16 length exceeds the contract limit',
        })
    })(),
    name: (() => {
      const raw = 100
      return zod
        .stringFormat('utf16-length', connectionConfigOneNameRegExp)
        .refine((value) => value.length <= raw, {
          error: 'UTF-16 length exceeds the contract limit',
        })
    })(),
    protocol: Protocol,
    baseUrl: (() => {
      const raw = 2000
      return zod
        .stringFormat('utf16-length', connectionConfigOneBaseUrlRegExp)
        .refine((value) => value.length <= raw, {
          error: 'UTF-16 length exceeds the contract limit',
        })
    })().describe('HTTP(S) 地址，无用户名、密码、查询和片段；解析后移除末尾斜杠'),
    authentication: zod.enum(['api-key', 'none']).describe('none 仅适用于 OpenAI 兼容协议'),
    models: zod.array(ModelDefinitionInput).max(connectionConfigOneModelsMax),
    compatibility: Compatibility,
  })
  .and(
    zod.object({
      vendor: zod.string(),
      compatibility: Compatibility,
      models: ModelDefinitions,
    }),
  )

export type ConnectionConfig = zod.input<typeof ConnectionConfig>
export type ConnectionConfigOutput = zod.output<typeof ConnectionConfig>

export const credentialHeadersTwoRegExpOne = new RegExp('^[^\\u0000-\\u001f\\u007f]*$')

export const CredentialHeaders = (() => {
  const allowedPattern = "^[!#$%&'*+.^_`|~A-Za-z0-9-]+$"
  const forbiddenPattern =
    '^(?:[Hh][Oo][Ss][Tt]|[Cc][Oo][Nn][Tt][Ee][Nn][Tt]-[Ll][Ee][Nn][Gg][Tt][Hh]|[Cc][Oo][Nn][Nn][Ee][Cc][Tt][Ii][Oo][Nn]|[Tt][Rr][Aa][Nn][Ss][Ff][Ee][Rr]-[Ee][Nn][Cc][Oo][Dd][Ii][Nn][Gg]|[Pp][Rr][Oo][Xx][Yy]-[Aa][Uu][Tt][Hh][Oo][Rr][Ii][Zz][Aa][Tt][Ii][Oo][Nn]|__[Pp][Rr][Oo][Tt][Oo]__|[Cc][Oo][Nn][Ss][Tt][Rr][Uu][Cc][Tt][Oo][Rr]|[Pp][Rr][Oo][Tt][Oo][Tt][Yy][Pp][Ee])$'
  const maxProperties = 20
  return zod.unknown().refine(
    (value) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const names = Object.keys(value)
      const allowed = new RegExp(allowedPattern, 'u')
      const forbidden = new RegExp(forbiddenPattern, 'u')
      return (
        names.length <= maxProperties &&
        names.every((name) => allowed.test(name) && !forbidden.test(name))
      )
    },
    { error: '自定义请求头名称或内容无效' },
  )
})()
  .and(
    zod.record(
      zod.string(),
      (() => {
        const raw = 8192
        return zod
          .stringFormat('utf16-length', credentialHeadersTwoRegExpOne)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    ),
  )
  .describe(
    '值按字面量处理。缺省保留，空对象清除。拒绝 Host、Content-Length、Connection、\nTransfer-Encoding、Proxy-Authorization、__proto__、constructor、prototype（忽略大小写），\n请求头仅用于写入。\n',
  )

export type CredentialHeaders = zod.input<typeof CredentialHeaders>
export type CredentialHeadersOutput = zod.output<typeof CredentialHeaders>

export const saveProviderRequestTwoApiKeyOneRegExp = new RegExp(
  '^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$',
)

export const SaveProviderRequest = ConnectionConfigInput.and(
  zod.object({
    apiKey: zod
      .union([
        (() => {
          const raw = 8192
          return zod
            .stringFormat('utf16-length', saveProviderRequestTwoApiKeyOneRegExp)
            .refine((value) => value.length <= raw, {
              error: 'UTF-16 length exceeds the contract limit',
            })
        })(),
        zod.null(),
      ])
      .exactOptional()
      .describe('缺省保留，字符串替换，null 清除；按字面量保存'),
    headers: CredentialHeaders.exactOptional(),
  }),
)

export type SaveProviderRequest = zod.input<typeof SaveProviderRequest>
export type SaveProviderRequestOutput = zod.output<typeof SaveProviderRequest>

export const CreateChatGPTProviderRequest = zod.object({
  kind: zod.literal('chatgpt'),
})

export type CreateChatGPTProviderRequest = zod.input<typeof CreateChatGPTProviderRequest>
export type CreateChatGPTProviderRequestOutput = zod.output<typeof CreateChatGPTProviderRequest>

export const CreateProviderRequest = zod.union([SaveProviderRequest, CreateChatGPTProviderRequest])

export type CreateProviderRequest = zod.input<typeof CreateProviderRequest>
export type CreateProviderRequestOutput = zod.output<typeof CreateProviderRequest>

export const endpointInstanceViewTwoRevisionMax = 9007199254740991

export const EndpointInstanceView = ConnectionConfig.and(
  zod.object({
    id: Identifier,
    kind: zod.literal('endpoint'),
    revision: zod.int().min(1).max(endpointInstanceViewTwoRevisionMax),
    hasCredential: zod.boolean(),
    hasHeaders: zod.boolean(),
  }),
)

export type EndpointInstanceView = zod.input<typeof EndpointInstanceView>
export type EndpointInstanceViewOutput = zod.output<typeof EndpointInstanceView>

export const chatGPTProfileNameRegExp = new RegExp('\\S')

export const ChatGPTProfile = zod.object({
  id: Identifier,
  name: zod.string().regex(chatGPTProfileNameRegExp),
  status: zod.enum(['signed_out', 'connected', 'reauth_required', 'authorizing', 'busy']),
  planUsage: zod.boolean(),
})

export type ChatGPTProfile = zod.input<typeof ChatGPTProfile>
export type ChatGPTProfileOutput = zod.output<typeof ChatGPTProfile>

export const ChatGPTInstanceView = ChatGPTProfile.and(
  zod.object({
    kind: zod.literal('chatgpt'),
    vendor: zod.literal('openai'),
  }),
)

export type ChatGPTInstanceView = zod.input<typeof ChatGPTInstanceView>
export type ChatGPTInstanceViewOutput = zod.output<typeof ChatGPTInstanceView>

export const ProviderInstanceView = zod.union([EndpointInstanceView, ChatGPTInstanceView])

export type ProviderInstanceView = zod.input<typeof ProviderInstanceView>
export type ProviderInstanceViewOutput = zod.output<typeof ProviderInstanceView>

export const ChatGPTLogin = zod
  .object({
    id: Identifier,
    authorizationUrl: zod.string(),
    expiresAt: zod.string(),
    error: zod.string().exactOptional(),
  })
  .and(
    zod.union([
      zod.object({
        status: zod.literal('completed'),
        instanceId: Identifier,
      }),
      zod.object({
        status: zod.enum(['pending', 'cancelled', 'expired', 'failed']),
      }),
    ]),
  )

export type ChatGPTLogin = zod.input<typeof ChatGPTLogin>
export type ChatGPTLoginOutput = zod.output<typeof ChatGPTLogin>

export const ProvidersState = zod.object({
  defaultSelection: zod.union([ModelRef, zod.null()]),
  instances: zod.array(ProviderInstanceView),
  chatgpt: zod.object({
    enabled: zod.boolean(),
    pendingLogin: ChatGPTLogin.and(
      zod.object({
        status: zod.literal('pending').exactOptional(),
      }),
    ).exactOptional(),
  }),
})

export type ProvidersState = zod.input<typeof ProvidersState>
export type ProvidersStateOutput = zod.output<typeof ProvidersState>

export const ModelAdapterView = zod.object({
  id: Protocol,
  name: zod.string(),
  authentication: zod.array(zod.enum(['api-key', 'none'])).min(1),
})

export type ModelAdapterView = zod.input<typeof ModelAdapterView>
export type ModelAdapterViewOutput = zod.output<typeof ModelAdapterView>

export const ModelAdapters = zod.array(ModelAdapterView)

export type ModelAdapters = zod.input<typeof ModelAdapters>
export type ModelAdaptersOutput = zod.output<typeof ModelAdapters>

export const ProviderTestRequest = zod.object({
  modelId: ModelId,
})

export type ProviderTestRequest = zod.input<typeof ProviderTestRequest>
export type ProviderTestRequestOutput = zod.output<typeof ProviderTestRequest>

export const ChatGPTModel = zod.object({
  id: zod.string(),
  name: zod.string(),
})

export type ChatGPTModel = zod.input<typeof ChatGPTModel>
export type ChatGPTModelOutput = zod.output<typeof ChatGPTModel>

export const ChatGPTModels = zod.array(ChatGPTModel)

export type ChatGPTModels = zod.input<typeof ChatGPTModels>
export type ChatGPTModelsOutput = zod.output<typeof ChatGPTModels>

export const LogoutResult = zod.object({
  revoked: zod.boolean(),
})

export type LogoutResult = zod.input<typeof LogoutResult>
export type LogoutResultOutput = zod.output<typeof LogoutResult>

export const McpApprovalPolicy = zod
  .enum(['always', 'read_only_auto', 'auto'])
  .describe(
    'MCP 服务器默认审批策略：always（默认逐次审批）、read_only_auto（仅声明 readOnlyHint 且非破坏性的工具免审批）、auto（自动执行）',
  )

export type McpApprovalPolicy = zod.input<typeof McpApprovalPolicy>
export type McpApprovalPolicyOutput = zod.output<typeof McpApprovalPolicy>

export const McpServerStatus = zod
  .enum(['disabled', 'idle', 'connecting', 'connected', 'disconnected', 'failed'])
  .describe('MCP 服务器连接状态')

export type McpServerStatus = zod.input<typeof McpServerStatus>
export type McpServerStatusOutput = zod.output<typeof McpServerStatus>

export const mcpEnvVarsTwoRegExpOne = new RegExp('^[^\\u0000-\\u001f\\u007f]*$')

export const McpEnvVars = (() => {
  const allowedPattern = '^[A-Za-z_][A-Za-z0-9_]{0,127}$'
  const forbiddenPattern =
    '^(?:__[Pp][Rr][Oo][Tt][Oo]__|[Cc][Oo][Nn][Ss][Tt][Rr][Uu][Cc][Tt][Oo][Rr]|[Pp][Rr][Oo][Tt][Oo][Tt][Yy][Pp][Ee])$'
  const maxProperties = 50
  return zod.unknown().refine(
    (value) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const names = Object.keys(value)
      const allowed = new RegExp(allowedPattern, 'u')
      const forbidden = new RegExp(forbiddenPattern, 'u')
      return (
        names.length <= maxProperties &&
        names.every((name) => allowed.test(name) && !forbidden.test(name))
      )
    },
    { error: '自定义请求头名称或内容无效' },
  )
})()
  .and(
    zod.record(
      zod.string(),
      (() => {
        const raw = 8192
        return zod
          .stringFormat('utf16-length', mcpEnvVarsTwoRegExpOne)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    ),
  )
  .describe(
    '本地 Stdio MCP 进程的附加环境变量，值按字面量保存，不插值宿主机环境。\n缺省保留已有值，空对象清除；仅用于写入。\n',
  )

export type McpEnvVars = zod.input<typeof McpEnvVars>
export type McpEnvVarsOutput = zod.output<typeof McpEnvVars>

export const mcpStdioTransportInputCommandRegExp = new RegExp(
  '^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$',
)
export const mcpStdioTransportInputArgsItemRegExp = new RegExp('^[^\\u0000]*$')
export const mcpStdioTransportInputArgsMax = 64

export const mcpStdioTransportInputCwdRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')

export const McpStdioTransportInput = zod.object({
  type: zod.literal('stdio'),
  command: (() => {
    const raw = 1024
    return zod
      .stringFormat('utf16-length', mcpStdioTransportInputCommandRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })(),
  args: zod
    .array(
      (() => {
        const raw = 4096
        return zod
          .stringFormat('utf16-length', mcpStdioTransportInputArgsItemRegExp)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    )
    .max(mcpStdioTransportInputArgsMax)
    .exactOptional(),
  cwd: (() => {
    const raw = 1024
    return zod
      .stringFormat('utf16-length', mcpStdioTransportInputCwdRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().exactOptional(),
  env: McpEnvVars.exactOptional(),
})

export type McpStdioTransportInput = zod.input<typeof McpStdioTransportInput>
export type McpStdioTransportInputOutput = zod.output<typeof McpStdioTransportInput>

export const mcpHttpTransportInputUrlRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')

export const McpHttpTransportInput = zod.object({
  type: zod.literal('http'),
  url: (() => {
    const raw = 2000
    return zod
      .stringFormat('utf16-length', mcpHttpTransportInputUrlRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().describe('Streamable HTTP 端点 URL（http/https，无内嵌用户名和密码）'),
  headers: CredentialHeaders.exactOptional(),
})

export type McpHttpTransportInput = zod.input<typeof McpHttpTransportInput>
export type McpHttpTransportInputOutput = zod.output<typeof McpHttpTransportInput>

export const McpTransportInput = zod.union([McpStdioTransportInput, McpHttpTransportInput])

export type McpTransportInput = zod.input<typeof McpTransportInput>
export type McpTransportInputOutput = zod.output<typeof McpTransportInput>

export const McpStdioTransportView = zod.object({
  type: zod.literal('stdio'),
  command: zod.string(),
  args: zod.array(zod.string()),
  cwd: zod.string().exactOptional(),
  hasEnv: zod.boolean(),
  envKeys: zod.array(zod.string()),
})

export type McpStdioTransportView = zod.input<typeof McpStdioTransportView>
export type McpStdioTransportViewOutput = zod.output<typeof McpStdioTransportView>

export const McpHttpTransportView = zod.object({
  type: zod.literal('http'),
  url: zod.string(),
  hasHeaders: zod.boolean(),
  headerNames: zod.array(zod.string()),
})

export type McpHttpTransportView = zod.input<typeof McpHttpTransportView>
export type McpHttpTransportViewOutput = zod.output<typeof McpHttpTransportView>

export const McpTransportView = zod.union([McpStdioTransportView, McpHttpTransportView])

export type McpTransportView = zod.input<typeof McpTransportView>
export type McpTransportViewOutput = zod.output<typeof McpTransportView>

export const McpToolAnnotations = zod.object({
  readOnlyHint: zod.boolean().exactOptional(),
  destructiveHint: zod.boolean().exactOptional(),
  idempotentHint: zod.boolean().exactOptional(),
  openWorldHint: zod.boolean().exactOptional(),
})

export type McpToolAnnotations = zod.input<typeof McpToolAnnotations>
export type McpToolAnnotationsOutput = zod.output<typeof McpToolAnnotations>

export const mcpToolSummaryNameMax = 200

export const mcpToolSummaryTitleMax = 200

export const mcpToolSummaryDescriptionMax = 2000

export const McpToolSummary = zod.object({
  name: zod.string().max(mcpToolSummaryNameMax),
  title: zod.string().max(mcpToolSummaryTitleMax).exactOptional(),
  description: zod.string().max(mcpToolSummaryDescriptionMax).exactOptional(),
  annotations: McpToolAnnotations.exactOptional(),
})

export type McpToolSummary = zod.input<typeof McpToolSummary>
export type McpToolSummaryOutput = zod.output<typeof McpToolSummary>

export const saveMcpServerRequestNameRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const saveMcpServerRequestDescriptionRegExp = new RegExp('^[^\\u0000-\\u001f\\u007f]*$')
export const saveMcpServerRequestTimeoutSecondsMax = 300

export const saveMcpServerRequestDisabledToolsItemRegExp = new RegExp(
  '^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$',
)
export const saveMcpServerRequestDisabledToolsMax = 200

export const SaveMcpServerRequest = zod.object({
  name: (() => {
    const trimmed = 100
    return zod
      .stringFormat('utf16-length', saveMcpServerRequestNameRegExp)
      .refine((value) => value.trim().length <= trimmed, {
        error: 'trimmed UTF-16 length exceeds the contract limit',
      })
  })(),
  description: (() => {
    const raw = 500
    return zod
      .stringFormat('utf16-length', saveMcpServerRequestDescriptionRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })().exactOptional(),
  enabled: zod.boolean().exactOptional(),
  transport: McpTransportInput,
  timeoutSeconds: zod.int().min(1).max(saveMcpServerRequestTimeoutSecondsMax).exactOptional(),
  approvalPolicy: McpApprovalPolicy.exactOptional(),
  disabledTools: zod
    .array(
      (() => {
        const raw = 200
        return zod
          .stringFormat('utf16-length', saveMcpServerRequestDisabledToolsItemRegExp)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    )
    .max(saveMcpServerRequestDisabledToolsMax)
    .exactOptional(),
})

export type SaveMcpServerRequest = zod.input<typeof SaveMcpServerRequest>
export type SaveMcpServerRequestOutput = zod.output<typeof SaveMcpServerRequest>

export const mcpServerViewRevisionMax = 9007199254740991

export const mcpServerViewTimeoutSecondsMax = 300

export const McpServerView = zod.object({
  id: Identifier,
  revision: zod.int().min(1).max(mcpServerViewRevisionMax),
  name: zod.string(),
  description: zod.string().exactOptional(),
  enabled: zod.boolean(),
  transport: McpTransportView,
  timeoutSeconds: zod.int().min(1).max(mcpServerViewTimeoutSecondsMax),
  approvalPolicy: McpApprovalPolicy,
  disabledTools: zod.array(zod.string()),
  status: McpServerStatus,
  lastError: zod.string().exactOptional(),
  tools: zod.array(McpToolSummary),
})

export type McpServerView = zod.input<typeof McpServerView>
export type McpServerViewOutput = zod.output<typeof McpServerView>

export const McpServersState = zod.object({
  enabled: zod.boolean(),
  stdioEnabled: zod.boolean(),
  servers: zod.array(McpServerView),
})

export type McpServersState = zod.input<typeof McpServersState>
export type McpServersStateOutput = zod.output<typeof McpServersState>

export const AcpAgentStatus = zod
  .enum(['idle', 'connected', 'error', 'disabled'])
  .describe('ACP 代理配置当前运行态')

export type AcpAgentStatus = zod.input<typeof AcpAgentStatus>
export type AcpAgentStatusOutput = zod.output<typeof AcpAgentStatus>

export const acpEnvVarsTwoRegExpOne = new RegExp('^[^\\u0000-\\u001f\\u007f]*$')

export const AcpEnvVars = (() => {
  const allowedPattern = '^[A-Za-z_][A-Za-z0-9_]{0,127}$'
  const forbiddenPattern =
    '^(?:__[Pp][Rr][Oo][Tt][Oo]__|[Cc][Oo][Nn][Ss][Tt][Rr][Uu][Cc][Tt][Oo][Rr]|[Pp][Rr][Oo][Tt][Oo][Tt][Yy][Pp][Ee])$'
  const maxProperties = 50
  return zod.unknown().refine(
    (value) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const names = Object.keys(value)
      const allowed = new RegExp(allowedPattern, 'u')
      const forbidden = new RegExp(forbiddenPattern, 'u')
      return (
        names.length <= maxProperties &&
        names.every((name) => allowed.test(name) && !forbidden.test(name))
      )
    },
    { error: '自定义请求头名称或内容无效' },
  )
})()
  .and(
    zod.record(
      zod.string(),
      (() => {
        const raw = 8192
        return zod
          .stringFormat('utf16-length', acpEnvVarsTwoRegExpOne)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    ),
  )
  .describe(
    '本地 ACP 代理进程的附加环境变量，值按字面量保存，不插值宿主机环境。\n缺省保留已有值，空对象清除；仅用于写入。\n',
  )

export type AcpEnvVars = zod.input<typeof AcpEnvVars>
export type AcpEnvVarsOutput = zod.output<typeof AcpEnvVars>

export const saveAcpAgentRequestNameRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const saveAcpAgentRequestCommandRegExp = new RegExp('^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$')
export const saveAcpAgentRequestArgsItemRegExp = new RegExp('^[^\\u0000]*$')
export const saveAcpAgentRequestArgsMax = 64

export const saveAcpAgentRequestTimeoutMsMin = 5000
export const saveAcpAgentRequestTimeoutMsMax = 600000

export const SaveAcpAgentRequest = zod.object({
  name: (() => {
    const trimmed = 100
    return zod
      .stringFormat('utf16-length', saveAcpAgentRequestNameRegExp)
      .refine((value) => value.trim().length <= trimmed, {
        error: 'trimmed UTF-16 length exceeds the contract limit',
      })
  })(),
  preset: AcpPresetKind,
  enabled: zod.boolean().exactOptional(),
  command: (() => {
    const raw = 1024
    return zod
      .stringFormat('utf16-length', saveAcpAgentRequestCommandRegExp)
      .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
  })(),
  args: zod
    .array(
      (() => {
        const raw = 4096
        return zod
          .stringFormat('utf16-length', saveAcpAgentRequestArgsItemRegExp)
          .refine((value) => value.length <= raw, {
            error: 'UTF-16 length exceeds the contract limit',
          })
      })(),
    )
    .max(saveAcpAgentRequestArgsMax)
    .exactOptional(),
  env: AcpEnvVars.exactOptional(),
  timeoutMs: zod
    .int()
    .min(saveAcpAgentRequestTimeoutMsMin)
    .max(saveAcpAgentRequestTimeoutMsMax)
    .exactOptional(),
})

export type SaveAcpAgentRequest = zod.input<typeof SaveAcpAgentRequest>
export type SaveAcpAgentRequestOutput = zod.output<typeof SaveAcpAgentRequest>

export const acpAgentViewTimeoutMsMin = 5000
export const acpAgentViewTimeoutMsMax = 600000

export const acpAgentViewConfigOptionsMax = 16

export const AcpAgentView = zod.object({
  id: Identifier,
  name: zod.string(),
  preset: AcpPresetKind,
  enabled: zod.boolean(),
  command: zod.string(),
  args: zod.array(zod.string()),
  hasEnv: zod.boolean(),
  envKeys: zod.array(zod.string()),
  timeoutMs: zod.int().min(acpAgentViewTimeoutMsMin).max(acpAgentViewTimeoutMsMax),
  status: AcpAgentStatus,
  agentName: zod.string().exactOptional(),
  agentVersion: zod.string().exactOptional(),
  supportsLoadSession: zod.boolean().exactOptional(),
  supportsImages: zod.boolean().exactOptional(),
  supportsMcpHttp: zod
    .boolean()
    .exactOptional()
    .describe('该 ACP 代理是否声明支持 HTTP 传输类型的 MCP 服务器透传'),
  configOptions: zod
    .array(AcpConfigOption)
    .max(acpAgentViewConfigOptionsMax)
    .exactOptional()
    .describe('最近一次连接探测或真实会话缓存的代理配置项，供草稿态预先选择'),
  lastError: zod.string().exactOptional(),
})

export type AcpAgentView = zod.input<typeof AcpAgentView>
export type AcpAgentViewOutput = zod.output<typeof AcpAgentView>

export const AcpAgentsState = zod.object({
  enabled: zod.boolean(),
  profiles: zod.array(AcpAgentView),
})

export type AcpAgentsState = zod.input<typeof AcpAgentsState>
export type AcpAgentsStateOutput = zod.output<typeof AcpAgentsState>

export const WorkspacePath = (() => {
  const raw = 1024
  return zod
    .string()
    .min(1)
    .refine((value) => value.length <= raw, { error: 'UTF-16 length exceeds the contract limit' })
})().describe('工作区相对路径（使用 `/` 分隔，`.` 表示根目录）')

export type WorkspacePath = zod.input<typeof WorkspacePath>
export type WorkspacePathOutput = zod.output<typeof WorkspacePath>

export const WorkspaceTreeEntryKind = zod.enum(['dir', 'file'])

export type WorkspaceTreeEntryKind = zod.input<typeof WorkspaceTreeEntryKind>
export type WorkspaceTreeEntryKindOutput = zod.output<typeof WorkspaceTreeEntryKind>

export const workspaceTreeEntrySizeMin = 0

export const WorkspaceTreeEntry = zod.object({
  name: zod.string().min(1),
  path: WorkspacePath,
  kind: WorkspaceTreeEntryKind,
  size: zod.int().min(workspaceTreeEntrySizeMin).exactOptional(),
  locked: zod.boolean().exactOptional(),
  lockedReason: zod.string().exactOptional(),
})

export type WorkspaceTreeEntry = zod.input<typeof WorkspaceTreeEntry>
export type WorkspaceTreeEntryOutput = zod.output<typeof WorkspaceTreeEntry>

export const WorkspaceTreeResponse = zod.object({
  path: WorkspacePath,
  entries: zod.array(WorkspaceTreeEntry),
  truncated: zod.boolean(),
})

export type WorkspaceTreeResponse = zod.input<typeof WorkspaceTreeResponse>
export type WorkspaceTreeResponseOutput = zod.output<typeof WorkspaceTreeResponse>

export const WorkspaceFileEol = zod.enum(['lf', 'crlf', 'mixed', 'none'])

export type WorkspaceFileEol = zod.input<typeof WorkspaceFileEol>
export type WorkspaceFileEolOutput = zod.output<typeof WorkspaceFileEol>

export const workspaceFileResponseLineCountMin = 0

export const workspaceFileResponseBytesMin = 0

export const WorkspaceFileResponse = zod.object({
  path: WorkspacePath,
  content: zod.string(),
  language: zod.string(),
  lineCount: zod.int().min(workspaceFileResponseLineCountMin),
  bytes: zod.int().min(workspaceFileResponseBytesMin),
  truncated: zod.boolean(),
  eol: WorkspaceFileEol,
  binary: zod.boolean(),
})

export type WorkspaceFileResponse = zod.input<typeof WorkspaceFileResponse>
export type WorkspaceFileResponseOutput = zod.output<typeof WorkspaceFileResponse>

export const workspaceSearchMatchMatchStartMin = 0

export const workspaceSearchMatchMatchEndMin = 0

export const WorkspaceSearchMatch = zod.object({
  path: WorkspacePath,
  line: zod.int().min(1),
  text: zod.string(),
  matchStart: zod.int().min(workspaceSearchMatchMatchStartMin),
  matchEnd: zod.int().min(workspaceSearchMatchMatchEndMin),
})

export type WorkspaceSearchMatch = zod.input<typeof WorkspaceSearchMatch>
export type WorkspaceSearchMatchOutput = zod.output<typeof WorkspaceSearchMatch>

export const WorkspaceSearchResponse = zod.object({
  query: zod.string().min(1),
  path: WorkspacePath,
  matches: zod.array(WorkspaceSearchMatch),
  truncated: zod.boolean(),
  incomplete: zod.boolean(),
})

export type WorkspaceSearchResponse = zod.input<typeof WorkspaceSearchResponse>
export type WorkspaceSearchResponseOutput = zod.output<typeof WorkspaceSearchResponse>

export const WorkspaceGitUnavailableReason = zod.enum(['not_git_repo', 'git_not_found'])

export type WorkspaceGitUnavailableReason = zod.input<typeof WorkspaceGitUnavailableReason>
export type WorkspaceGitUnavailableReasonOutput = zod.output<typeof WorkspaceGitUnavailableReason>

export const WorkspaceGitFileStatus = zod.enum([
  'modified',
  'added',
  'deleted',
  'renamed',
  'untracked',
])

export type WorkspaceGitFileStatus = zod.input<typeof WorkspaceGitFileStatus>
export type WorkspaceGitFileStatusOutput = zod.output<typeof WorkspaceGitFileStatus>

export const WorkspaceGitDiffScope = zod.enum(['unstaged', 'staged'])

export type WorkspaceGitDiffScope = zod.input<typeof WorkspaceGitDiffScope>
export type WorkspaceGitDiffScopeOutput = zod.output<typeof WorkspaceGitDiffScope>

export const WorkspaceGitEntry = zod.object({
  path: WorkspacePath,
  status: WorkspaceGitFileStatus,
  staged: zod.boolean(),
  unstaged: zod.boolean(),
  originalPath: WorkspacePath.exactOptional(),
})

export type WorkspaceGitEntry = zod.input<typeof WorkspaceGitEntry>
export type WorkspaceGitEntryOutput = zod.output<typeof WorkspaceGitEntry>

export const WorkspaceGitStatusResponse = zod.object({
  available: zod.boolean(),
  reason: WorkspaceGitUnavailableReason.exactOptional(),
  branch: zod.string().exactOptional(),
  headShort: zod.string().exactOptional(),
  entries: zod.array(WorkspaceGitEntry),
  truncated: zod.boolean(),
})

export type WorkspaceGitStatusResponse = zod.input<typeof WorkspaceGitStatusResponse>
export type WorkspaceGitStatusResponseOutput = zod.output<typeof WorkspaceGitStatusResponse>

export const WorkspaceGitDiffResponse = zod.object({
  path: WorkspacePath,
  scope: WorkspaceGitDiffScope,
  status: WorkspaceGitFileStatus,
  diff: zod.string(),
  truncated: zod.boolean(),
  binary: zod.boolean(),
})

export type WorkspaceGitDiffResponse = zod.input<typeof WorkspaceGitDiffResponse>
export type WorkspaceGitDiffResponseOutput = zod.output<typeof WorkspaceGitDiffResponse>
export const GetWorkspaceTreeParams = zod.object({
  path: WorkspacePath.exactOptional(),
  includeIgnored: zod.boolean().exactOptional(),
})

export type GetWorkspaceTreeParams = zod.input<typeof GetWorkspaceTreeParams>
export type GetWorkspaceTreeParamsOutput = zod.output<typeof GetWorkspaceTreeParams>

export const GetWorkspaceFileParams = zod.object({
  path: WorkspacePath,
})

export type GetWorkspaceFileParams = zod.input<typeof GetWorkspaceFileParams>
export type GetWorkspaceFileParamsOutput = zod.output<typeof GetWorkspaceFileParams>

export const searchWorkspaceParamsMaxMatchesMax = 200

export const SearchWorkspaceParams = zod.object({
  q: zod.string().min(1),
  path: WorkspacePath.exactOptional(),
  caseSensitive: zod.boolean().exactOptional(),
  regex: zod.boolean().exactOptional(),
  include: zod.string().min(1).exactOptional(),
  maxMatches: zod.int().min(1).max(searchWorkspaceParamsMaxMatchesMax).exactOptional(),
})

export type SearchWorkspaceParams = zod.input<typeof SearchWorkspaceParams>
export type SearchWorkspaceParamsOutput = zod.output<typeof SearchWorkspaceParams>

export const GetWorkspaceGitDiffParams = zod.object({
  path: WorkspacePath,
  scope: WorkspaceGitDiffScope.exactOptional(),
})

export type GetWorkspaceGitDiffParams = zod.input<typeof GetWorkspaceGitDiffParams>
export type GetWorkspaceGitDiffParamsOutput = zod.output<typeof GetWorkspaceGitDiffParams>

export const GetModelStatusParams = zod.object({
  instanceId: Identifier,
  modelId: ModelId,
})

export type GetModelStatusParams = zod.input<typeof GetModelStatusParams>
export type GetModelStatusParamsOutput = zod.output<typeof GetModelStatusParams>
