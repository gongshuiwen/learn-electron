import type {
  Conversation,
  ConversationSnapshot,
  McpServersState,
  Message,
  ModelAdapters,
  ModelDefinition,
  ModelRef,
  ModelStatus,
  Project,
  ProvidersState,
  Run,
  ServiceMeta,
} from '@/api'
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
}

type ToolStep = NonNullable<Message['toolSteps']>[number]
type ProcessItem = NonNullable<Message['process']>[number]

export const DEMO_APPROVAL_CONVERSATION_ID = 'demo-conv-approval'
export const DEMO_APPROVAL_RUN_ID = 'demo-run-approval'
export const DEMO_APPROVAL_ID = '11111111-2222-4333-8444-555555555555'
export const DEMO_CMD_APPROVAL_CONVERSATION_ID = 'demo-conv-approval-cmd'
export const DEMO_CMD_APPROVAL_RUN_ID = 'demo-run-approval-cmd'
export const DEMO_CMD_APPROVAL_ID = '22222222-3333-4444-8555-666666666666'

const SEL: ModelRef = { instanceId: 'demo-anthropic', modelId: 'claude-sonnet-4' }
const THINK = ['off', 'low', 'medium', 'high'] as const
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const ADAPTERS: ModelAdapters = [
  { id: 'anthropic-messages', name: 'Anthropic Messages', authentication: ['api-key'] },
  { id: 'openai-responses', name: 'OpenAI Responses', authentication: ['api-key', 'none'] },
  { id: 'openai-chat', name: 'OpenAI Chat Completions', authentication: ['api-key', 'none'] },
  { id: 'google-generative', name: 'Google Generative AI', authentication: ['api-key'] },
]

const ENDPOINT_MODELS: ModelDefinition[] = [
  {
    id: 'claude-sonnet-4',
    name: 'Claude Sonnet 4 (演示)',
    supportsImages: true,
    thinkingLevels: [...THINK],
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
  },
  {
    id: 'claude-opus-4',
    name: 'Claude Opus 4 (演示)',
    supportsImages: true,
    thinkingLevels: ['off', 'medium', 'high', 'max'],
    contextWindow: 200_000,
    maxOutputTokens: 32_768,
  },
]

const CHATGPT_MODELS: ModelDefinition[] = [
  {
    id: 'gpt-5.3-codex',
    name: 'GPT-5.3 Codex (演示)',
    supportsImages: true,
    thinkingLevels: ['low', 'medium', 'high'],
    contextWindow: 256_000,
    maxOutputTokens: 32_768,
  },
]

const MODEL_OK: ModelStatus = {
  selection: SEL,
  target: SEL,
  model: { provider: 'demo', id: 'claude-sonnet-4' },
  configured: true,
  supportsImages: true,
  thinkingLevels: [...THINK],
}

const PROVIDERS: ProvidersState = {
  defaultSelection: SEL,
  instances: [
    {
      id: 'demo-anthropic',
      kind: 'endpoint',
      revision: 1,
      vendor: 'anthropic',
      name: 'Demo Gateway',
      protocol: 'anthropic-messages',
      baseUrl: 'https://demo.ashore.local/v1',
      authentication: 'api-key',
      compatibility: {},
      models: ENDPOINT_MODELS,
      hasCredential: true,
      hasHeaders: false,
    },
    {
      id: 'demo-chatgpt',
      kind: 'chatgpt',
      vendor: 'openai',
      name: 'Demo ChatGPT Plus',
      status: 'connected',
      planUsage: true,
    },
  ],
  chatgpt: { enabled: true },
}

const MCP_STATE: McpServersState = {
  enabled: true,
  stdioEnabled: true,
  servers: [
    {
      id: 'demo-mcp-docs',
      revision: 1,
      name: 'Docs Search (演示)',
      enabled: true,
      transport: {
        type: 'http',
        url: 'https://demo.ashore.local/mcp/docs',
        hasHeaders: false,
        headerNames: [],
      },
      timeoutSeconds: 30,
      approvalPolicy: 'read_only_auto',
      disabledTools: [],
      status: 'connected',
      tools: [{ name: 'search_docs', title: '检索文档', annotations: { readOnlyHint: true } }],
    },
    {
      id: 'demo-mcp-local',
      revision: 1,
      name: 'Workspace Tools (演示)',
      enabled: true,
      transport: {
        type: 'stdio',
        command: 'node',
        args: ['scripts/demo-mcp.mjs'],
        hasEnv: false,
        envKeys: [],
      },
      timeoutSeconds: 60,
      approvalPolicy: 'always',
      disabledTools: [],
      status: 'idle',
      tools: [
        { name: 'inspect_bundle', title: '检查产物体积', annotations: { readOnlyHint: true } },
      ],
    },
  ],
}

const ASHORE_PROJECT: Project = {
  id: 'demo-proj-ashore',
  name: 'Ashore',
  workspaceName: 'learn-electron',
  shortName: 'AS',
  color: 'pine',
  executionMode: 'auto_edit',
  mcpServerIds: ['demo-mcp-docs'],
}

const CREATE_DIFF = `--- /dev/null
+++ b/apps/web/src/features/dev/dev-tools.css
@@ -0,0 +1,6 @@
+@layer components {
+  [data-dev-xray='true'] [data-slot='app-topbar'] {
+    outline: 1.5px dashed var(--info);
+    outline-offset: -2px;
+  }
+}`

const EDIT_DIFF = `--- a/apps/web/src/main.tsx
+++ b/apps/web/src/main.tsx
@@ -24,3 +24,7 @@
-createRoot(container).render(<App />)
+if (import.meta.env.DEV && import.meta.env.MODE !== 'test') {
+  void import('@/features/dev').then(({ DevHost }) => mountDev(DevHost))
+} else {
+  mountProductionApp()
+}`

const DELETE_DIFF = `--- a/apps/web/src/features/dev/legacy-banner.ts
+++ /dev/null
@@ -1,3 +0,0 @@
-// Replaced by topbar DEV/DEMO badge
-export const LEGACY_DEV_BANNER = true`

const APPROVAL_DIFF = `--- a/apps/web/src/features/dev/transport.ts
+++ b/apps/web/src/features/dev/transport.ts
@@ -18,3 +18,4 @@
   const apiPath = extractApiPath(input)
   if (!apiPath) return passthrough(input, init)
+  if (state.latencyMs > 0) await waitWithAbort(state.latencyMs, init?.signal)
   return demoEnabled ? getDemoRouter().handle(apiPath, init) : passthrough(input, init)`

const RICH_MARKDOWN_REPLY = `集中检视公式、流程图、宽表格、任务列表与四类 Callout 的深浅色排版表现：

### 1. KaTeX 数学公式
OKLab 亮度插值满足 $L(t) = (1 - t) L_0 + t L_1$，WCAG 2.1 对比度定义为：

$$
CR = \\frac{L_{\\text{lighter}} + 0.05}{L_{\\text{darker}} + 0.05} \\ge 4.5
$$

### 2. Mermaid 流程图

\`\`\`mermaid
flowchart LR
  Vite["Vite Dev Plugin"] --> DevHost["DevHost (DEV only)"]
  DevHost --> Fetch["window.fetch 拦截"]
  Fetch --> Demo["DemoRouter (内存)"]
  Fetch --> Real["真实后端 :4318"]
\`\`\`

### 3. 宽表格横向滚动与全屏查看

| 模块 | 职责定位 | 依赖白名单 | 生产包体 | 样式门禁 | 测试层级 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| \`entry\` | 根挂载与 DEV 宿主装配 | \`app / styles / features/dev\` | 静态折叠剔除 | 通过 | \`e2e\` | 生产同步挂载 |
| \`features/dev\` | 顶栏徽标、内存演示与故障注入 | \`components / api / platform / lib\` | 0 字节 | \`@layer\` 隔离 | \`unit + browser\` | 禁被业务反引 |
| \`features/chat\` | 会话流、草稿与 SSE 同步 | \`mcp / models / components / api\` | 正常打包 | 私有类封装 | \`unit + browser + e2e\` | 0 侵入 |

### 4. GFM 任务列表、Callout 与代码块

- [x] 三轨对称顶栏与窄屏自动折叠分支名
- [x] 内存演示数据 100% 隔离真实 SQLite
- [ ] 按需补充更多业务压测语料

> [!NOTE]
> 常规说明横幅（\`info\` 板岩蓝）用于呈现背景上下文。

> [!TIP]
> 效率提示（\`success\` 草木绿）用于给出最佳实践。

> [!WARNING]
> 注意提醒（\`warning\` 琥珀金）用于提示演示模式或权限风险。

> [!CAUTION]
> 高危警告（\`destructive\` 陶土红）用于标识不可逆操作或故障态。

\`\`\`css
@container app-topbar (max-width: 779px) {
  [data-slot='dev-badge-branch'] { display: none; }
}
\`\`\``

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
    selection: SEL,
    binding: SEL,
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
  target: SEL,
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
  return { ...(opts.thinking ? { thinking: opts.thinking[1] } : {}), toolSteps, process }
}

const snap = (
  conversation: Conversation,
  messages: Message[],
  currentRun: Run | null = null,
  sequence = messages.length,
  model: ModelStatus = structuredClone(MODEL_OK),
): [string, ConversationSnapshot] => [
  conversation.id,
  { conversation, messages, run: currentRun, sequence, model },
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

function baseDataset(overrides: Partial<DemoDataset> = {}): DemoDataset {
  return {
    meta: {
      apiVersion: 1,
      engine: 'pi',
      ...structuredClone(MODEL_OK),
      capabilities: { tools: true, editFiles: true, runCommands: true, mcp: true, mcpStdio: true },
    },
    projects: [],
    conversations: [],
    snapshots: new Map(),
    adapters: structuredClone(ADAPTERS),
    providers: structuredClone(PROVIDERS),
    providerModels: new Map([
      ['demo-anthropic', structuredClone(ENDPOINT_MODELS)],
      ['demo-chatgpt', structuredClone(CHATGPT_MODELS)],
    ]),
    mcpServers: structuredClone(MCP_STATE),
    ...overrides,
  }
}

function buildWorkbench(): DemoDataset {
  const longWs = 'super-long-unspaced-monorepo-workspace-name-for-ellipsis-check'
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

  const cAgent = conv('demo-conv-agent', 'Agent 全套工具：增删改 Diff · 命令 · MCP', 60, 4, {
    pinned: true,
    project: ASHORE_PROJECT,
    mcpServerIds: ['demo-mcp-docs'],
  })
  const cRich = conv('demo-conv-rich', '富文本：公式 · Mermaid · 宽表格 · Callout', 50, 12, {
    pinned: true,
  })
  const cAttach = conv('demo-conv-attachments', '附件与多轮对话：文本与图片气泡', 120, 45)
  const cStress = conv(
    'demo-conv-stress',
    '超长无空格压测_apps/web/src/features/chat/ConversationHeaderOverflowCheck.tsx',
    1600,
    1520,
    { project: longProject },
  )
  const cRuntime = conv('demo-conv-runtime', 'Runtime 架构梳理与模块边界讨论', 5200, 4800, {
    project: runtimeProject,
  })

  return baseDataset({
    projects: [structuredClone(ASHORE_PROJECT), runtimeProject, longProject],
    conversations: [cAgent, cRich, cAttach, cStress, cRuntime],
    snapshots: new Map([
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
                  appliedDiff: CREATE_DIFF,
                }),
                doneStep('edit_file', '接入仅开发态生效的 DevHost 入口', 18, 140, {
                  path: 'apps/web/src/main.tsx',
                  appliedDiff: EDIT_DIFF,
                }),
                doneStep('delete_file', '移除废弃的旧版横幅占位', 17, 60, {
                  path: 'apps/web/src/features/dev/legacy-banner.ts',
                  appliedDiff: DELETE_DIFF,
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
          msg('demo-ag-u2', 'user', '跑一下边界门禁测试，确认全部通过。', 8),
          msg(
            'demo-ag-a2',
            'assistant',
            '边界与脚本测试已全部通过（124/124），模块依赖方向、样式令牌预算与生产 Tree-shaking 均符合基线要求。',
            4,
            withSteps([
              doneStep('run_command', '命令已退出 (0)', 6, 1480, {
                path: '.',
                command: {
                  program: 'node.exe',
                  args: ['--test', 'scripts/dev/test/git-info.test.mjs'],
                  via: 'exe',
                },
                output:
                  '✔ readGitInfo reads standard branch and loose commit hash\n✔ readGitInfo resolves linked git worktree pointer file\nℹ tests 5 · pass 5 · fail 0',
              }),
            ]),
          ),
        ],
        run('demo-run-agent-2', cAgent.id, 'completed', 8, 4, {
          thinkingLevel: 'medium',
          executionMode: 'auto_edit',
          mcpServerIds: ['demo-mcp-docs'],
        }),
        10,
      ),
      qa(
        cRich,
        '输出一份包含 KaTeX 公式、Mermaid 图表、宽表格、任务列表与四类 Callout 的 Markdown 综合样例。',
        RICH_MARKDOWN_REPLY,
        14,
        12,
      ),
      snap(cAttach, [
        msg(
          'demo-att-u1',
          'user',
          '附上设计参考与日志片段，帮我核对顶栏徽标在浅/深模式下的对比度。',
          55,
          {
            attachments: [
              { name: 'topbar-mockup-light.png', mimeType: 'image/png', size: 84_210 },
              { name: 'contrast-audit.txt', mimeType: 'text/plain', size: 2_380 },
            ],
          },
        ),
        msg(
          'demo-att-a1',
          'assistant',
          '常态胶囊复用 `bg-accent` + `text-muted-foreground`；演示激活态切至 `bg-warning-soft` + `text-warning-text` 且文字同步切为 `DEMO`，满足 WCAG 2.1 AA 对比度。',
          50,
        ),
        msg('demo-att-u2', 'user', '悬停和展开状态会引起顶栏高度或兄弟按钮微抖吗？', 48),
        msg(
          'demo-att-a2',
          'assistant',
          '不会。徽标锁定 `h-6` 与 `max-w-[176px]`，交互态仅改颜色，不改盒模型尺寸或字重。',
          45,
        ),
      ]),
      qa(
        cStress,
        '验证超长无空格串 `super_long_unbroken_identifier_without_any_whitespace_for_horizontal_overflow_check_20261212` 零溢出。',
        '开启「布局边界透视」并缩窄窗口至 `< 780px`，检查分支名折叠、标题省略截断且相邻按钮位置稳定。',
        1525,
        1520,
      ),
      qa(
        cRuntime,
        '简要梳理 `packages/agent-runtime` 内部的单向分层规则。',
        '`contracts/` 为纯类型叶子层；`protocols/`、`workspace/`、`mcp/` 仅单向依赖契约层；`pi/` 负责统一装配与并发控制。',
        4810,
        4800,
      ),
    ]),
  })
}

function buildApproval(): DemoDataset {
  const proj: Project = { ...structuredClone(ASHORE_PROJECT), executionMode: 'read_only' }
  const cFile = conv(DEMO_APPROVAL_CONVERSATION_ID, '待审批：文件修改 Diff 预览', 10, 1, {
    pinned: true,
    project: proj,
  })
  const cCmd = conv(DEMO_CMD_APPROVAL_CONVERSATION_ID, '待审批：本机命令执行预览', 15, 2, {
    project: proj,
  })
  const runMeta = { thinkingLevel: 'medium' as const, executionMode: 'read_only' as const }

  return baseDataset({
    projects: [proj],
    conversations: [cFile, cCmd],
    snapshots: new Map([
      qa(cFile, '在开发传输拦截器里补上可中断的人工延迟，写入前让我审批。', '', 2, 1, {
        assistantExtra: {
          status: 'streaming',
          ...withSteps(
            [
              doneStep('read_file', '读取拦截入口', 2, 85, {
                path: 'apps/web/src/features/dev/transport.ts',
                input: { startLine: 1, lineCount: 40 },
              }),
              {
                tool: 'edit_file',
                path: 'apps/web/src/features/dev/transport.ts',
                status: 'waiting_approval',
                summary: '等待审批：加入可中断延迟',
                startedAt: ago(1),
                approval: { id: DEMO_APPROVAL_ID, diff: APPROVAL_DIFF },
              },
            ],
            {
              thinking: [
                'think-app-1',
                '延迟等待需监听 AbortSignal，避免切换会话或取消请求时悬空。',
                540,
              ],
              noteAfter: [0, 'note-app-1', '已生成补丁预览，请在下方审批条或审阅台中决定。'],
            },
          ),
        },
        currentRun: run(DEMO_APPROVAL_RUN_ID, cFile.id, 'running', 2, 1, runMeta),
        sequence: 4,
      }),
      qa(cCmd, '运行 Git 信息插件的单测，启动命令前先让我确认参数。', '', 3, 2, {
        assistantExtra: {
          status: 'streaming',
          ...withSteps(
            [
              {
                tool: 'run_command',
                path: '.',
                status: 'waiting_approval',
                summary: '等待审批：运行 node.exe --test',
                startedAt: ago(2),
                approval: {
                  id: DEMO_CMD_APPROVAL_ID,
                  program: 'node.exe',
                  args: ['--test', 'scripts/dev/test/git-info.test.mjs'],
                  via: 'exe',
                },
              },
            ],
            {
              thinking: [
                'think-cmd-1',
                '该操作会拉起本机测试命令，按安全边界需先展示可执行程序与完整参数。',
                310,
              ],
            },
          ),
        },
        currentRun: run(DEMO_CMD_APPROVAL_RUN_ID, cCmd.id, 'running', 3, 2, runMeta),
        sequence: 3,
      }),
    ]),
  })
}

function buildRecovery(): DemoDataset {
  const broken: ModelStatus = {
    selection: SEL,
    target: SEL,
    model: { provider: 'demo', id: 'claude-sonnet-4' },
    configured: false,
    reason: '演示异常：模型连接凭据已过期（401），请前往设置修复连接配置。',
  }
  const cBroken = conv('demo-conv-recovery', '异常：模型凭据失效与修复引导', 20, 3)
  const cCancelled = conv('demo-conv-cancelled', '中断：手动停止后的半截回复', 1500, 1480)
  const dataset = baseDataset({
    meta: {
      apiVersion: 1,
      engine: 'pi',
      ...broken,
      capabilities: { tools: false, mcp: true, mcpStdio: false },
    },
    conversations: [cBroken, cCancelled],
    snapshots: new Map([
      qa(cBroken, '帮我检查上次构建失败的日志摘要。', '', 4, 3, {
        assistantExtra: { status: 'interrupted', finishReason: 'failed' },
        currentRun: run('demo-run-recovery-1', cBroken.id, 'failed', 4, 3, {
          error: '模型连接授权已失效（401），未能完成本轮生成。',
          errorCode: 'model_not_configured',
        }),
        sequence: 3,
        model: broken,
      }),
      qa(
        cCancelled,
        '逐步分析桌面端协议代理与 CSP 的完整交互链路。',
        '桌面端通过 `app://desktop` 自定义协议拦截渲染端发往 `/api/` 的请求，并在主进程注入一次性 Bearer 令牌后转发至本地后端；由于在生成中途被用户主动停止，本段内容在此处截断……',
        1485,
        1480,
        {
          assistantExtra: { status: 'interrupted', finishReason: 'cancelled' },
          currentRun: run('demo-run-cancelled-1', cCancelled.id, 'cancelled', 1485, 1480),
        },
      ),
    ]),
  })
  dataset.providers.instances = dataset.providers.instances.map((item) =>
    item.kind === 'endpoint'
      ? { ...item, name: 'Demo Gateway (需修复)', hasCredential: false }
      : { ...item, name: 'Demo ChatGPT (需重新授权)', status: 'reauth_required' },
  )
  dataset.mcpServers = {
    enabled: true,
    stdioEnabled: false,
    servers: [
      {
        ...dataset.mcpServers.servers[0]!,
        status: 'failed',
        lastError: '演示异常：远端 MCP 服务连接超时',
      },
    ],
  }
  return dataset
}

const BATCH_VERBS = ['排查', '重构', '梳理', '优化', '评审', '对比'] as const
const BATCH_TOPICS = [
  'SSE 断线重连与快照序列号对齐',
  'Windows 分数 DPI 下窗口尺寸恢复',
  'OKLab 增强对比度边框层次微调',
  'MCP Stdio 工具审批策略与超时处理',
  'Base UI Popover 退栈与 Escape 隔离',
  'SQLite 原子写入与目录独占锁边界',
  'Markdown 宽表格横向滚动与全屏弹窗',
  'Vite 开发态虚拟模块热更新机制',
  'TanStack Query 取消在途查询策略',
  '侧栏置顶分组拖拽排序与键盘无障碍',
] as const
const BATCH_AGE_BUCKETS_MIN = [18, 95, 240, 1500, 1720, 4200, 7200, 15_800, 32_000, 68_000] as const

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
  if (scenario === 'approval') return buildApproval()
  if (scenario === 'recovery') return buildRecovery()
  if (scenario === 'empty') return baseDataset()
  return buildWorkbench()
}
