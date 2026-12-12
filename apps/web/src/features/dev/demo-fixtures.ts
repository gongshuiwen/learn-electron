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

export const DEMO_APPROVAL_CONVERSATION_ID = 'demo-conv-approval'
export const DEMO_APPROVAL_RUN_ID = 'demo-run-approval'
export const DEMO_APPROVAL_ID = '11111111-2222-4333-8444-555555555555'

const SEL: ModelRef = { instanceId: 'demo-anthropic', modelId: 'claude-sonnet-4' }
const THINK = ['off', 'low', 'medium', 'high'] as const
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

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

const WORKBENCH_DIFF = `--- a/apps/web/src/main.tsx
+++ b/apps/web/src/main.tsx
@@ -24,3 +24,7 @@
-createRoot(container).render(<App />)
+if (import.meta.env.DEV && import.meta.env.MODE !== 'test') {
+  void import('@/features/dev').then(({ DevHost }) => mountDev(DevHost))
+} else {
+  mountProductionApp()
+}`

const APPROVAL_DIFF = `--- a/apps/web/src/features/dev/transport.ts
+++ b/apps/web/src/features/dev/transport.ts
@@ -18,3 +18,4 @@
   const apiPath = extractApiPath(input)
   if (!apiPath) return passthrough(input, init)
+  if (state.latencyMs > 0) await waitWithAbort(state.latencyMs, init?.signal)
   return demoEnabled ? getDemoRouter().handle(apiPath, init) : passthrough(input, init)`

function msg(
  id: string,
  role: Message['role'],
  content: string,
  minutesAgo: number,
  extra: Partial<Message> = {},
): Message {
  return { id, role, content, createdAt: ago(minutesAgo), status: 'complete', ...extra }
}

function conv(
  id: string,
  title: string,
  cAgo: number,
  uAgo: number,
  extra: Partial<Conversation> = {},
): Conversation {
  return {
    id,
    title,
    createdAt: ago(cAgo),
    updatedAt: ago(uAgo),
    pinned: false,
    selection: SEL,
    binding: SEL,
    ...extra,
  }
}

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

function snap(
  conversation: Conversation,
  messages: Message[],
  run: Run | null = null,
  sequence = messages.length,
  model: ModelStatus = structuredClone(MODEL_OK),
): [string, ConversationSnapshot] {
  return [conversation.id, { conversation, messages, run, sequence, model }]
}

function buildWorkbench(): DemoDataset {
  const longWs = 'super-long-unspaced-monorepo-workspace-name-for-ellipsis-check'
  const cMain = conv('demo-conv-workbench', '接入仅开发模式顶栏徽标与演示数据热切换', 45, 4, {
    pinned: true,
    agent: {
      projectId: ASHORE_PROJECT.id,
      workspaceName: ASHORE_PROJECT.workspaceName,
      executionMode: 'auto_edit',
    },
    mcpServerIds: ['demo-mcp-docs'],
  })
  const cStress = conv(
    'demo-conv-stress',
    '超长无空格标识符压测_apps/web/src/features/chat/components/ConversationHeaderOverflowRegressionCheck.tsx',
    180,
    90,
    { agent: { projectId: 'demo-proj-long', workspaceName: longWs, executionMode: 'read_only' } },
  )
  const cGeneral = conv('demo-conv-general', 'OKLab 主题色对比度与防跳变规范备忘', 1600, 1520)

  const replyMd = [
    '已完成开发调试工具接入，点击右上角 **随行审阅台** 可检视完整 Diff。',
    '',
    '> [!TIP]',
    '> 当前为内存隔离演示数据，不写入本地 `app.sqlite` 与模型凭据。',
    '',
    '| 维度 | 位置 | 生产影响 |',
    '| --- | --- | --- |',
    '| 分支读取 | `scripts/dev/git-info.ts` | 零残留 |',
    '| 演示拦截 | `apps/web/src/features/dev/transport.ts` | Tree-shaking 剔除 |',
    '',
    '```ts',
    'if (import.meta.env.DEV && import.meta.env.MODE !== "test") {',
    '  void import("@/features/dev").then(({ DevHost }) => mountDev(DevHost))',
    '}',
    '```',
  ].join('\n')

  return baseDataset({
    projects: [
      structuredClone(ASHORE_PROJECT),
      {
        id: 'demo-proj-runtime',
        name: 'Runtime SDK',
        workspaceName: 'agent-runtime',
        shortName: 'RT',
        color: 'ochre',
        executionMode: 'read_only',
      },
      {
        id: 'demo-proj-long',
        name: longWs,
        workspaceName: longWs,
        color: 'plum',
        executionMode: 'read_only',
      },
    ],
    conversations: [cMain, cStress, cGeneral],
    snapshots: new Map([
      snap(
        cMain,
        [
          msg(
            'demo-msg-wb-u1',
            'user',
            '把开发模式的分支徽标和演示数据热切换接入顶栏，确保生产构建完全剔除。',
            6,
          ),
          msg('demo-msg-wb-a1', 'assistant', replyMd, 5, {
            thinking: '核对 main.tsx 与 AppTopBar.tsx 挂载层级，保持业务模块零依赖。',
            toolSteps: [
              {
                tool: 'read_file',
                path: 'apps/web/src/app/shell/AppTopBar.tsx',
                input: { startLine: 1, lineCount: 115 },
                status: 'completed',
                summary: '核对三轨顶栏',
                startedAt: ago(6),
                durationMs: 120,
              },
              {
                tool: 'edit_file',
                path: 'apps/web/src/main.tsx',
                status: 'completed',
                summary: '接入 DEV 入口',
                startedAt: ago(5),
                durationMs: 210,
                appliedDiff: WORKBENCH_DIFF,
              },
            ],
            process: [
              {
                kind: 'thinking',
                id: 'think-wb-1',
                text: '核对 main.tsx 与 AppTopBar.tsx 挂载层级，保持业务模块零依赖。',
                durationMs: 420,
              },
              { kind: 'tool', stepIndex: 0 },
              { kind: 'note', id: 'note-wb-1', text: '三轨布局已确认，下面接入入口层开发宿主。' },
              { kind: 'tool', stepIndex: 1 },
            ],
          }),
        ],
        {
          id: 'demo-run-workbench-1',
          conversationId: cMain.id,
          status: 'completed',
          createdAt: ago(6),
          updatedAt: ago(4),
          target: SEL,
          thinkingLevel: 'medium',
          executionMode: 'auto_edit',
          mcpServerIds: ['demo-mcp-docs'],
        },
        8,
      ),
      snap(cStress, [
        msg(
          'demo-msg-st-u1',
          'user',
          '验证超长无空格串 `super_long_unbroken_identifier_without_any_whitespace_for_horizontal_overflow_check_20261212` 零溢出。',
          95,
        ),
        msg(
          'demo-msg-st-a1',
          'assistant',
          '开启浮层「布局边界透视」并缩窄窗口至 `< 780px`，检查分支名折叠且按钮位置不动。',
          90,
        ),
      ]),
      snap(cGeneral, [
        msg('demo-msg-gen-u1', 'user', '如何在开发态快速检查浅/深色与增强对比度？', 1525),
        msg(
          'demo-msg-gen-a1',
          'assistant',
          '按 `Ctrl+Shift+D`（macOS 为 `⇧⌘D`）展开调试浮层一键切换，无需进出设置弹窗。',
          1520,
        ),
      ]),
    ]),
  })
}

function buildApproval(): DemoDataset {
  const proj: Project = { ...structuredClone(ASHORE_PROJECT), executionMode: 'read_only' }
  const c = conv(DEMO_APPROVAL_CONVERSATION_ID, '等待审批：更新开发传输层延迟控制', 10, 1, {
    pinned: true,
    agent: { projectId: proj.id, workspaceName: proj.workspaceName, executionMode: 'read_only' },
  })
  return baseDataset({
    projects: [proj],
    conversations: [c],
    snapshots: new Map([
      snap(
        c,
        [
          msg(
            'demo-msg-app-u1',
            'user',
            '在开发传输拦截器里补上可中断的人工延迟，写入前让我审批。',
            2,
          ),
          msg('demo-msg-app-a1', 'assistant', '', 1, {
            status: 'streaming',
            thinking: '延迟等待需监听 AbortSignal，避免切换会话或取消请求时悬空。',
            toolSteps: [
              {
                tool: 'read_file',
                path: 'apps/web/src/features/dev/transport.ts',
                input: { startLine: 1, lineCount: 40 },
                status: 'completed',
                summary: '读取拦截入口',
                startedAt: ago(2),
                durationMs: 85,
              },
              {
                tool: 'edit_file',
                path: 'apps/web/src/features/dev/transport.ts',
                status: 'waiting_approval',
                summary: '等待审批：加入可中断延迟',
                startedAt: ago(1),
                approval: { id: DEMO_APPROVAL_ID, diff: APPROVAL_DIFF },
              },
            ],
            process: [
              {
                kind: 'thinking',
                id: 'think-app-1',
                text: '延迟等待需监听 AbortSignal，避免切换会话或取消请求时悬空。',
                durationMs: 540,
              },
              { kind: 'tool', stepIndex: 0 },
              {
                kind: 'note',
                id: 'note-app-1',
                text: '已生成补丁预览，请在审批停靠条或随行审阅台中决定。',
              },
              { kind: 'tool', stepIndex: 1 },
            ],
          }),
        ],
        {
          id: DEMO_APPROVAL_RUN_ID,
          conversationId: c.id,
          status: 'running',
          createdAt: ago(2),
          updatedAt: ago(1),
          target: SEL,
          thinkingLevel: 'medium',
          executionMode: 'read_only',
        },
        4,
      ),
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
  const c = conv('demo-conv-recovery', '异常恢复引导：模型凭据失效示例', 20, 3)
  const dataset = baseDataset({
    meta: {
      apiVersion: 1,
      engine: 'pi',
      ...broken,
      capabilities: { tools: false, mcp: true, mcpStdio: false },
    },
    conversations: [c],
    snapshots: new Map([
      snap(
        c,
        [
          msg('demo-msg-rec-u1', 'user', '帮我检查上次构建失败的日志摘要。', 4),
          msg('demo-msg-rec-a1', 'assistant', '', 3, {
            status: 'interrupted',
            finishReason: 'failed',
          }),
        ],
        {
          id: 'demo-run-recovery-1',
          conversationId: c.id,
          status: 'failed',
          createdAt: ago(4),
          updatedAt: ago(3),
          error: '模型连接授权已失效（401），未能完成本轮生成。',
          errorCode: 'model_not_configured',
          target: SEL,
        },
        3,
        broken,
      ),
    ]),
  })
  const first = dataset.providers.instances[0]
  if (first?.kind === 'endpoint') {
    dataset.providers.instances = [
      { ...first, name: 'Demo Gateway (需修复)', hasCredential: false },
    ]
  }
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

export function createDemoDataset(scenario: DemoScenarioId): DemoDataset {
  if (scenario === 'approval') return buildApproval()
  if (scenario === 'recovery') return buildRecovery()
  if (scenario === 'empty') return baseDataset()
  return buildWorkbench()
}
