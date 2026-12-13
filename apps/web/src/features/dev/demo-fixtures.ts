import type {
  AcpAgentsState,
  Conversation,
  ConversationSnapshot,
  McpServersState,
  Message,
  ModelAdapters,
  ModelDefinition,
  ModelStatus,
  Project,
  ProvidersState,
  Run,
  ServiceMeta,
  SessionView,
} from '@/api'
import { BUILTIN_PI_AGENT_ID } from '@/lib'
import {
  BATCH_AGE_BUCKETS_MIN,
  BATCH_TOPICS,
  BATCH_VERBS,
  DEMO_ACP_STATE,
  DEMO_ADAPTERS,
  DEMO_ASHORE_PROJECT,
  DEMO_BROKEN_SEL,
  DEMO_CHATGPT_MODELS,
  DEMO_DIFFS,
  DEMO_ENDPOINT_MODELS,
  DEMO_MCP_STATE,
  DEMO_MODEL_OK,
  DEMO_PROVIDERS,
  DEMO_SEL,
  DEMO_TEXTS,
  DEMO_UNREAD_DONE_CONVERSATION_ID,
  DEMO_UNREAD_DONE_RUN_ID,
  DEMO_UNREAD_FAILED_CONVERSATION_ID,
  DEMO_UNREAD_FAILED_RUN_ID,
  DEMO_WORKBENCH_UNREAD_OUTCOMES,
} from './demo-corpus'
import type { DemoScenarioId } from './state'

export interface DemoDataset {
  meta: ServiceMeta
  projects: Project[]
  conversations: Conversation[]
  snapshots: Map<string, ConversationSnapshot>
  adapters: ModelAdapters
  providers: ProvidersState
  providerModels: Map<string, ModelDefinition[]>
  mcpServers: McpServersState
  acpAgents: AcpAgentsState
}

type ToolStep = NonNullable<Message['toolSteps']>[number]
type ProcessItem = NonNullable<Message['process']>[number]

export const DEMO_APPROVAL_CONVERSATION_ID = 'demo-conv-approval'
export const DEMO_APPROVAL_RUN_ID = 'demo-run-approval'
export const DEMO_APPROVAL_ID = '11111111-2222-4333-8444-555555555555'
export const DEMO_CMD_APPROVAL_CONVERSATION_ID = 'demo-conv-approval-cmd'
export const DEMO_CMD_APPROVAL_RUN_ID = 'demo-run-approval-cmd'
export const DEMO_CMD_APPROVAL_ID = '22222222-3333-4444-8555-666666666666'
export const DEMO_MCP_APPROVAL_CONVERSATION_ID = 'demo-conv-approval-mcp'
export const DEMO_MCP_APPROVAL_RUN_ID = 'demo-run-approval-mcp'
export const DEMO_MCP_APPROVAL_ID = '33333333-4444-4555-8666-777777777777'
export const DEMO_SUPPRESS_AUTO_OPEN_CONVERSATION_IDS: ReadonlySet<string> = new Set([
  DEMO_APPROVAL_CONVERSATION_ID,
  DEMO_CMD_APPROVAL_CONVERSATION_ID,
  DEMO_MCP_APPROVAL_CONVERSATION_ID,
])
export const DEMO_RUNNING_CONVERSATION_ID = 'demo-conv-running-tool'
export const DEMO_RUNNING_RUN_ID = 'demo-run-running-tool'
export const DEMO_RUNNING_CMD_CONVERSATION_ID = 'demo-conv-running-cmd'
export const DEMO_RUNNING_CMD_RUN_ID = 'demo-run-running-cmd'
export const DEMO_RUNNING_CHAT_CONVERSATION_ID = 'demo-conv-running-chat'
export const DEMO_RUNNING_CHAT_RUN_ID = 'demo-run-running-chat'
export {
  DEMO_UNREAD_DONE_CONVERSATION_ID,
  DEMO_UNREAD_DONE_RUN_ID,
  DEMO_UNREAD_FAILED_CONVERSATION_ID,
  DEMO_UNREAD_FAILED_RUN_ID,
  DEMO_WORKBENCH_UNREAD_OUTCOMES,
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const msg = (
  id: string,
  role: Message['role'],
  content: string,
  minutesAgo: number,
  extra: Partial<Message> = {},
): Message => ({ id, role, content, createdAt: ago(minutesAgo), status: 'complete', ...extra })

function conv(
  id: string,
  title: string,
  cAgo: number,
  uAgo: number,
  extra: Partial<Conversation> & { project?: Project } = {},
): Conversation {
  const { project, ...rest } = extra
  return {
    id,
    title,
    createdAt: ago(cAgo),
    updatedAt: ago(uAgo),
    pinned: false,
    selection: DEMO_SEL,
    binding: DEMO_SEL,
    ...(project
      ? {
          agent: {
            projectId: project.id,
            workspaceName: project.workspaceName,
            executionMode: project.executionMode ?? 'auto_edit',
          },
        }
      : {}),
    ...rest,
  }
}

const run = (
  id: string,
  conversationId: string,
  status: Run['status'],
  cAgo: number,
  uAgo: number,
  extra: Partial<Run> = {},
): Run => ({
  id,
  conversationId,
  status,
  createdAt: ago(cAgo),
  updatedAt: ago(uAgo),
  target: DEMO_SEL,
  ...extra,
})

const doneStep = (
  tool: ToolStep['tool'],
  summary: string,
  minutesAgo: number,
  durationMs: number,
  extra: Partial<ToolStep> = {},
): ToolStep => ({
  tool,
  status: 'completed',
  summary,
  startedAt: ago(minutesAgo),
  durationMs,
  ...extra,
})

function withSteps(
  toolSteps: ToolStep[],
  opts: {
    thinking?: [id: string, text: string, durationMs: number]
    noteAfter?: [index: number, id: string, text: string]
  } = {},
): Pick<Message, 'thinking' | 'toolSteps' | 'process'> {
  const process: ProcessItem[] = opts.thinking
    ? [
        {
          kind: 'thinking',
          id: opts.thinking[0],
          text: opts.thinking[1],
          durationMs: opts.thinking[2],
        },
      ]
    : []
  toolSteps.forEach((_, stepIndex) => {
    process.push({ kind: 'tool', stepIndex })
    if (opts.noteAfter?.[0] === stepIndex) {
      process.push({ kind: 'note', id: opts.noteAfter[1], text: opts.noteAfter[2] })
    }
  })
  return {
    ...(opts.thinking ? { thinking: opts.thinking[1] } : {}),
    ...(toolSteps.length ? { toolSteps } : {}),
    process,
  }
}

const buildPiSession = (conversation: Conversation, model: ModelStatus): SessionView => ({
  agent: {
    id: BUILTIN_PI_AGENT_ID,
    kind: 'pi',
    label: '内置 Pi',
  },
  ready: model.configured,
  ...(model.configured
    ? {}
    : {
        ...(model.reason ? { unavailableReason: model.reason } : {}),
        recoveryTarget: 'models',
      }),
  capabilities: {
    approvalModel: 'workspace_tiers',
    supportsImages: Boolean(model.supportsImages),
    supportsMcp: true,
    supportsMcpHttp: true,
    supportsRegenerate: !conversation.agent,
  },
})

const snap = (
  conversation: Conversation,
  messages: Message[],
  currentRun: Run | null = null,
  sequence = messages.length,
  model: ModelStatus = structuredClone(DEMO_MODEL_OK),
): [string, ConversationSnapshot] => [
  conversation.id,
  {
    conversation,
    messages,
    run: currentRun,
    sequence,
    model,
    session: buildPiSession(conversation, model),
  },
]

const qa = (
  conversation: Conversation,
  user: string,
  assistant: string,
  uAgo: number,
  aAgo: number,
  opts: {
    userExtra?: Partial<Message>
    assistantExtra?: Partial<Message>
    currentRun?: Run | null
    sequence?: number
    model?: ModelStatus
  } = {},
): [string, ConversationSnapshot] =>
  snap(
    conversation,
    [
      msg(`${conversation.id}-u1`, 'user', user, uAgo, opts.userExtra),
      msg(`${conversation.id}-a1`, 'assistant', assistant, aAgo, opts.assistantExtra),
    ],
    opts.currentRun ?? null,
    opts.sequence ?? 2,
    opts.model,
  )

const pendingApproval = (
  conversation: Conversation,
  prompt: string,
  runId: string,
  agoMin: number,
  steps: ToolStep[],
  thinking: [id: string, text: string, durationMs: number],
  opts: {
    noteAfter?: [index: number, id: string, text: string]
    mcpServerIds?: string[]
  } = {},
): [string, ConversationSnapshot] =>
  qa(conversation, prompt, '', agoMin + 2, agoMin, {
    assistantExtra: {
      status: 'streaming',
      ...withSteps(steps, { thinking, ...(opts.noteAfter ? { noteAfter: opts.noteAfter } : {}) }),
    },
    currentRun: run(runId, conversation.id, 'running', agoMin + 2, agoMin, {
      thinkingLevel: 'medium',
      executionMode: 'read_only',
      ...(opts.mcpServerIds ? { mcpServerIds: opts.mcpServerIds } : {}),
    }),
    sequence: steps.length + 2,
  })

function baseDataset(overrides: Partial<DemoDataset> = {}): DemoDataset {
  return {
    meta: {
      apiVersion: 1,
      engine: 'pi',
      ...structuredClone(DEMO_MODEL_OK),
      capabilities: {
        tools: true,
        editFiles: true,
        runCommands: true,
        mcp: true,
        mcpStdio: true,
        acp: true,
      },
    },
    projects: [],
    conversations: [],
    snapshots: new Map(),
    adapters: structuredClone(DEMO_ADAPTERS),
    providers: structuredClone(DEMO_PROVIDERS),
    providerModels: new Map([
      ['demo-anthropic', structuredClone(DEMO_ENDPOINT_MODELS)],
      ['demo-chatgpt', structuredClone(DEMO_CHATGPT_MODELS)],
      ['demo-broken-gateway', structuredClone([DEMO_ENDPOINT_MODELS[0]!])],
    ]),
    mcpServers: structuredClone(DEMO_MCP_STATE),
    acpAgents: structuredClone(DEMO_ACP_STATE),
    ...overrides,
  }
}

function buildWorkbench(): DemoDataset {
  const longWs = 'super-long-unspaced-monorepo-workspace-name-for-ellipsis-check'
  const readOnlyAshore: Project = { ...DEMO_ASHORE_PROJECT, executionMode: 'read_only' }
  const runtimeProject: Project = {
    id: 'demo-proj-runtime',
    name: 'Runtime SDK',
    workspaceName: 'agent-runtime',
    shortName: 'RT',
    color: 'ochre',
    executionMode: 'read_only',
  }
  const longProject: Project = {
    id: 'demo-proj-long',
    name: longWs,
    workspaceName: longWs,
    color: 'plum',
    executionMode: 'read_only',
  }
  const mcpApprovalMeta = {
    serverId: 'demo-mcp-local',
    serverName: 'Workspace Tools (演示)',
    toolName: 'inspect_bundle',
    argsPreview:
      '{\n  "targets": ["out/web/assets", "out/renderer/assets"],\n  "checkDevLeak": true,\n  "maxChunkKiB": 512\n}',
    argsTruncated: true,
    destructiveHint: false,
  }
  const brokenModel: ModelStatus = {
    selection: DEMO_BROKEN_SEL,
    target: DEMO_BROKEN_SEL,
    model: { provider: 'demo', id: 'claude-sonnet-4' },
    configured: false,
    reason: 'auth_required',
  }

  const cRunningCmd = conv(
    DEMO_RUNNING_CMD_CONVERSATION_ID,
    '执行中：后端重试策略验证与实时日志',
    5,
    0.5,
    { project: DEMO_ASHORE_PROJECT, mcpServerIds: ['demo-mcp-docs'] },
  )
  const cRunningTool = conv(DEMO_RUNNING_CONVERSATION_ID, '重构 SSE 断流退避与状态投影', 8, 1, {
    project: runtimeProject,
  })
  const cRunningChat = conv(DEMO_RUNNING_CHAT_CONVERSATION_ID, '整理发布说明与迁移检查清单', 6, 2)
  const cUnreadDone = conv(
    DEMO_UNREAD_DONE_CONVERSATION_ID,
    '评审前端状态流设计与无障碍规范',
    18,
    3,
    { project: runtimeProject },
  )
  const cUnreadFailed = conv(
    DEMO_UNREAD_FAILED_CONVERSATION_ID,
    '执行夜间回归构建并归档日志',
    24,
    5,
    { project: DEMO_ASHORE_PROJECT },
  )
  const cRuntimeIdle = conv('demo-conv-runtime-idle', '梳理流式工具并发锁与取消语义', 1580, 1500, {
    project: runtimeProject,
  })
  const cAgent = conv('demo-conv-agent', 'Agent 多轮修改：3 轮 Diff · 命令 · MCP', 60, 4, {
    pinned: true,
    project: DEMO_ASHORE_PROJECT,
    mcpServerIds: ['demo-mcp-docs'],
  })
  const cBoundary = conv(
    'demo-conv-boundary',
    '过程轨与审阅台边界：查阅组 · 多修订 · 截断 Diff',
    95,
    25,
    { project: DEMO_ASHORE_PROJECT },
  )
  const cBroken = conv('demo-conv-recovery', '异常：模型凭据失效与修复引导', 65, 50, {
    selection: DEMO_BROKEN_SEL,
    binding: DEMO_BROKEN_SEL,
  })
  const cInterrupted = conv('demo-conv-interrupted', '断线：服务中断与 Mermaid 降级样例', 80, 60)
  const cCancelled = conv('demo-conv-cancelled', '中断：手动停止后的半截回复', 1650, 1620)

  const entries: Array<[string, ConversationSnapshot]> = [
    snap(
      cAgent,
      [
        msg(
          'demo-ag-u1',
          'user',
          '按设计规范新增布局透视样式、更新开发入口并清理旧占位文件。',
          22,
          {
            attachments: [{ name: 'dev-toolbar-notes.txt', mimeType: 'text/plain', size: 1420 }],
          },
        ),
        msg(
          'demo-ag-a1',
          'assistant',
          '已通过文档检索 MCP 确认顶栏安全区与单向依赖约定，并完成新增、修改、删除三类文件改动；点击右上角 **随行审阅台** 可按状态色逐项复核 Diff。',
          16,
          withSteps(
            [
              doneStep('mcp_tool', '检索前端架构与样式门禁文档', 21, 260, {
                mcp: {
                  serverId: 'demo-mcp-docs',
                  serverName: 'Docs Search (演示)',
                  toolName: 'search_docs',
                  argsPreview: '{"query":"web-modules 顶栏 --chrome-top"}',
                  readOnlyHint: true,
                },
                output: '命中 2 篇文档：docs/frontend-architecture.md、DESIGN.md',
              }),
              doneStep('read_file', '核对三轨顶栏与拖拽安全区', 20, 95, {
                path: 'apps/web/src/app/shell/AppTopBar.tsx',
                input: { startLine: 1, lineCount: 115 },
              }),
              doneStep('create_file', '新建布局透视样式表', 19, 110, {
                path: 'apps/web/src/features/dev/dev-tools.css',
                createDirs: ['apps/web/src/features/dev'],
                appliedDiff: DEMO_DIFFS.create,
              }),
              doneStep('edit_file', '首次接入开发态 DevHost 动态入口', 18, 120, {
                path: 'apps/web/src/main.tsx',
                appliedDiff: DEMO_DIFFS.edit,
              }),
              doneStep('edit_file', '补充测试环境门控，避免单测误挂载 DevHost', 18, 80, {
                path: 'apps/web/src/main.tsx',
                appliedDiff: DEMO_DIFFS.editRev2,
              }),
              doneStep('delete_file', '移除废弃的旧版横幅占位', 17, 60, {
                path: 'apps/web/src/features/dev/legacy-banner.ts',
                appliedDiff: DEMO_DIFFS.delete,
              }),
            ],
            {
              thinking: [
                'think-ag-1',
                '先检索架构规范与顶栏安全区，再依次落盘新增、修改与删除三类文件改动。',
                420,
              ],
              noteAfter: [1, 'note-ag-1', '顶栏布局已确认，开始写入三类文件变更。'],
            },
          ),
        ),
        msg('demo-ag-u2', 'user', '把工作台宽度上限调到 72%，并同步更新设计文档说明。', 12),
        msg(
          'demo-ag-a2',
          'assistant',
          '已更新布局常量上限至 `72%`（默认 `48%`，最小 `300px`），并在 `DESIGN.md` 中同步了五视图工作台与普通对话降级说明。',
          10,
          withSteps([
            doneStep('edit_file', '调整工作台默认占比与 72% 宽度上限', 11, 130, {
              path: 'apps/web/src/app/shell/workbench-layout.ts',
              appliedDiff: DEMO_DIFFS.editLayout,
            }),
            doneStep('edit_file', '同步四区工作台与五视图说明文档', 10, 95, {
              path: 'DESIGN.md',
              appliedDiff: DEMO_DIFFS.editDoc,
            }),
          ]),
        ),
        msg('demo-ag-u3', 'user', '补一个多轮审阅单测并跑一下边界门禁测试，确认全部通过。', 8),
        msg(
          'demo-ag-a3',
          'assistant',
          '已补齐 `workbench-state.test.ts` 单测、通过 MCP 复核模块边界且回归测试全部通过（5/5）；在右侧 **审阅** 页签可通过轮次下拉逐轮复核这 3 轮修改。',
          4,
          {
            thinking:
              '先补齐多轮审阅模型单测并导出分组接口，再按补充要求通过 MCP 复核模块边界并运行回归测试。',
            toolSteps: [
              doneStep('create_file', '新增多轮审阅模型单元测试', 7, 85, {
                path: 'apps/web/test/unit/workbench-state.test.ts',
                appliedDiff: DEMO_DIFFS.createTest,
              }),
              doneStep('edit_file', '导出多轮审阅分组投影接口', 6, 65, {
                path: 'apps/web/src/features/workbench/index.ts',
                appliedDiff: DEMO_DIFFS.editExport,
              }),
              doneStep('mcp_tool', '复核前端模块单向依赖规则', 6, 190, {
                mcp: {
                  serverId: 'demo-mcp-docs',
                  serverName: 'Docs Search (演示)',
                  toolName: 'search_docs',
                  argsPreview: '{"query":"web-modules workbench barrel 依赖边界"}',
                  readOnlyHint: true,
                },
                output:
                  '命中 docs/frontend-architecture.md：features/workbench 仅依赖 components/api/platform/lib，无反向依赖。',
              }),
              doneStep('run_command', '命令已退出 (0)', 5, 1480, {
                path: '.',
                command: {
                  program: 'node.exe',
                  args: ['--test', 'scripts/dev/test/git-info.test.mjs'],
                  via: 'exe',
                },
                output:
                  '✔ readGitInfo reads standard branch and loose commit hash\n✔ readGitInfo resolves linked git worktree pointer file\nℹ tests 5 · pass 5 · fail 0',
              }),
            ],
            process: [
              {
                kind: 'thinking',
                id: 'think-ag-3-1',
                text: '先补齐多轮审阅模型单测，并从 workbench 桶文件导出分组投影接口。',
                durationMs: 320,
              },
              { kind: 'note', id: 'note-ag-3-1', text: '补齐多轮审阅单测并导出分组接口' },
              { kind: 'tool', stepIndex: 0 },
              { kind: 'tool', stepIndex: 1 },
              {
                kind: 'steer',
                id: 'steer-ag-3',
                text: '顺便用 MCP 复核下跨模块依赖规则，确保不要引入反向引用。',
                createdAt: ago(6),
                delivery: 'immediate',
              },
              {
                kind: 'thinking',
                id: 'think-ag-3-2',
                text: '收到补充要求，先调用文档检索 MCP 核对模块依赖边界，再执行回归单测验证。',
                durationMs: 280,
              },
              { kind: 'note', id: 'note-ag-3-2', text: '复核模块依赖边界并运行回归单测' },
              { kind: 'tool', stepIndex: 2 },
              { kind: 'tool', stepIndex: 3 },
            ],
          },
        ),
      ],
      run('demo-run-agent-3', cAgent.id, 'completed', 8, 4, {
        thinkingLevel: 'medium',
        executionMode: 'auto_edit',
        mcpServerIds: ['demo-mcp-docs'],
      }),
      14,
    ),
    qa(
      conv('demo-conv-rich', '富文本：公式 · Mermaid · 宽表格 · Callout', 50, 12, {
        pinned: true,
      }),
      '输出一份包含 KaTeX 公式、Mermaid 图表、宽表格、任务列表与四类 Callout 的 Markdown 综合样例。',
      DEMO_TEXTS.richMarkdown,
      14,
      12,
    ),
    snap(conv('demo-conv-attachments', '长对话与超长提问：折叠 · 附件 · 轮次轨 · 思考', 120, 20), [
      msg('demo-att-u1', 'user', DEMO_TEXTS.longUserPrompt, 65),
      msg(
        'demo-att-a1',
        'assistant',
        `已完成四项排查（本轮无工具调用，展示独立思考轨 \`SingleThinkingRail\`）：

1. **顶栏与 DPI**：三轨 Grid 锁定 \`40px\` 高度与外侧安全区，分数缩放不裁切标题。
2. **超长提问折叠**：上方多段提问已超 \`136px\` 阈值，可点击 **展开完整提问 / 收起长提问** 检查遮罩。
3. **轮次刻度轨**：本会话共 4 轮且纵向溢出，宽屏（\`≥ 960px\`）右侧显示 \`TurnRail\`，上滚浮出 **回到底部**。`,
        60,
        withSteps([], { thinking: ['think-long-1', DEMO_TEXTS.longThinking, 3200] }),
      ),
      msg(
        'demo-att-u2',
        'user',
        '附上设计参考与日志片段，核对顶栏徽标在浅/深对比度下的表现。',
        52,
        {
          attachments: [
            { name: 'topbar-mockup-light.png', mimeType: 'image/png', size: 84_210 },
            { name: 'contrast-audit.txt', mimeType: 'text/plain', size: 2_380 },
          ],
        },
      ),
      msg(
        'demo-att-a2',
        'assistant',
        `已核对附件：
- 常态 \`DEV\` 胶囊复用 \`bg-accent\` + \`text-muted-foreground\`，激活态切至 \`bg-warning-soft\` + \`DEMO\` 满足 WCAG AA；
- 徽标锁定 \`h-6\` 与 \`max-w-[176px]\`，悬停与展开仅变色不改盒模型。`,
        48,
      ),
      msg('demo-att-u3', 'user', '', 40, {
        attachments: [
          { name: 'viewport-breakpoints-report.txt', mimeType: 'text/plain', size: 6_420 },
        ],
      }),
      msg(
        'demo-att-a3',
        'assistant',
        `已读取纯附件断点报告（无正文提问隐藏复制钮，轮次目录以 \`viewport-breakpoints-report.txt\` 作预览）：
- \`1280px\`：三栏与审阅台并行展开，右侧轮次轨可见；
- \`960px\`：临近容器查询阈值，轮次轨按宽屏门控自动显隐；
- \`640px / 390px\`：侧栏与审阅台退化为抽屉，顶栏自动折叠分支名。`,
        36,
      ),
      msg('demo-att-u4', 'user', '流式输出期间用户主动上翻历史轮次会抢滚吗？', 28),
      msg(
        'demo-att-a4',
        'assistant',
        '不会。`useTranscriptScroll` 检测到主动上滚后会暂停贴底并浮出「新内容生成中 ↓」，点击后恢复跟随。',
        25,
      ),
    ]),
    qa(
      cBoundary,
      '集中验证只读查阅折叠组（含失败项）、同文件多修订切换、超 16 KiB 截断 Diff，以及已拒绝/已取代状态。',
      '已在过程轨与审阅台构造边界样本：查阅组展开「查阅了 4 处」左侧树并自动展开失败项；`demo-router.ts` 支持切换「第 1 次（失败）/ 第 2 次（通过）」并显示 `16 KiB` 截断横幅；另含被拒绝的 `cmd.exe` 批处理与已取代补丁。',
      34,
      30,
      {
        assistantExtra: withSteps(
          [
            doneStep('list_files', '列出 42 项文件', 34, 45, {
              path: 'apps/web/src/features/chat',
            }),
            doneStep('find_files', '匹配 7 个样式表', 34, 52, {
              path: 'apps/web/src/features/chat',
              input: { pattern: '*.css' },
            }),
            doneStep('search_text', '命中 2 处折叠阈值', 33, 68, {
              path: 'apps/web/src/features/chat',
              input: { query: 'PROMPT_CLAMP_THRESHOLD', include: '*.tsx' },
            }),
            {
              tool: 'read_file',
              path: 'apps/web/src/missing-legacy.ts',
              input: { startLine: 1, lineCount: 60 },
              status: 'failed',
              summary: '文件不存在（演示只读失败分层）',
              startedAt: ago(33),
              durationMs: 18,
            },
            {
              tool: 'edit_file',
              path: 'apps/web/src/features/dev/demo-router.ts',
              status: 'failed',
              summary: '目标片段冲突（第 1 次尝试失败）',
              startedAt: ago(32),
              durationMs: 75,
            },
            doneStep('edit_file', '已合并写入（超 16 KiB 截断预览）', 31, 130, {
              path: 'apps/web/src/features/dev/demo-router.ts',
              appliedDiff: DEMO_DIFFS.truncated,
              diffTruncated: true,
            }),
            {
              tool: 'run_command',
              path: '.',
              status: 'rejected',
              summary: '已拒绝执行批处理脚本',
              startedAt: ago(31),
              command: {
                program: 'C:\\Windows\\System32\\cmd.exe',
                args: ['/c', 'scripts\\check-env.cmd', '--verbose'],
                via: 'cmd_script',
              },
            },
            {
              tool: 'edit_file',
              path: 'apps/web/src/styles/theme.css',
              status: 'superseded',
              summary: '已被后续追问取代',
              startedAt: ago(30),
            },
          ],
          {
            thinking: [
              'think-bnd-1',
              '先并行查阅工作区结构，再演示同文件失败重试、截断 Diff、拒绝批处理命令与取代态。',
              380,
            ],
          },
        ),
        currentRun: run('demo-run-boundary-1', cBoundary.id, 'completed', 34, 30, {
          thinkingLevel: 'medium',
          executionMode: 'auto_edit',
        }),
        sequence: 6,
      },
    ),
    qa(
      conv('demo-conv-long-narrative', '长任务压测：轮次折叠 · 插话转向 · 自愈恢复', 36, 28, {
        project: DEMO_ASHORE_PROJECT,
      }),
      '把聊天过程面板升级为轮次手风琴，并修复所有受影响的单测和样式检查。',
      '已完成全链路重构并跑通全部检查：\n\n1. 过程区升级为轮次手风琴，支持失败→重试自愈配对、中途直接插话转向与更早步骤折包；\n2. 底部交付区仅保留本轮实际完成的文件修改，验证命令与日志收拢在对应步骤与随行审阅台中。\n\n详细文件变更可点击下方交付区直接打开随行审阅台查看。',
      35,
      28,
      {
        assistantExtra: {
          toolSteps: [
            doneStep('search_text', '命中 14 处引用', 35, 65, {
              path: 'apps/web/src/features/chat',
              input: { query: 'ProcessRail' },
            }),
            doneStep('read_file', '读取主组件', 35, 55, {
              path: 'apps/web/src/features/chat/components/ProcessRail.tsx',
              input: { startLine: 1, lineCount: 120 },
            }),
            doneStep('edit_file', '新增叙事投影', 34, 110, {
              path: 'apps/web/src/features/chat/state/process-narrative.ts',
              appliedDiff: DEMO_DIFFS.approval,
            }),
            doneStep('edit_file', '更新过程组件', 33, 120, {
              path: 'apps/web/src/features/chat/components/ProcessRail.tsx',
              appliedDiff: DEMO_DIFFS.approval,
            }),
            {
              tool: 'run_command',
              path: '.',
              status: 'failed',
              summary: '退出码 1',
              startedAt: ago(32),
              durationMs: 1450,
              command: { program: 'pnpm', args: ['run', 'test:web:unit'] },
              output:
                'RUN vitest\nFAIL apps/web/test/unit/chat-state.test.ts\nAssertionError: expected neutral to equal danger\n[输出已截断]',
            },
            doneStep('edit_file', '修正回执排序', 31, 95, {
              path: 'apps/web/src/features/chat/state/deliverables.ts',
              appliedDiff: DEMO_DIFFS.approval,
            }),
            doneStep('run_command', '退出码 0', 30, 1120, {
              path: '.',
              command: { program: 'pnpm', args: ['run', 'test:web:unit'] },
              output:
                'PASS apps/web/test/unit/chat-state.test.ts\nPASS apps/web/test/unit/process-narrative.test.ts',
            }),
            doneStep('run_command', '退出码 0', 29, 860, {
              path: '.',
              command: { program: 'pnpm', args: ['run', 'check:web-styles'] },
              output: 'web-styles: ok (0 violations)',
            }),
            {
              tool: 'edit_file',
              path: 'apps/web/src/styles/theme.css',
              status: 'superseded',
              summary: '已按插话取消（无需新增主题令牌）',
              startedAt: ago(29),
            },
          ],
          process: [
            {
              kind: 'thinking',
              id: 'think-long-1',
              text: '先梳理 ProcessRail、TurnDeliverables 和样式门禁边界，避免引入冗余令牌。',
              durationMs: 1800,
            },
            { kind: 'note', id: 'note-long-1', text: '检索现有过程组件与状态投影入口' },
            { kind: 'tool', stepIndex: 0 },
            { kind: 'tool', stepIndex: 1 },
            { kind: 'note', id: 'note-long-2', text: '建立双态叙事投影模型' },
            { kind: 'tool', stepIndex: 2 },
            { kind: 'note', id: 'note-long-3', text: '重构 ProcessRail 为双态视图' },
            { kind: 'tool', stepIndex: 3 },
            { kind: 'note', id: 'note-long-4', text: '首次运行单元测试暴露回执状态契约差异' },
            { kind: 'tool', stepIndex: 4 },
            { kind: 'note', id: 'note-long-5', text: '修正交付凭据合并逻辑并重跑验证' },
            { kind: 'tool', stepIndex: 5 },
            { kind: 'tool', stepIndex: 6 },
            {
              kind: 'steer',
              id: 'steer-long-1',
              text: '不要改动 theme.css 主题令牌，直接复用现有语义色并跑样式门禁。',
              createdAt: ago(29),
              delivery: 'approval_override',
            },
            { kind: 'note', id: 'note-long-6', text: '执行样式与令牌门禁检查' },
            { kind: 'tool', stepIndex: 7 },
            { kind: 'tool', stepIndex: 8 },
          ],
        },
        currentRun: run('demo-run-long-1', 'demo-conv-long-narrative', 'completed', 35, 28, {
          thinkingLevel: 'medium',
          executionMode: 'auto_edit',
        }),
        sequence: 10,
      },
    ),
    qa(
      cRunningCmd,
      '把 HTTP 重试退避策略收口到 retryPolicy、补齐边界单测，并跑完后端全量测试验证。',
      '',
      5,
      0.5,
      {
        assistantExtra: {
          status: 'streaming',
          thinking:
            '先定位现有重试逻辑和取消信号传递路径，确认哪些状态码应跳过自动重试。\n\n把硬编码退避收口到 retryPolicy 并对 409 冲突跳过自动重试；补齐边界单测并同步生成校验器后，运行后端全量测试验证。',
          toolSteps: [
            doneStep('search_text', '3 处匹配', 5, 28, {
              path: 'apps/server/src/http',
              input: { query: 'retryPolicy' },
            }),
            doneStep('read_file', '68 行', 5, 36, {
              path: 'apps/server/src/http/retry.ts',
              input: { startLine: 1, lineCount: 68 },
            }),
            doneStep('mcp_tool', '核对 OpenAPI 409 冲突重试约定', 4, 165, {
              mcp: {
                serverId: 'demo-mcp-docs',
                serverName: 'Docs Search (演示)',
                toolName: 'search_docs',
                argsPreview: '{"query":"openapi 409 conflict retryable"}',
                readOnlyHint: true,
              },
              output: '命中 docs/protocol.md：409 冲突属于状态前置条件失败，前后端均不自动重试。',
            }),
            doneStep('list_files', '4 项', 4, 16, {
              path: 'apps/server/test/http',
            }),
            doneStep('read_file', '92 行', 4, 29, {
              path: 'apps/server/test/http/chat.test.mjs',
              input: { startLine: 1, lineCount: 92 },
            }),
            doneStep('edit_file', '收口退避策略并跳过 409 自动重试', 3, 118, {
              path: 'apps/server/src/http/retry.ts',
              appliedDiff: [
                '--- apps/server/src/http/retry.ts',
                '+++ apps/server/src/http/retry.ts',
                '@@ -12,6 +12,10 @@',
                ' export function shouldRetryStatus(status: number): boolean {',
                '-  return status >= 500 || status === 408 || status === 429',
                '+  if (status === 409) return false',
                '+  return status >= 500 || status === 408 || status === 429',
                ' }',
              ].join('\n'),
            }),
            doneStep('create_file', '新增退避策略边界单测', 2, 92, {
              path: 'apps/server/test/http/retry.test.mjs',
              appliedDiff: [
                '--- /dev/null',
                '+++ apps/server/test/http/retry.test.mjs',
                '@@ -0,0 +1,6 @@',
                '+import test from "node:test"',
                '+import assert from "node:assert/strict"',
                '+test("retry policy skips 409 conflicts and bounds backoff", () => {',
                '+  assert.equal(shouldRetryStatus(409), false)',
                '+  assert.equal(shouldRetryStatus(503), true)',
                '+})',
              ].join('\n'),
            }),
            doneStep('run_command', '命令已退出 (0)', 1, 1240, {
              path: '.',
              command: { program: 'pnpm', args: ['run', 'generate'], via: 'node_shim' },
              output:
                'Generated server API -> apps/server/src/contracts/generated\nGenerated HTTP client -> apps/web/src/api/generated',
            }),
            {
              tool: 'run_command',
              path: '.',
              status: 'applying',
              startedAt: new Date(Date.now() - 8_000).toISOString(),
              command: { program: 'pnpm', args: ['run', 'test:server'], via: 'node_shim' },
              output: [
                '$ pnpm run test:server',
                'RUN  @ashore/server test suite (concurrency=4)',
                '✔ Agent cancellation interrupts pending tool steps (196ms)',
                '✔ retry policy skips 409 conflicts and bounds backoff (24ms)',
                '✔ RunExecutor concurrent pending approvals (542ms)',
              ].join('\n'),
            },
          ],
          process: [
            {
              kind: 'thinking',
              id: 'think-run-cmd-1',
              text: '先定位现有重试逻辑和取消信号传递路径，确认哪些状态码应跳过自动重试。',
              durationMs: 620,
            },
            { kind: 'note', id: 'note-run-cmd-1', text: '定位现有重试策略与取消信号链路' },
            { kind: 'tool', stepIndex: 0 },
            { kind: 'tool', stepIndex: 1 },
            {
              kind: 'steer',
              id: 'steer-run-cmd-1',
              text: '409 冲突和用户主动取消都别自动重试，顺便用 MCP 核对下协议里的错误码约定。',
              createdAt: ago(4),
              delivery: 'immediate',
            },
            {
              kind: 'thinking',
              id: 'think-run-cmd-2',
              text: '先通过文档检索 MCP 确认 409 冲突约定，再把硬编码退避收口到 retryPolicy、补齐边界单测并运行后端全量测试验证。',
              durationMs: 840,
            },
            { kind: 'note', id: 'note-run-cmd-2', text: '统一退避策略、补齐单测并运行后端验证' },
            { kind: 'tool', stepIndex: 2 },
            { kind: 'tool', stepIndex: 3 },
            { kind: 'tool', stepIndex: 4 },
            { kind: 'tool', stepIndex: 5 },
            { kind: 'tool', stepIndex: 6 },
            { kind: 'tool', stepIndex: 7 },
            { kind: 'tool', stepIndex: 8 },
          ],
        },
        currentRun: run(DEMO_RUNNING_CMD_RUN_ID, cRunningCmd.id, 'running', 5, 0.5, {
          thinkingLevel: 'medium',
          executionMode: 'auto_edit',
          mcpServerIds: ['demo-mcp-docs'],
        }),
        sequence: 12,
      },
    ),
    qa(cRunningTool, '为全局状态流补上指数退避与重连快照去重逻辑，避免高频空转重连。', '', 8, 1, {
      assistantExtra: {
        status: 'streaming',
        ...withSteps(
          [
            doneStep('read_file', '读取现有 SSE 客户端封装', 7, 75, {
              path: 'packages/agent-runtime/src/stream-backoff.ts',
              input: { startLine: 1, lineCount: 80 },
            }),
            {
              tool: 'edit_file',
              path: 'packages/agent-runtime/src/stream-backoff.ts',
              status: 'running',
              summary: '正在更新退避计时器与重连状态机',
              startedAt: ago(1),
            },
          ],
          {
            thinking: [
              'think-running-tool-1',
              '需要区分主动中止、非重试 4xx 与瞬时网络抖动，确保重连期间不丢未读事件。',
              680,
            ],
          },
        ),
      },
      currentRun: run(DEMO_RUNNING_RUN_ID, cRunningTool.id, 'running', 8, 1, {
        thinkingLevel: 'medium',
        executionMode: 'auto_edit',
      }),
      sequence: 5,
    }),
    qa(
      cRunningChat,
      '把本次侧栏状态优化整理成一页简洁的更新说明，重点突出零跳变与多会话监控。',
      '正在整理本次更新亮点：\n\n1. **极简右置状态槽**：所有会话保持等高单行与 `0px` 左缩进，状态仅以 4 类形状区分的微符号出现在右侧；\n2. **多会话后台实时感知**：新增轻量全局状态流，切换会话后后台生成、待审批与新完成状态持续可见……',
      6,
      2,
      {
        assistantExtra: { status: 'streaming' },
        currentRun: run(DEMO_RUNNING_CHAT_RUN_ID, cRunningChat.id, 'running', 6, 2, {
          thinkingLevel: 'low',
        }),
        sequence: 4,
      },
    ),
    qa(
      cUnreadDone,
      '核对侧栏 4 态图标的 WCAG 1.4.1 形状区分、键盘焦点与屏幕阅读器播报方案。',
      '已完成无障碍走查，四类核心状态均满足非纯色区分与低打扰约定：\n\n- **等待审批**：带柔和光环的琥珀色呼吸圆点，行标题提亮至 `foreground`；\n- **运行中**：270° 缺口旋转弧线，在 `prefers-reduced-motion: reduce` 下静止展示清晰轮廓；\n- **执行失败**：静态圆圈叹号，与待审批轮廓清晰区分，点击查看后清除；\n- **后台新完成**：无环静态绿点，冷启动不对历史会话产生假未读，打开即消。',
      18,
      3,
      {
        currentRun: run(DEMO_UNREAD_DONE_RUN_ID, cUnreadDone.id, 'completed', 18, 3, {
          thinkingLevel: 'medium',
        }),
        sequence: 4,
      },
    ),
    qa(
      cUnreadFailed,
      '执行一次全量回归构建并输出失败原因摘要。',
      '回归命令在样式门禁阶段中断，详见下方失败步骤与错误提示；点击本会话后侧栏的失败提示会自动清除。',
      24,
      5,
      {
        assistantExtra: {
          status: 'interrupted',
          finishReason: 'failed',
          ...withSteps([
            {
              tool: 'run_command',
              path: '.',
              status: 'failed',
              summary: '退出码 1（演示后台失败态）',
              startedAt: ago(6),
              durationMs: 2140,
              command: { program: 'pnpm', args: ['run', 'check'] },
              output:
                'ERROR @ashore/web#check:styles: demo failure sample (for sidebar failed state preview)',
            },
          ]),
        },
        currentRun: run(DEMO_UNREAD_FAILED_RUN_ID, cUnreadFailed.id, 'failed', 24, 5, {
          error: '后台回归任务执行失败，请检查命令输出。',
          errorCode: 'tool_execution_failed',
        }),
        sequence: 4,
      },
    ),
    qa(
      cRuntimeIdle,
      '回顾一下并发工具调用期间的 watchdog 暂停与取消收口规则。',
      '并发工具调用按 `callId` 分别计时：只要存在运行中步骤或待审批项，`idleWatchdog` 保持暂停；取消任务时立即中断全部在途步骤并刷盘收口。',
      1580,
      1500,
      {
        currentRun: run('demo-run-runtime-idle', cRuntimeIdle.id, 'completed', 1580, 1500),
      },
    ),
    pendingApproval(
      conv(DEMO_APPROVAL_CONVERSATION_ID, '待审批：文件修改 Diff 预览', 40, 30, {
        project: readOnlyAshore,
      }),
      '在开发传输拦截器里补上可中断的人工延迟，写入前让我审批。',
      DEMO_APPROVAL_RUN_ID,
      30,
      [
        doneStep('read_file', '读取拦截入口', 32, 85, {
          path: 'apps/web/src/features/dev/transport.ts',
          input: { startLine: 1, lineCount: 40 },
        }),
        {
          tool: 'edit_file',
          path: 'apps/web/src/features/dev/transport.ts',
          status: 'waiting_approval',
          summary: '等待审批：加入可中断延迟',
          startedAt: ago(30),
          approval: { id: DEMO_APPROVAL_ID, diff: DEMO_DIFFS.approval },
        },
      ],
      ['think-app-1', '延迟等待需监听 AbortSignal，避免切换会话或取消请求时悬空。', 540],
      { noteAfter: [0, 'note-app-1', '已生成补丁预览，请在下方审批条或审阅台中决定。'] },
    ),
    pendingApproval(
      conv(DEMO_CMD_APPROVAL_CONVERSATION_ID, '待审批：本机命令执行预览', 45, 35, {
        project: readOnlyAshore,
      }),
      '运行 Git 信息插件的单测，启动命令前先让我确认参数。',
      DEMO_CMD_APPROVAL_RUN_ID,
      35,
      [
        {
          tool: 'run_command',
          path: '.',
          status: 'waiting_approval',
          summary: '等待审批：运行 node.exe --test',
          startedAt: ago(35),
          approval: {
            id: DEMO_CMD_APPROVAL_ID,
            program: 'node.exe',
            args: ['--test', 'scripts/dev/test/git-info.test.mjs'],
            via: 'node_shim',
          },
        },
      ],
      ['think-cmd-1', '该操作会拉起本机测试命令，按安全边界需先展示可执行程序与完整参数。', 310],
    ),
    pendingApproval(
      conv(DEMO_MCP_APPROVAL_CONVERSATION_ID, '待审批：MCP 工具调用预览', 50, 40, {
        project: readOnlyAshore,
        mcpServerIds: ['demo-mcp-local'],
      }),
      '调用本地 MCP 工具检查生产产物是否残留开发态代码，发起前先确认参数。',
      DEMO_MCP_APPROVAL_RUN_ID,
      40,
      [
        {
          tool: 'mcp_tool',
          status: 'waiting_approval',
          summary: '等待审批：调用 inspect_bundle',
          startedAt: ago(40),
          mcp: mcpApprovalMeta,
          approval: { id: DEMO_MCP_APPROVAL_ID, mcp: mcpApprovalMeta },
        },
      ],
      [
        'think-mcp-1',
        '该 MCP 服务器审批策略为每次确认，需先展示目标服务名、工具名与截断参数预览。',
        280,
      ],
      { mcpServerIds: ['demo-mcp-local'] },
    ),
    qa(cBroken, '帮我检查上次构建失败的日志摘要。', '', 52, 50, {
      assistantExtra: { status: 'interrupted', finishReason: 'failed' },
      currentRun: run('demo-run-recovery-1', cBroken.id, 'failed', 52, 50, {
        target: DEMO_BROKEN_SEL,
        error: '模型连接授权已失效（401），未能完成本轮生成。',
        errorCode: 'auth_required',
      }),
      sequence: 3,
      model: brokenModel,
    }),
    qa(
      cInterrupted,
      '演示服务中断时的琥珀色恢复横幅、结果待核对命令与 Mermaid 语法错误局部降级卡片。',
      DEMO_TEXTS.interruptedMermaid,
      62,
      60,
      {
        assistantExtra: {
          status: 'interrupted',
          finishReason: 'interrupted',
          ...withSteps([
            {
              tool: 'run_command',
              path: '.',
              status: 'interrupted',
              summary: '结果待核对：服务中断时命令仍在运行',
              startedAt: ago(61),
              command: {
                program: 'node.exe',
                args: ['scripts/checks/web-styles.mjs'],
                via: 'exe',
              },
            },
          ]),
        },
        currentRun: run('demo-run-interrupted-1', cInterrupted.id, 'interrupted', 62, 60),
        sequence: 3,
      },
    ),
    qa(
      conv(
        'demo-conv-stress',
        '超长无空格压测_apps/web/src/features/chat/ConversationHeaderOverflowCheck.tsx',
        1600,
        1520,
        { project: longProject },
      ),
      '验证超长无空格串 `super_long_unbroken_identifier_without_any_whitespace_for_horizontal_overflow_check_20261212` 零溢出。',
      '开启「布局边界透视」并缩窄窗口至 `< 780px`，检查分支名折叠、标题省略截断且相邻按钮位置稳定。',
      1525,
      1520,
    ),
    qa(
      cCancelled,
      '逐步分析桌面端协议代理与 CSP 的完整交互链路。',
      '桌面端通过 `app://desktop` 自定义协议拦截渲染端发往 `/api/` 的请求，并在主进程注入一次性 Bearer 令牌后转发至本地后端；由于在生成中途被用户主动停止，本段内容在此处截断……',
      1625,
      1620,
      {
        assistantExtra: { status: 'interrupted', finishReason: 'cancelled' },
        currentRun: run('demo-run-cancelled-1', cCancelled.id, 'cancelled', 1625, 1620),
      },
    ),
  ]

  return baseDataset({
    projects: [structuredClone(DEMO_ASHORE_PROJECT), runtimeProject, longProject],
    conversations: entries.map(([, item]) => item.conversation),
    snapshots: new Map(entries),
  })
}

function buildUnconfigured(): DemoDataset {
  return baseDataset({
    meta: {
      apiVersion: 1,
      engine: 'pi',
      selection: null,
      target: null,
      model: { provider: 'unconfigured', id: 'unconfigured' },
      configured: false,
      reason: 'model_not_configured',
      capabilities: {
        tools: true,
        editFiles: true,
        runCommands: true,
        mcp: true,
        mcpStdio: true,
        acp: true,
      },
    },
    providers: { defaultSelection: null, instances: [], chatgpt: { enabled: true } },
    providerModels: new Map(),
    mcpServers: { enabled: true, stdioEnabled: true, servers: [] },
    acpAgents: { enabled: true, profiles: [] },
  })
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function generateBatchConversations(
  projects: readonly Project[],
  model: ModelStatus,
  count = 30,
  batchIndex = 1,
  seed = 20261212,
): { conversations: Conversation[]; snapshots: Array<[string, ConversationSnapshot]> } {
  const rand = mulberry32(seed + batchIndex * 97)
  const conversations: Conversation[] = []
  const snapshots: Array<[string, ConversationSnapshot]> = []

  for (let i = 0; i < count; i += 1) {
    const verb = BATCH_VERBS[Math.floor(rand() * BATCH_VERBS.length)]!
    const topic =
      BATCH_TOPICS[(i + Math.floor(rand() * BATCH_TOPICS.length)) % BATCH_TOPICS.length]!
    const ageMin =
      BATCH_AGE_BUCKETS_MIN[i % BATCH_AGE_BUCKETS_MIN.length]! + Math.floor(rand() * 120)
    const project = projects.length > 0 && rand() < 0.6 ? projects[i % projects.length] : undefined
    const id = `demo-batch-${batchIndex}-${String(i + 1).padStart(2, '0')}`
    const item = conv(
      id,
      `${verb}${topic} #${batchIndex}-${String(i + 1).padStart(2, '0')}`,
      ageMin + 12,
      ageMin,
      project ? { project } : {},
    )
    conversations.push(item)
    snapshots.push(
      qa(
        item,
        `请帮我${verb}「${topic}」相关的实现细节与边界风险。`,
        `第 ${i + 1} 条确定性生成的演示历史会话（种子 \`${seed}\`），用于压测侧栏多日分组、滚动与 \`Ctrl+K\` 搜索。`,
        ageMin + 5,
        ageMin,
        { model: structuredClone(model) },
      ),
    )
  }

  return { conversations, snapshots }
}

export function createDemoDataset(scenario: DemoScenarioId): DemoDataset {
  if (scenario === 'empty') return baseDataset()
  if (scenario === 'unconfigured') return buildUnconfigured()
  return buildWorkbench()
}
