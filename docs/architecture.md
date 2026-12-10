# 整体架构

应用由共享聊天前端、独立 Node 服务和 Electron 宿主组成。浏览器与桌面使用同一套 HTTP/SSE 协议；Electron 负责原生集成和本地服务进程，不承载聊天任务或 Pi 会话逻辑。

## 模块与依赖

```mermaid
flowchart LR
  Web[apps/web] --> NativeBridge[packages/native-bridge]
  Server[apps/server] --> Runtime[packages/agent-runtime]
  Server --> ChatGPTAuth[packages/chatgpt-auth]
  Desktop[apps/desktop] --> NativeBridge
  Web --> ChatGPTLinks[chatgpt-auth/links]
  Desktop --> ChatGPTLinks
  Runtime --> Pi[Pi SDK]
```

箭头表示源码依赖。桌面通过进程和 HTTP 使用后端产物，不导入后端业务或认证实现；宿主能力契约见 [native-bridge](../packages/native-bridge/src/index.ts)，桥接实现见 [preload](../apps/desktop/src/preload/index.ts)。Web 和桌面仅从认证包的独立 `links` 入口复用纯链接规则。

| 模块                     | 职责                                                | 主要边界                                                                                  |
| ------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`               | React 界面、聊天视图状态、HTTP/SSE 客户端和平台适配 | 不导入 Node、Electron 或 Pi；平台适配屏蔽原生桥                                           |
| `apps/server`            | 鉴权、HTTP/SSE、会话编排、SQLite、模型与认证适配    | 不依赖 Electron、React 或 Pi 类型，通过 AgentEngine 调用模型                              |
| `apps/desktop`           | 窗口和系统集成、后端监管、静态资源与 API 代理       | preload 暴露 API 基地址、窗口主题同步、外链与白名单菜单入口，主进程执行调用方与白名单校验 |
| `packages/agent-runtime` | AgentEngine、模型执行契约、Pi 适配与 mock 引擎      | 不依赖 HTTP 协议或应用模块，不暴露 Pi 类型给应用                                          |
| `packages/chatgpt-auth`  | ChatGPT OAuth、账户状态、令牌生命周期及纯链接规则   | 主入口供后端使用；`links` 入口无 Node、认证实现或其他模块依赖                             |
| `packages/native-bridge` | 原生桥接口、窗口主题壳与桌面菜单动作类型及校验      | 无 Node、Electron、HTTP、产品链接策略或其他工作区包依赖                                   |

工作区包通过各自 `package.json` 的 `exports` 暴露公开入口。认证包主入口聚合账户服务、OAuth 客户端、业务错误、应用所需类型和 scope 常量，并通过接口接收存储。`@ashore/chatgpt-auth/links` 单独提供用量地址与 URL 守卫。 [认证包主入口](../packages/chatgpt-auth/src/index.ts) · [链接入口](../packages/chatgpt-auth/src/links.ts)

桌面源码收拢在 `src/` 下，按 `shared`（跨进程纯常量与地址判断）、`preload`（沙箱桥接）和 `main`（主进程编排、窗口、菜单、系统集成、协议代理、后端监管与 IPC）三层隔离，由 lint 约束单向边界。桌面主进程入口显式注册协议并编排应用启停，装配窗口、菜单与系统托盘；窗口模块创建无原生标题栏窗口（Windows/Linux 通过 `titleBarOverlay` 融合前端顶栏并隐藏传统菜单条，macOS 保留系统顶部菜单栏与红黄绿灯，各平台统一采用与主题一致的实色窗口背景），处理导航、关闭和页面恢复，IPC 处理器校验调用方并执行受限原生操作与桌面菜单白名单动作；窗口导航和 IPC 共用页面地址判断，允许哈希路由变化，地址的其余部分须与启动时的页面地址完全匹配。 [主进程入口](../apps/desktop/src/main/index.ts) · [窗口模块](../apps/desktop/src/main/window.ts) · [系统集成](../apps/desktop/src/main/integration.ts) · [IPC 处理器](../apps/desktop/src/main/ipc.ts) · [共享地址判断](../apps/desktop/src/shared/protocol.ts)

原生桥的 `openExternalUrl` 只定义打开外部地址的能力，应用负责组合链接规则与平台实现。桌面主进程先验证 IPC 调用方，再使用 `isChatGPTUrl` 校验后调用 `shell.openExternal`；Web 适配器通过同一守卫后调用带 `noopener,noreferrer` 的 `window.open`。当前仍仅允许 ChatGPT 授权与用量目的地，通用方法名不扩大允许范围。前端 ChatGPT 功能从 `chatgpt-auth/links` 取得用量地址，通过平台适配层打开；Web 和 Desktop 禁止导入认证主入口及其他子路径，纯链接入口与原生桥的依赖边界由 lint 和测试约束。

后端按业务能力与传输职责组织模块，根目录只保留对外装配薄入口 `server.ts`，进程与组合根代码收拢在 `entry/`（`bootstrap.ts`、`lifecycle.ts`、`cli.ts`、`desktop-child.ts`）。业务、传输、契约与基础设施模块位于已登记目录，跨模块引用只通过各自的 `index.ts`；模块内部可按职责划分私有子目录（如 `http/routes/`、`chat/store/`、`contracts/generated/`），并直接引用内部文件。

| 模块                | 职责                                                   | 允许依赖的后端模块                                                 |
| ------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| `entry` / `server`  | 组合根装配、回调注入、启动入口、IPC 与进程生命周期     | `http`、`chat`、`models`、`mcp`、`providers/chatgpt`、`infra`      |
| `http`              | HTTP/SSE、鉴权、按域拆分的路由与输入解析、统一错误映射 | `chat`、`models`、`mcp`、`providers/chatgpt`、`infra`、`contracts` |
| `chat`              | 会话、项目、任务执行与审批、事件订阅、SQLite Store     | `models`、`infra`、`contracts`                                     |
| `mcp`               | MCP 服务器配置存储、脱敏投影、排他互斥与连接测试编排   | `infra`、`contracts`                                               |
| `providers/chatgpt` | ChatGPT 应用适配、模型目录筛选与凭据文件存储           | `models`、`infra`、`contracts`                                     |
| `models`            | 连接配置、适配器目录、默认选择、模型解析与账号能力端口 | `infra`、`contracts`                                               |
| `contracts`         | OpenAPI 生成类型、Ajv 校验器、路由元数据与通用校验     | 无                                                                 |
| `infra`             | 纯技术基础设施：受保护原子文件、数据目录锁与有界等待   | 无                                                                 |

表中表示源码依赖，包含类型导入、重新导出与静态字符串动态导入。`models` 定义 `ModelAccounts` 端口，`providers/chatgpt` 实现该接口；`chat` 定义 `McpToolProvider` 端口，`mcp` 实现该接口，组合根注入具体实例及跨模块回调（忙碌查询、退出取消任务、删除 MCP 清理勾选引用、连接测试执行器）。基础设施不依赖业务模块，业务模块不反向引用 `entry`。新增模块或供应商目录需显式登记依赖规则。

错误类型按领域归属：[ChatError](../apps/server/src/chat/errors.ts) 由 `chat` 定义，[ModelServiceError](../apps/server/src/models/errors.ts) 由 `models` 定义并供账号供应商适配器共同使用，[McpServiceError](../apps/server/src/mcp/errors.ts) 由 `mcp` 定义，[HttpError](../apps/server/src/http/errors.ts) 仅用于 HTTP 模块内部；`infra` 不承载业务错误码。HTTP 状态映射仍集中在 HTTP 入口。

模型错误 `ModelError` 和错误码类型 `ModelErrorCode` 由 Agent Runtime 的公开入口提供。 [Runtime 入口](../packages/agent-runtime/src/index.ts)

主要实现及资源职责如下，ChatService 仍直接注入 Store：

- [bootstrap.ts](../apps/server/src/entry/bootstrap.ts)（经 [server.ts](../apps/server/src/server.ts) 导出）：组合资源、注入跨模块回调，启动服务并按顺序关闭业务、HTTP、Store 与引擎。
- [HTTP 层](../apps/server/src/http/index.ts)：使用 Fastify 注册按 OpenAPI 路径拆分的[会话路由](../apps/server/src/http/routes/chat.ts)、[模型路由](../apps/server/src/http/routes/models.ts)、[ChatGPT 授权路由](../apps/server/src/http/routes/chatgpt.ts)和[MCP 路由](../apps/server/src/http/routes/mcp.ts)，统一处理 Host、Origin、Bearer、预检和错误映射。为保留无正文接口与鉴权、可用性错误的优先级，当前实例禁用框架自动正文解析；新增路由也须按需读取，不能直接依赖 `request.body` 或 `schema.body`，并保留生成 Schema 校验与 HTTP 输入规范化。
- [SSE 传输](../apps/server/src/http/events.ts)：将任务快照和事件写入原生响应流，管理心跳、慢消费者断开和订阅清理。
- [ChatService](../apps/server/src/chat/chat-service.ts)：处理会话与项目操作、幂等提交、取消和订阅入口；运行执行、工具审批与终态重试由 [RunExecutor](../apps/server/src/chat/run-executor.ts) 承载，观察者分发由 [RunSubscriptions](../apps/server/src/chat/run-subscriptions.ts) 管理。
- [Store](../apps/server/src/chat/store/index.ts)：执行 SQLite 事务、序号更新与未完成任务恢复，内部按表职责拆分为 `schema.ts`、`mappers.ts`、`conversations.ts` 和 `runs.ts`。
- [AgentEngine](../packages/agent-runtime/src/index.ts) 提供引擎能力声明、执行、上下文删除和关闭能力。普通聊天使用文本增量，Agent 会话通过 `onToolEvent` 上报工具起止事件、经 `requestApproval` 回调发起审批并由服务端维护持久化 `ToolStep` 状态机；取消通过 `AbortSignal`，HTTP 版本由服务端添加。
- [ModelService](../apps/server/src/models/model-service.ts)：管理供应商实例、独立持久化解码与新会话默认选择，统一列出端点与 ChatGPT 账号；按会话选择解析具体目标，通过核心包的 CredentialResolver 提供按实例隔离的请求凭据，并通过注入回调执行连接测试。
- [McpService](../apps/server/src/mcp/mcp-service.ts)：管理 MCP 服务器配置（Stdio 与静态自定义 Header 的 Streamable HTTP）、受保护文件存储、脱敏视图与工具目录缓存，并通过 Runtime 的 [McpManager](../packages/agent-runtime/src/mcp/manager.ts) 复用长驻连接池；启动与 `GET /mcp-servers` 不连接远端或拉起子进程，普通对话、项目会话与独立 Web 均可按项目或按会话勾选生效。
- [ChatGPTAuth](../packages/chatgpt-auth/src/service.ts)：按账户 ID 管理授权、令牌刷新、账号目录缓存、失败状态与退出，不持有当前账户或所选模型；[oauth.ts](../packages/chatgpt-auth/src/oauth.ts) 处理 OAuth/OIDC 协议和 JWKS 验签。[后端适配器](../apps/server/src/providers/chatgpt/provider.ts)负责模型目录筛选、错误转换与应用运行状态协调，[storage.ts](../apps/server/src/providers/chatgpt/storage.ts)处理受保护的原子文件存储与独立格式解码。Runtime 只接收应用自己的有效令牌解析接口，不持有 refresh token 或凭证存储权限。

前端按应用装配、业务特性与公共基础层单向分层，根目录仅保留 `main.tsx` 与 `env.d.ts`。`app` 负责顶层装配与无业务的布局外壳（`app/shell/`）；`features/chat` 管理会话侧栏、消息流、草稿持久化（`storage/`）、事件流（`run-events.ts`）与状态编排（`state/`）；`features/models` 归拢模型目录、缓存、恢复判定、快捷选择器、统一来源列表与单栈下钻设置（端点表单、行内模型编辑与 ChatGPT 账户连接）；`features/mcp` 归拢全局 MCP 服务器管理（列表、详情、连接测试/重连、逐工具开关与脱敏表单）、项目默认清单与输入栏会话级多选器；`features/settings` 管理居中双栏设置弹窗、哈希路由、离开确认、设置搜索及通用与快捷键设置。`components`、`api`、`platform`、`lib` 提供通用原语、生成客户端、宿主适配与纯工具。跨模块引用统一经过各自的 `index.ts` 公开入口，内部私有子目录不对外穿透；常规布局与状态变体通过 Tailwind v4 语义工具类、`components/ui/`（纯净标准 `shadcn/ui` · `base-nova` 原语）与 `components/composite/`（项目复合组件）就近编写，样式入口引入 `tw-animate-css` 与 `shadcn/tailwind.css`，仅跨文档/复杂伪元素/容器查询/原生滚动条/Markdown 正文等纯原生 CSS 保留在 `styles/primitives.css`、`app/shell/shell.css` 与 `features/chat/styles/`（全仓零 `@apply`），由统一入口按层加载。 [路由定义](../apps/web/src/features/settings/routes.ts) · [样式入口](../apps/web/src/styles/index.css)

| 前端模块            | 职责                                                                                        | 允许依赖的前端模块                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `entry`             | 根入口 `main.tsx` 与环境声明 `env.d.ts`                                                     | `app`、`styles`                                                                                          |
| `app`               | 顶层装配、错误边界、桌面窗口栏与纯侧栏框架外壳                                              | `features/chat`、`features/mcp`、`features/models`、`features/settings`、`components`、`platform`、`lib` |
| `features/settings` | 双栏设置弹窗、哈希路由、离开守卫、设置搜索、通用与快捷键页                                  | `features/mcp`、`features/models`、`components`、`api`、`platform`、`lib`                                |
| `features/chat`     | 会话与项目历史、消息流、草稿持久化、发送恢复与 SSE 流                                       | `features/mcp`、`features/models`、`components`、`api`、`platform`、`lib`                                |
| `features/mcp`      | MCP 服务器全局管理、脱敏凭据表单、项目清单与输入栏选择器                                    | `components`、`api`、`platform`、`lib`                                                                   |
| `features/models`   | 模型快捷选择、模型来源列表、单栈下钻详情与目录缓存                                          | `components`、`api`、`platform`、`lib`                                                                   |
| `api`               | OpenAPI 生成客户端/Schema/元数据与统一 Fetch 传输层                                         | `platform`                                                                                               |
| `components`        | 跨业务可复用的基础 UI 原语（`components/ui`）、复合组件（`components/composite`）与品牌标识 | `platform`、`lib`、`assets`                                                                              |
| `platform`          | Electron 桥接与 Web 宿主能力适配                                                            | 无                                                                                                       |
| `lib`               | 纯前端工具与通用 DOM/滚动 Hook                                                              | 无                                                                                                       |

Web 与 Electron 共用 [Ashore 界面入口](../apps/web/src/app/App.tsx)和随构建发布的字体与[许可说明](../apps/web/public/font-notices)。桌面端窗口栏与主界面职责分离：Electron 常规窗口顶部仅保留 `32px` 极简 `.desktop-window-bar`（承接无边框拖拽、全桌面端居中轻量窗口标题、非 `100%` 缩放一键重置徽标、窗口置顶开关、Windows/Linux `titleBarOverlay` 与单层窗口菜单，以及 macOS 红黄绿灯，不含品牌标识或业务控件），进入全屏时自动收起，Web 端不渲染该层；顶层弹窗、确认框、抽屉与固定浮层统一经 Base UI Portal 单一浮层栈渲染（禁用原生 `<dialog>`），并遵循 `--chrome-top` 安全区变量避让窗口栏。下方主界面在全平台完全同构，宽窄窗统一 `44px` 顶栏高度，左轨顶驻品牌标识与其下固定新建对话动作槽及侧栏开关，侧栏、对话区与随行审阅台在窗口栏下方四列通顶齐平；项目模式下，左轨保持单态高亮且作为唯一常驻缩写徽标区，侧栏头栏保持纯文本空间名与右侧项目菜单，主对话顶栏稳定展示无框轻面包屑（宽窗以 `7px` 项目色点配全名、窄窗保留紧凑缩写徽标，同项目静置、跨空间或收起侧栏时可点击定位，普通对话切至项目侧栏时反向提示），对话标题支持单击原地重命名，对话操作菜单（`⋯`）固定在顶栏最右侧而不受标题长度影响；新建对话入口采用撰稿图标（`SquarePen`），桌面端常驻锚定于左轨品牌标识下方固定动作槽（不随侧栏收起、调宽、切项目或审阅台开关位移），窄窗下于主对话顶栏左上角固定槽与抽屉空间轨对称承载，统一遵循“侧栏可见跟侧栏空间、收起/窄窗跟当前对话归属”的所见即所得规则，并在空草稿页支持普通对话与项目间原地切换及侧栏未发送草稿显形。新建对话快捷键按平台区分以避开浏览器保留键（桌面 `Ctrl/⌘+N`、Web `Ctrl+Shift+O` / `⇧⌘O`），`Ctrl/⌘+K` 命令面板同时支持检索历史对话、快捷新建与 `@项目` / 无匹配直接提问。App 保留聊天状态、草稿、滚动位置和事件订阅；设置通过居中双栏模态弹窗（`SettingsDialog`，基于 `SplitDialog`）打开，聊天主界面与会话侧栏保持挂载。设置的模型、MCP、通用、快捷键、关于分组分别使用 `#/settings`、`#/settings/mcp`、`#/settings/general`、`#/settings/shortcuts` 和 `#/settings/about`（兼容旧别名 `#/settings/accounts` 与 `#/settings/appearance`）；通用页与快捷键页按平台条件承载外观配置（颜色模式预览卡、标准/增强对比度、浅/深独立 6 套预设与背景/前景/强调 3 种子色自定义及实时 WCAG AA 护栏）、开机启动与 Windows 全局唤起快捷键，关于页集中承载版本展示、桌面检查更新、本机配置/日志目录及项目主页与反馈入口。MCP 分组（`McpSettings`）管理全局 Streamable HTTP 与本地 Stdio MCP 服务器、脱敏凭据键值编辑、连接测试/重连与逐工具启停开关；桌面项目弹窗支持配置项目默认 MCP 服务器，聊天输入栏 `McpPicker` 支持按会话或草稿勾选 MCP 并在发送时通过 `expectedMcpServerIds` 校验并发一致性。模型分组（`ModelsSettings`）将 API 端点与 ChatGPT 订阅统一为模型来源列表，并提供顶部“新对话默认模型”快捷切换与右栏单栈下钻（列表 → 来源详情 → 端点配置/新增来源）；协议选项来自适配器描述，端点来源支持行内添加模型及单模型能力/上下文参数微调，ChatGPT 账号操作收拢在详情页菜单中。在默认模型选择器或模型行点击“设为默认”时立即提交 `PUT /model`。聊天快捷选择器在展开时读取脱敏实例及所选 ChatGPT 账号的模型缓存。草稿可以选用模型，有绑定或消息的普通对话切换模型时会打开新草稿。生成期间禁用快捷选择。

助手回复下显示当前任务的重连进度和历史回复的结束原因。服务端终态确认中断后，可以复制已保存的部分回复并继续提问。助手正文按顶层块缓存渲染 GFM Markdown、KaTeX 公式与按需懒加载的 Mermaid 图表（纯 SVG 以 `data:image/svg+xml` 图像沙箱展示、支持局部异常降级与主题联动），表格与代码块提供复制、下载及遵循 `--chrome-top` 的全屏模态弹窗（`Dialog`）查看，所有复制操作统一经平台适配器写入剪贴板，桌面主进程验证顶层 renderer 的来源；流式输出期间检测主动上翻意图与顶层浮层状态以防抢滚。模型不可用时可以编辑草稿，发送须等待模型状态确认可用。“检查连接”和“检查授权”均打开 `#/settings` 并通过 `instance` 与 `model` 参数定位原始绑定来源。关闭设置后继续使用原会话和草稿。普通新建、各项目新建和已有会话的草稿及待确认发送保存在各自用户资料的 IndexedDB 中。

草稿持久化、首发接纳和发送恢复的设计见 [会话草稿与发送恢复](conversation-drafts.md)。

工作区、SDK 和包依赖边界由根目录 [lint 配置](../.oxlintrc.json) 约束；后端和前端内部方向与公开入口规则分别由 [后端模块检查](../scripts/checks/server-modules.mjs) 与 [前端模块检查](../scripts/checks/web-modules.mjs) 维护。两项检查均使用 Oxc AST 解析与基于 `tsconfig` 的模块解析，验证上述单向依赖、公开入口、文件及模块聚合图的循环依赖，并拒绝无法静态解析的本地依赖和源码对测试文件的引用。前端设计令牌单一来源（深浅色主题与 `data-contrast` 对比度覆写对称、OKLab 混色、`--color-*: initial` 清零默认调色板、单旋钮 `--radius`、`@theme inline` 同名颜色桥接、令牌预算与自定义死变量校验、已声明 `--z-*` 层级）、全仓样式表零 `@apply`、基础层零反向样式依赖、共享 `@keyframes` 归属、模块私有 CSS 封装（零豁免，跨模块仅允许引用 `styles` 基础原语）、`@layer` 级联纪律、禁止直接使用原生 `<dialog>` 与单样式文件 1000 行红线由 [前端样式与令牌检查](../scripts/checks/web-styles.mjs) 维护。`pnpm run check:server-modules`、`pnpm run check:web-modules` 与 `pnpm run check:web-styles` 可单独执行，`pnpm run check` 与仓库级边界测试也包含上述检查。根 Vite、TypeScript 和构建脚本是共享工具链；业务依赖由各工作区声明。

前端统一使用 [Orval + Fetch + TanStack Query + Zod](api-client-generation.md)。模型设置与快捷选择器共享生成查询的供应商、适配器与账号目录缓存；查询按展开状态和账号可用性订阅，解除订阅时取消无人使用的读取。写入前取消旧读取，再发布已校验响应或失效刷新缓存。聊天列表、服务信息、会话快照和登录进度同样由 Query 管理；SSE 校验后更新同一快照缓存，并拒绝较旧 HTTP 快照覆盖较新事件。表单与草稿保留为本地界面状态。查询和 Mutation 都允许离线访问本机服务，关闭自动重试与焦点刷新。

## 两种运行方式

运行时协作图：实线表示业务调用，虚线表示桌面集成。

```mermaid
flowchart LR
    UI["React 前端<br/>浏览器 / 桌面共用"]
    API["独立 Node 后端<br/>HTTP API + 事件流"]
    APP["应用服务<br/>会话、运行任务、事件订阅"]
    ENGINE["AgentEngine 接口"]
    PI["Pi 适配器"]
    DESKTOP["Electron<br/>窗口、系统能力、进程管理"]

    UI --> API
    API --> APP
    APP --> ENGINE
    ENGINE --> PI
    DESKTOP -.启动与监管本地服务.-> API
    DESKTOP -.受限原生能力.-> UI
```

| 模式     | 启动与配置                                                                                                                       | 连接与数据                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 独立 Web | [独立入口](../apps/server/src/entry/cli.ts) 读取工作目录的 `.env`                                                                | 回环地址，默认数据目录 `.data/`         |
| 桌面     | [主进程](../apps/desktop/src/main/backend.ts) 生成令牌，经 IPC 向[子进程](../apps/server/src/entry/desktop-child.ts)发送启动参数 | 随机回环端口，数据目录 `userData/agent` |

桌面在后端就绪后创建界面；子进程不读取工作目录的 `.env`。独立服务与桌面的数据目录分开，不自动同步。开发与安装版本的配置方式见 [README](../README.md#桌面运行)。

开发 Web 由 Vite 代理注入访问令牌；桌面由 [protocol.ts](../apps/desktop/src/main/protocol.ts) 提供受限静态资源和 API 转发，并注入令牌。renderer 不接触访问令牌，浏览器构建不包含令牌或模型密钥。生产 Web 部署要求见 [构建与交付](build-and-delivery.md#独立-web-部署)。

## 数据与配置归属

| 数据                                                                                                                                       | 负责组件                                | 含义                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | ------------------------------------------------------------------------- |
| 会话选择及绑定、消息投影及附件、实际调用目标、requestId 和任务状态                                                                         | Store / SQLite                          | 提供界面历史、附件重用、幂等查询与任务恢复标记                            |
| 项目目录、显示名称、自定义短名和颜色                                                                                                       | Store / SQLite                          | 以项目 ID 关联会话和草稿                                                  |
| 模型完整上下文                                                                                                                             | Pi 适配器 / 应用专属 session 目录       | 供后续模型调用延续上下文，不能由展示消息替代                              |
| 当前会话选择、侧栏空间与分组折叠、上下文面板宽度、完整外观配置（`ashore.appearance` 单键，含首帧快照供 `theme-boot.js` 挂载前 CSSOM 回放） | 渲染端本地存储                          | 按 Web 来源或 Electron 配置目录保留，作为跨端外观唯一持久化源             |
| 窗口壳主题缓存（经 `syncWindowTheme` 单向同步）与窗口状态                                                                                  | Electron 配置                           | 供冷启动窗口底色、`nativeTheme.themeSource` 与 `titleBarOverlay` 实时使用 |
| 端点实例、模型、凭据与默认选择                                                                                                             | 后端数据目录 `models/connections.json`  | 界面配置；权限保护、原子保存，读取 API 脱敏                               |
| 各 ChatGPT 账户的注册、身份、令牌与目录缓存                                                                                                | 后端数据目录 `chatgpt/connections.json` | 界面登录；前端只接收脱敏状态                                              |
| MCP 服务器配置、敏感 `env`/`headers` 与工具目录缓存                                                                                        | 后端数据目录 `mcp/servers.json`         | 受保护原子文件；读取仅返回键名列表与工具摘要                              |

窗口配置保存普通窗口的 DIP 矩形及最大化状态。创建、恢复和重置布局共用[原生尺寸应用逻辑](../apps/desktop/src/main/window-state.ts)：普通工作区内的最小尺寸保持固定，不随取整补偿请求降低。Windows 根据实际宽高进行有界校正，同时记录已排除的请求区间；目标 DIP 尺寸无法精确表示时，保留已找到的有效原生结果，避免再次放大到边界外。贴边恢复时若原生最小尺寸比 DIP 请求略大，则向工作区内调整位置；仅当整个工作区无法容纳原生最小尺寸时，才按实际可容纳的结果校准下限，优先保持四边在工作区内。关闭时保存实际普通窗口矩形，后续恢复严格保持该结果，避免累积漂移。

后端 `models` 持有实例配置、模型引用、配置规范化与持久化，后端 `mcp` 持有 MCP 服务器配置、敏感参数脱敏与连接互斥编排。Agent Runtime 按 `contracts`（纯 TypeScript 契约）、`protocols`（端点协议发现与工厂）、`workspace`（工作区安全边界与 `win32/` 底层文件操作）、`mcp`（基于 `@earendil-works/pi-mcp` 的长驻连接池与跨平台 Stdio 环境变量白名单隔离）和 `pi`（Pi SDK、工作区工具与 MCP 工具适配）单向分层，根目录仅保留 `index.ts` 公开门面、`network.ts`（进程级网络策略）与 `mock-engine.ts`；`chatgpt-auth` 管理账户认证生命周期。 [连接配置与引用](../apps/server/src/models/connections.ts) · [执行契约](../packages/agent-runtime/src/contracts/model.ts) · [MCP 契约](../packages/agent-runtime/src/contracts/mcp.ts)

Runtime 的静态协议表提供模型发现、基地址转换和 Pi API 工厂。模型发现接收协议、基地址和凭据，执行时按目标组装隔离的 Pi Model 和 Provider。接入已有协议的端点只需配置，新增协议需要实现适配器。更换执行 SDK 时可复用连接配置，Pi 原生上下文需要单独迁移。 [协议表](../packages/agent-runtime/src/protocols/index.ts) · [Pi 模型适配](../packages/agent-runtime/src/pi/models.ts)

会话创建时保存显式选择或默认选择；前端发送消息时提交界面显示的目标。任务在应用层解析具体模型引用，事务内校验客户端目标与会话选择一致，首次任务绑定具体实例和模型。会话快照和模型状态基于同一份会话读取。之后使用绑定，默认值变化不会把历史自动发给其他模型。每次调用捕获实例 ID、配置版本与模型快照，Runtime 只接收明确目标，不读取当前默认值；凭据在请求时按目标实例解析。不同实例即使品牌、名称或地址相同，也不共享身份。不读取环境密钥或全局 Pi 配置。

更新和生成冲突按实例检查，不同实例可在不同会话并行。模型发现和连接测试的远端请求不占用模型配置写入队列；实例互斥覆盖发现与提交全过程，发现结果与最新配置合并。配置文件写入仍使用单队列，保证整份文件不被并发覆盖；先持久化再发布。删除 ChatGPT 实例涉及两份文件，先清除模型默认选择再移除账号；任一步失败均可重试，第二步失败时默认选择可能已清空。默认选择可以在生成时修改。删除实例或失效凭据会让相关目标不可用，不自动改用其他实例。启动、元数据和模型缓存读取不请求远端。

Pi 使用应用专属的工作目录、设置、内存凭据存储和会话目录，不加载用户全局配置、默认工具、skills 或扩展。已有展示历史而 Pi 原生上下文缺失时，继续生成会失败，需要新建会话。

ChatGPT 模式包装 Pi 的 `openai` provider，禁用环境密钥解析，经通用连接解析器由认证包为每次模型请求提供有效令牌；Pi 仍处理完整上下文、压缩和 Responses 流。Pi 1.5.0 自带 ChatGPT 登录，其默认凭据存储按 provider ID 管理一份凭据，返回的登录凭据也不含账号身份；应用需要多账号、重授权时核对身份和独立的凭据生命周期，因此使用自己的 OAuth 流和存储，不读取 Pi 全局登录。适配层对账号授权目录与 Pi 本地目录取交集，启动与 `/meta` 不请求远端。登录时使用独立临时回环监听器，不豁免业务 API 的 Bearer/Host/Origin 校验。正式 client ID 和 host ID 持久化复用，授权码仅由后端接收，ID token 通过 JWKS 验签并检查 issuer、audience、有效期和 nonce。

ChatGPT 令牌刷新、授权回调与退出按账号串行，远端请求不会占用其他账号的操作队列；整份凭据文件的写入仍串行，避免并发覆盖，目录锁排除其他服务。模型查询、令牌解析、失败处理和退出都显式指定实例 ID。调用取消只取消等待，已经开始的令牌轮换必须保存；保存失败时保留内存中的新令牌，先重试保存，避免使用旧 refresh token。退出阻止该实例的新调用，只取消绑定它的活动任务，再撤销最新令牌，其他实例仍可生成。关闭等待已开始的退出流程结束后才释放目录锁，避免旧服务在新服务启动后继续写入。新实例先保存稳定 ID，授权完成补充注册与凭据，重新授权复用注册并验证身份；启动授权失败时界面保留该实例供重试，首期只允许一个待完成的登录尝试。

会话编排与模型调用接口解耦：ChatService 管理会话、任务和绑定，ModelService 解析选择及凭据，AgentEngine 执行明确目标。Pi 适配器负责会话专属原生上下文和压缩。更换执行 SDK 无需改变供应商配置或模型选择契约，但原生上下文本身需要迁移。

### 数据格式

SQLite 通过 `PRAGMA user_version` 检查版本。空库按当前版本初始化，v4 起的历史会话库在一个事务中顺次升级。v4 与 v5 补齐消息工具步骤字段。v5 与 v6 按原列表顺序生成置顶排名，v7 保留已保存的排名。v9 增加用户消息的附件表，保存排序和文件原始字节，随所属消息删除。v10 增加可空的项目引用，v6–v9 的旧会话按工作区路径归并到独立项目。v11 在会话中保存首发请求 ID，并对该字段建立唯一索引。v12 记录新建草稿与会话的关联，删除会话时清空关联并保留草稿标识以终止旧首发。v13 持久化助手的思考过程和任务实际生效的思考档位。v14 为项目增加可空的显示名称、自定义短名和颜色，旧项目以目录名作为默认名称。v15 为 `conversations` 与 `runs` 增加可空的 `execution_mode` 列以持久化项目会话执行权限（旧项目会话默认按 `approve` 处理）。v16 为 `messages` 增加可空的 `process` 列以持久化交错过程时间线（思考分段在 `thinking` 列中的偏移与耗时、Agent 中间过渡句及工具步骤顺序索引；旧消息缺省时由 `thinking` 与 `tool_steps` 回退投影）。v17 为 `projects`、`conversations` 与 `runs` 增加可空的 `mcp_server_ids` 列以持久化项目默认 MCP 勾选、会话级 MCP 勾选及任务生效记录。v18 为 `projects` 增加可空的 `execution_mode` 列以持久化项目默认执行权限（新建项目会话未显式指定时自动继承并按平台能力裁剪，已有会话不受影响）。会话以可空的排名记录置顶状态和顺序，排名与消息活动时间独立。非空的无版本数据库、v1–v3 和高于当前版本的数据库会在版本检查时被拒绝。实现见 [schema.ts](../apps/server/src/chat/store/schema.ts)。

`models/connections.json` 使用 v4，存储实例和直接引用模型的默认选择；`chatgpt/connections.json` 使用 v2，存储按账号隔离的注册与令牌；`mcp/servers.json` 使用 v1，存储 MCP 服务器配置、敏感 `env`/`headers` 与工具摘要缓存。不读取或迁移旧版本文件，也不导入旧 `.env` 模型配置。旧文件不会被自动删除；需要重新配置时使用新的数据目录。

当前格式的会话和消息在重启后保留原模型绑定和 Pi 原生上下文。演示会话没有真实模型绑定，不能切换到真实引擎后继续发送；已有历史仍可查看。

### 项目工作区

Electron 主进程验证调用方，并从系统选择器取得目录。后端子进程通过私有 IPC 预检路径并查找已有项目，主进程在用户确认后才提交本次选择。SQLite 按规范绝对路径去重。桌面确认和编辑对话框通过原生桥显示完整路径，HTTP 项目列表提供项目 ID、显示名称、目录名和自定义徽标字段。

渲染端从项目名称生成默认短名，按项目 ID 分配默认颜色，并用两者渲染徽标。旧版渲染端存储中的短名和颜色按项目 ID 导入 SQLite。迁移填补尚未设置的字段，确认保存后清理旧记录。

一个项目可关联多条独立会话，删除会话后保留项目；移除项目时级联删除该项目在应用内的全部会话记录与 Pi 原生上下文，同时清理前端对应本地草稿，绝不触碰或删除本机目录中的任何文件（即使本机目录已失效也可移除）。桌面 HTTP 使用已登记的项目 ID 创建会话。后端在新建项目会话及每次新运行前复核目录，目录失效时仍可读取历史、编辑项目元数据或移除项目。

Pi 通过受限工具读取实时项目文件（`list_files`、`find_files`、`search_text`、`read_file`）。工具按工作区相对路径访问普通文件和目录，拒绝越界路径、链接、跨设备路径和多硬链接文件；允许访问普通工程点配置文件与目录（如 `.github/`、`.gitignore`、`.oxlintrc.json`、`.env.example`），同时通过敏感黑名单始终拒绝 `.git`/`.svn`/`.hg`、`.ssh`/`.aws`/`.gnupg`/`.kube`/`.docker`、`node_modules`、`.npmrc`/`.yarnrc`/`.pypirc`/`.netrc`、除显式模板名外的全部 `.env*` 文件和常见私钥文件。文件访问层面向用户自行控制的本机目录。工作区只读工具与免审批只读 MCP 工具支持单轮有界并发（单次任务并发上限 6），文件写入、删除、命令及需审批工具保持串行（同一轮混入串行工具时整批按串行执行）；每次任务最多 200 次工具调用，并启用 5 分钟空闲看门狗（模型持续输出或工具推进时刷新计时，存在在途工具或等待人工审批期间暂停计时，仅全部空闲且连续无响应满 5 分钟中止）。读取单文件最多 256 KiB，`read_file` 单次最多 400 行，工具结果最多 16 KiB；`find_files` 与 `search_text` 默认跳过常见构建/缓存目录与根 `.gitignore` 规则（显式指向该目录时仍可访问），单次最多检查 5,000 个目录条目，`search_text` 最多读取 16 MiB 并支持正则、大小写选项和 `include` glob 过滤。搜索跳过扫描期间失效的子目录，保留已有命中并标记结果不完整。

Windows 桌面 Agent 还可提出单文件补丁。Runtime 在已有 UTF-8 文件中精确匹配一处或多处不重叠文本（最多 20 处，单段最多 64 KiB），生成保留 BOM 和一致 LF 或 CRLF 换行的替换内容。原文件和修改后文件各最多 256 KiB；Diff 预览超过 16 KiB 时安全截断并附 `diffTruncated` 警示标记。候选字节和原文件身份与摘要保存在当前进程内存中。

收到编辑批准后，同一后端进程对同一文件串行应用补丁。Runtime 再次核对路径、文件身份和内容摘要，使用系统 Windows PowerShell 调用 `File.Replace`。复核发现文件身份或内容变化时报冲突，文件打开或读取失败时提示检查权限和占用情况。临时文件与目标同目录，写入前继承目标文件的访问控制规则。替换结果待核对时保留已生成的备份。外部程序仍可能在最终检查和文件替换之间改动路径。

`create_file` 在工作区中提议创建一个最多 256 KiB 的 UTF-8 文件，超过 16 KiB 时截断预览并标记 `diffTruncated`；若父目录不存在，按安全路径校验收集最多 32 级待新建目录并在审批预览中显式列出。批准后 Runtime 串行排队并复核最深已存在祖先目录身份，校验无重解析点后逐级创建缺失目录，写入同目录临时文件再通过 `File.Move` 发布。目标已存在时报告冲突。

`delete_file` 为一个已有 UTF-8 文件（最多 256 KiB）生成删除补丁，超过 16 KiB 时截断预览并标记 `diffTruncated`。批准后 Runtime 复核工作区路径，再在同一个 Windows 文件句柄上核对文件 ID 和原始字节摘要并标记删除。文件变化或消失时报冲突，权限或占用问题按访问失败处理。

Windows 桌面 Agent 的 `run_command` 从已校验的工作区目录启动本机 `.exe`、`.cmd` 或 `.bat`。工作目录默认为工作区根目录。对 `.cmd`/`.bat` 优先识别标准 Node/包管理器 shim（如 `npm`、`pnpm`、`node_modules/.bin/*`）直接解析至本机 `node.exe` 或底层 `.exe` 无 shell 启动，并同时绑定复核 shim、入口脚本与运行时元数据；无法识别为标准 shim 的批处理脚本严格拒绝含 shell 元字符的参数后经 `cmd.exe /d /s /c` 受控启动。审批绑定解析后的程序路径、启动方式（`via`）、逐项参数和相对目录，批准后再次核对程序和目录。Runtime 关闭标准输入，仅按白名单透传基础系统、用户目录与工具链定位环境变量，隔离真实 API Key 与服务令牌。子进程使用当前 Windows 用户权限。

命令默认超时 120 秒（可配置 1–600 秒），标准输出和错误输出合计保留 16 KiB，超限时保留头部与尾部关键错误摘要。停止任务或命令超时时，若主进程仍在运行，Runtime 通过系统 `taskkill` 尝试回收进程树。无法确认回收时，工具步骤显示「命令结果待核对」。正常退出按退出码记录结果。

工具调用、文件片段和有界命令输出进入所选模型的上下文并随 Pi 会话保存。SQLite 随回复保存工具名、相对路径、状态、简短结果及可选的补丁截断/新建目录/命令启动方式元数据。待审批步骤附带预览，确认文件操作成功的步骤保留原补丁（超过 16 KiB 时保留截断预览）。删除会话时按现有流程删除应用内的展示和 Pi 上下文。

## 生命周期与资源所有权

后端在真实引擎启动前显式调用 [configureRuntimeNetwork](../packages/agent-runtime/src/network.ts) 初始化进程级网络策略，Pi 适配层在 SDK 导入后再次重装同一策略，避免 SDK 依赖覆盖 Node 的全局 dispatcher 或丢失桌面代理回调。显式设置 `HTTP_PROXY`、`HTTPS_PROXY` 时优先使用 Undici 的公开 `EnvHttpProxyAgent`（配合 `NO_PROXY` 保持回环直连）；未设置代理环境变量时，桌面后端通过既有子进程 IPC 向 Electron 主进程请求 `session.defaultSession.resolveProxy(origin)`（仅传递来源地址、不暴露路径与查询参数，按来源短缓存并复用 `ProxyAgent` 连接池，支持 HTTP/HTTPS/SOCKS5 与 PAC，回环地址默认直连），独立 Web 后端则直接连接。OAuth 回调后的令牌交换、发现与 JWKS 请求及模型调用共用该网络策略。外层继续使用 Undici 的公开 dispatcher 拦截器在 fetch 跟随重定向前拒绝 301/302/303/307/308，覆盖不能注入 fetch 的 Google SDK，防止 API Key 和自定义凭据头跨地址转发；不修改全局 fetch，也不将 Electron 或传输策略放入连接领域包。

同一数据目录只允许一个服务拥有。在打开 SQLite 和 Pi 资源之前先取得 [目录锁](../apps/server/src/infra/ownership.ts)，避免两个服务同时修改会话或把对方的任务标成中断。

两个后端入口共用 [启动与清理逻辑](../apps/server/src/entry/lifecycle.ts)。

`ModelService.create` 成功返回后接管注入的 `ModelAccounts` 的关闭责任，当前实现为 `ChatGPTProvider`；HTTP 等其他持有者只借用该实例。`ModelService.close()` 保持幂等：重复调用只触发一次账号关闭，所有调用都等待账号关闭及模型在途操作结束。初始化失败时所有权仍归调用方，启动入口负责关闭尚未移交的账号实例；因此清理时选择 `models ?? chatgpt`，不重复关闭。

会话删除先清理引擎上下文，成功后再删除 SQLite 元数据。

### 正常关闭

按顺序执行：

1. 拒绝新业务操作和尚未开始的排队变更，关闭已有及启动中的 OAuth 回调监听器；取消活动任务并作有界等待，取消目录刷新和连接测试并等待已开始的操作结束。
2. 等待不可取消的上下文删除完成，再持久化未完成任务的中断状态。
3. 等待在途凭证刷新保存和已开始的账号退出结束，关闭 MCP 连接池并回收所有 Stdio 子进程树，关闭事件订阅、HTTP 连接和 Store。
4. 关闭引擎，在引擎真正停止后释放目录锁。

启动失败时也遵循同一目录锁规则：引擎关闭超过等待时限后，启动错误可以返回，但锁保留至引擎停止。延迟关闭或解锁失败会记录日志。

父进程断开也会触发后端关闭；桌面退出会取消恢复并回收在途子进程。桌面监管在 60 秒后仍会强制终止未退出的后端；被强制终止时不能保证未完成的退出操作成功。

### 故障与恢复

后端就绪后意外退出，桌面以有限次数的退避重启尝试恢复，稳定运行后重置恢复预算。代理在恢复期间返回 `503`，就绪后切换到新地址，不重试原请求。

异常终止后，下次打开 Store 会将遗留活动任务标为 `interrupted`，不会自动重放模型请求。

任务状态与取消的对外语义见 [状态与取消](protocol.md#状态与取消)。

## 当前取舍与未实现范围

| 方面       | 当前选择与范围                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 事件恢复   | 重连使用权威快照与 sequence，不维护增量历史或游标过期窗口；交互细节见 [SSE 协议](protocol.md#sse-事件)                                                                                                                                                                                                                                                                                                                      |
| 运行模式   | 尚无桌面远程服务选择或 Worker 执行隔离                                                                                                                                                                                                                                                                                                                                                                                      |
| 工具与权限 | Windows 桌面项目会话支持会话级 4 档执行权限（`只读`、`逐次审批`、`自动改文件`、带风险二次确认的 `完全自动`），并支持文件审批时快捷升至 `自动改文件`；其他桌面平台仅开放只读工作区。桌面项目会话、普通对话与独立 Web 均支持按项目默认或按会话勾选 MCP 服务器（Stdio 与静态 Header Streamable HTTP），并复用工具审批与有界预算机制；可通过 `APP_MCP_DISABLE_STDIO=1` 在独立部署中禁用本地 Stdio MCP。演示模式仅提供普通聊天。 |

## 扩展与维护

- 新增连接协议先扩展纯领域定义，再在 Runtime 内实现协议适配；不向应用暴露 SDK 类型。
- 新增引擎实现 AgentEngine；当前 `startServer` 的引擎注入用于演示和测试，会关闭模型配置与认证。支持其他真实引擎时还需调整启动组合，并处理 HTTP 元信息中 `pi`、`mock` 标识的兼容。替换持久化实现从后端 Store 入手。
- 新增原生能力扩展最小桥接契约、preload 和平台适配。
- 新增工具在 Runtime 中实现并经过工具策略授权；工作目录本身不构成权限沙箱。

HTTP 路径、请求、响应和结构约束以 [OpenAPI](../api/openapi.yaml) 为源头。`api/` 只维护与语言无关的规范：入口通过外部 `$ref` 引用按聊天、模型和 ChatGPT 授权拆分的路径与 Schema，公共参数和错误响应集中复用。[公共生成工具](../scripts/codegen/openapi.mjs) 汇总本地引用，供两端的开发期生成器使用。后端生成物位于 `apps/server/src/contracts/generated/`，包括 TypeScript 类型、独立 Ajv 校验器与路由元数据；通过 [contracts 公开入口](../apps/server/src/contracts/index.ts) 供后端模块消费。前端的请求、hooks、Zod Schema 及版本、路径前缀、表单约束分别生成到 `apps/web/src/api/generated/`，不导入后端产物。应用运行时不读取 YAML。

后端从生成元数据注册路径、方法和成功状态码，按需读取正文并通过请求解析器校验和规范化，保留鉴权及状态错误的优先级。`contracts` 提供通用 Schema 校验，模型、认证和聊天模块负责各自的业务规则与响应字段。前端从同一份 OpenAPI 生成 HTTP 类型、Zod 校验及表单元数据，组合处使用生成请求和 Query 缓存。原生桥由 `native-bridge` 独立维护。 [聊天请求解析器](../apps/server/src/http/routes/chat-parsers.ts) · [模型请求解析器](../apps/server/src/http/routes/model-parsers.ts) · [协议维护约定](protocol.md#维护约定)

前端生成产物包含客户端与 Zod Schema，开发期工具不进入运行时依赖。统一 Fetch 传输层处理平台地址、错误、取消与 204，并执行生成 Schema；不保留旧 request 或逐 DTO 适配器。生成流程及产物同步门禁见 [客户端说明](api-client-generation.md)。后端和领域包不依赖前端产物。
