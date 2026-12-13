import type {
  AcpAgentsState,
  McpServersState,
  ModelAdapters,
  ModelDefinition,
  ModelRef,
  ModelStatus,
  Project,
  ProvidersState,
} from '@/api'

export const DEMO_SEL: ModelRef = { instanceId: 'demo-anthropic', modelId: 'claude-sonnet-4' }
export const DEMO_BROKEN_SEL: ModelRef = {
  instanceId: 'demo-broken-gateway',
  modelId: 'claude-sonnet-4',
}
const THINK = ['off', 'low', 'medium', 'high'] as const

export const DEMO_ADAPTERS: ModelAdapters = [
  { id: 'anthropic-messages', name: 'Anthropic Messages', authentication: ['api-key'] },
  { id: 'openai-responses', name: 'OpenAI Responses', authentication: ['api-key', 'none'] },
  { id: 'openai-chat', name: 'OpenAI Chat Completions', authentication: ['api-key', 'none'] },
  { id: 'google-generative', name: 'Google Generative AI', authentication: ['api-key'] },
]

export const DEMO_ENDPOINT_MODELS: ModelDefinition[] = [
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

export const DEMO_CHATGPT_MODELS: ModelDefinition[] = [
  {
    id: 'gpt-5.3-codex',
    name: 'GPT-5.3 Codex (演示)',
    supportsImages: true,
    thinkingLevels: ['low', 'medium', 'high'],
    contextWindow: 256_000,
    maxOutputTokens: 32_768,
  },
]

export const DEMO_MODEL_OK: ModelStatus = {
  selection: DEMO_SEL,
  target: DEMO_SEL,
  model: { provider: 'demo', id: 'claude-sonnet-4' },
  configured: true,
  supportsImages: true,
  thinkingLevels: [...THINK],
}

export const DEMO_PROVIDERS: ProvidersState = {
  defaultSelection: DEMO_SEL,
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
      models: DEMO_ENDPOINT_MODELS,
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
    {
      id: 'demo-broken-gateway',
      kind: 'endpoint',
      revision: 1,
      vendor: 'anthropic',
      name: 'Demo Gateway (需修复)',
      protocol: 'anthropic-messages',
      baseUrl: 'https://broken.ashore.local/v1',
      authentication: 'api-key',
      compatibility: {},
      models: [DEMO_ENDPOINT_MODELS[0]!],
      hasCredential: false,
      hasHeaders: false,
    },
    {
      id: 'demo-expired-chatgpt',
      kind: 'chatgpt',
      vendor: 'openai',
      name: 'Demo ChatGPT (需重新授权)',
      status: 'reauth_required',
      planUsage: true,
    },
  ],
  chatgpt: { enabled: true },
}

export const DEMO_MCP_STATE: McpServersState = {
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
    {
      id: 'demo-mcp-failed',
      revision: 1,
      name: 'Remote MCP (连接超时)',
      enabled: true,
      transport: {
        type: 'http',
        url: 'https://unreachable.ashore.local/mcp',
        hasHeaders: false,
        headerNames: [],
      },
      timeoutSeconds: 15,
      approvalPolicy: 'read_only_auto',
      disabledTools: [],
      status: 'failed',
      lastError: '演示异常：远端 MCP 服务连接超时',
      tools: [],
    },
  ],
}

export const DEMO_ACP_STATE: AcpAgentsState = {
  enabled: true,
  profiles: [
    {
      id: 'demo-acp-agy',
      name: 'Antigravity (agy)',
      preset: 'agy',
      enabled: true,
      command: 'agy',
      args: ['acp'],
      hasEnv: false,
      envKeys: [],
      timeoutMs: 30_000,
      status: 'connected',
      agentName: 'Antigravity ACP Server',
      agentVersion: '1.5.18',
      supportsLoadSession: true,
      supportsImages: true,
      supportsMcpHttp: false,
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'gemini-4-neon',
          options: [
            { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
            { value: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
          ],
        },
        {
          id: 'thought_level',
          name: 'Thinking Level',
          category: 'thought_level',
          currentValue: 'high',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
          ],
        },
        {
          id: 'mode',
          name: 'Mode',
          category: 'mode',
          currentValue: 'default',
          options: [
            { value: 'default', name: 'Default' },
            { value: 'accept-edits', name: 'Accept Edits' },
            { value: 'plan', name: 'Plan' },
          ],
        },
      ],
    },
    {
      id: 'demo-acp-codex',
      name: 'OpenAI Codex',
      preset: 'codex',
      enabled: true,
      command: 'npx',
      args: ['-y', '@agentclientprotocol/codex-acp'],
      hasEnv: false,
      envKeys: [],
      timeoutMs: 30_000,
      status: 'idle',
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'gpt-6.3-astra',
          options: [
            { value: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' },
            { value: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
          ],
        },
        {
          id: 'mode',
          name: 'Mode',
          category: 'mode',
          currentValue: 'agent',
          options: [
            { value: 'read-only', name: 'Read Only' },
            { value: 'agent', name: 'Agent' },
          ],
        },
        {
          id: 'collaboration_mode',
          name: 'Collaboration mode',
          category: 'collaboration_mode',
          currentValue: 'default',
          options: [
            { value: 'default', name: 'Default' },
            { value: 'plan', name: 'Plan' },
          ],
        },
      ],
    },
  ],
}

export const DEMO_ASHORE_PROJECT: Project = {
  id: 'demo-proj-ashore',
  name: 'Ashore',
  workspaceName: 'learn-electron',
  shortName: 'AS',
  color: 'pine',
  executionMode: 'auto_edit',
  mcpServerIds: ['demo-mcp-docs'],
}

export const DEMO_DIFFS = {
  create: `--- /dev/null
+++ b/apps/web/src/features/dev/dev-tools.css
@@ -0,0 +1,6 @@
+@layer components {
+  [data-dev-xray='true'] [data-slot='app-topbar'] {
+    outline: 1.5px dashed var(--info);
+    outline-offset: -2px;
+  }
+}`,
  edit: `--- a/apps/web/src/main.tsx
+++ b/apps/web/src/main.tsx
@@ -24,1 +24,5 @@
-createRoot(container).render(<App />)
+if (import.meta.env.DEV) {
+  void import('@/features/dev').then(({ DevHost }) => mountDev(DevHost))
+} else {
+  mountProductionApp()
+}`,
  editRev2: `--- a/apps/web/src/main.tsx
+++ b/apps/web/src/main.tsx
@@ -24,5 +24,5 @@
-if (import.meta.env.DEV) {
+if (import.meta.env.DEV && import.meta.env.MODE !== 'test') {
   void import('@/features/dev').then(({ DevHost }) => mountDev(DevHost))
 } else {
   mountProductionApp()
 }`,
  delete: `--- a/apps/web/src/features/dev/legacy-banner.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-// Replaced by topbar DEV/DEMO badge
-export const LEGACY_DEV_BANNER = true`,
  editLayout: `--- a/apps/web/src/app/shell/workbench-layout.ts
+++ b/apps/web/src/app/shell/workbench-layout.ts
@@ -6,6 +6,6 @@ export const minPrimaryWidth
 const splitWorkbenchWidth = 800
-export const minPrimaryWidth = 420
-export const minInspectorWidth = 280
-const defaultInspectorPercent = 42
-const maxInspectorPercent = 58
+export const minPrimaryWidth = 360
+export const minWorkbenchPaneWidth = 300
+const defaultWorkbenchPercent = 48
+const maxWorkbenchPercent = 72
 export type WorkbenchPreset = 'split' | 'wide' | 'focus'`,
  editDoc: `--- a/DESIGN.md
+++ b/DESIGN.md
@@ -98,3 +98,4 @@ ## 4.2 四区工作台
 顶栏与左侧「空间左轨、会话侧栏」共享一块连续的中性外壳底面。
-右侧「随行审阅台」仅在产生补丁或命令产物时展开。
+项目会话右侧升级为「完整工作台」（审阅 / 文件 / Git / 预览 / 运行 + 底部输出抽屉）。
+普通非项目对话自动降级为轻量产物画布，保持纯阅读专注。
 窗口宽度变化时始终优先保住中间阅读区。`,
  createTest: `--- /dev/null
+++ b/apps/web/test/unit/workbench-state.test.ts
@@ -0,0 +1,8 @@
+import { describe, expect, test } from 'vitest'
+import { buildReviewTurnModel } from '@/features/workbench/state/inspector-nav'
+
+describe('buildReviewTurnModel', () => {
+  test('orders review turns latest-first and scopes files to active turn', () => {
+    expect(buildReviewTurnModel).toBeTypeOf('function')
+  })
+})`,
  editExport: `--- a/apps/web/src/features/workbench/index.ts
+++ b/apps/web/src/features/workbench/index.ts
@@ -62,6 +62,8 @@ export {
 export {
   buildInspectorNav,
+  buildReviewTurnModel,
   findSameTargetRevisions,
   type InspectorNavEntry,
   type InspectorNavModel,
+  type ReviewTurnGroup,
 } from './state/inspector-nav'`,
  approval: `--- a/apps/web/src/features/dev/transport.ts
+++ b/apps/web/src/features/dev/transport.ts
@@ -18,3 +18,4 @@
   const apiPath = extractApiPath(input)
   if (!apiPath) return passthrough(input, init)
+  if (state.latencyMs > 0) await waitWithAbort(state.latencyMs, init?.signal)
   return demoEnabled ? getDemoRouter().handle(apiPath, init) : passthrough(input, init)`,
  truncated: `--- a/apps/web/src/features/dev/demo-router.ts
+++ b/apps/web/src/features/dev/demo-router.ts
@@ -340,4 +340,7 @@
   const approval = step.approval
   const { approval: _approval, ...rest } = step
-  return resolveFileOrCommand(rest, approval)
+  if (approval && 'mcp' in approval) {
+    return resolveMcpApproval(rest, approval, approved)
+  }
+  return resolveFileOrCommand(rest, approval, approved)`,
} as const

export const DEMO_TEXTS = {
  richMarkdown: `集中检视公式、流程图、宽表格、任务列表与四类 Callout 的深浅色排版表现：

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
\`\`\``,

  longUserPrompt: `请帮我全面排查以下 4 个跨端交互细节，并按优先级给出落地修改建议：
1. Windows 125% / 150% 分数 DPI 缩放下，顶栏三轨 Grid 在窗口还原后是否出现 1px 裁切或标题偏移；
2. 主对话区长提问超过 5.5 行（136px）触发自动折叠后，底部遮罩在浅/深与增强对比度下是否过渡自然；
3. 宽屏 ≥ 960px 且轮次数 ≥ 3 并产生纵向滚动时，右侧轮次刻度轨（TurnRail）悬停延迟与键盘导航是否稳定；
4. 随行审阅台窄屏退化为右侧抽屉 Sheet 时，是否严格避让 --chrome-top 且共用后进先出 Escape 栈。

环境摘要：
- Branch: feat/dev-ui-gallery (Electron 35 · Chromium · Windows 11 150% DPI)
- Viewport: 1280x720 / 960x720 / 640x720 / 390x844
- 关键要求：切换主题、展开长提问与滚动过程零布局跳变。`,

  longThinking: `逐项核对四个跨端交互边界：

1. **顶栏与 DPI 缩放**：外侧安全区绑定 \`env(titlebar-area-*)\`，\`h-10\` 固定高度配合 \`shrink-0\` 控件。
2. **长提问折叠**：\`TurnHeader\` 用 \`ResizeObserver\` 监听 \`scrollHeight > 136\`，仅切换 \`data-clamped\`，不改宽度。
3. **轮次刻度轨**：受 \`turns.length >= 3 && canScroll\` 与 \`@max-[960px]/chat-primary:hidden\` 双重门控。
4. **抽屉与浮层栈**：窄屏审阅台经 Base UI \`Sheet\` 渲染并接入 \`modal-stack\`，按 \`Escape\` 依次退栈。`,

  interruptedMermaid: `当本地服务重启导致任务意外终止时，消息底部会显示琥珀色 **「服务中断，已保留部分回复」** 提示条与行内 **重新生成** 按钮；下方附带刻意写错语法的 Mermaid 块检验局部降级卡片：

\`\`\`mermaid
flowchart LR
  Client --> [语法错误演示节点
\`\`\``,
} as const

export const BATCH_VERBS = ['排查', '重构', '梳理', '优化', '评审', '对比'] as const
export const BATCH_TOPICS = [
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
export const BATCH_AGE_BUCKETS_MIN = [
  18, 95, 240, 1500, 1720, 4200, 7200, 15_800, 32_000, 68_000,
] as const

export const DEMO_UNREAD_DONE_CONVERSATION_ID = 'demo-conv-unread-done'
export const DEMO_UNREAD_DONE_RUN_ID = 'demo-run-unread-done'
export const DEMO_UNREAD_FAILED_CONVERSATION_ID = 'demo-conv-unread-failed'
export const DEMO_UNREAD_FAILED_RUN_ID = 'demo-run-unread-failed'

export const DEMO_WORKBENCH_UNREAD_OUTCOMES: Readonly<
  Record<string, { runId: string; kind: 'done' | 'failed' }>
> = {
  [DEMO_UNREAD_DONE_CONVERSATION_ID]: { runId: DEMO_UNREAD_DONE_RUN_ID, kind: 'done' },
  [DEMO_UNREAD_FAILED_CONVERSATION_ID]: { runId: DEMO_UNREAD_FAILED_RUN_ID, kind: 'failed' },
}
