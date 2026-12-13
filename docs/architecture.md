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

| 模块                     | 职责                                                               | 主要边界                                                                                  |
| ------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `apps/web`               | React 界面、聊天视图状态、HTTP/SSE 客户端和平台适配                | 不导入 Node、Electron 或 Pi；平台适配屏蔽原生桥                                           |
| `apps/server`            | 鉴权、HTTP/SSE、会话编排、SQLite、模型与认证适配                   | 不依赖 Electron、React 或 Pi 类型，通过 AgentEngine 调用模型                              |
| `apps/desktop`           | 窗口和系统集成、后端监管、静态资源与 API 代理                      | preload 暴露 API 基地址、窗口主题同步、外链与白名单菜单入口，主进程执行调用方与白名单校验 |
| `packages/agent-runtime` | AgentEngine、模型执行契约、Pi 适配、ACP 外部代理运行时与 mock 引擎 | 不依赖 HTTP 协议或应用模块，不暴露 Pi 或外部代理协议细节给应用                            |
| `packages/chatgpt-auth`  | ChatGPT OAuth、账户状态、令牌生命周期及纯链接规则                  | 主入口供后端使用；`links` 入口无 Node、认证实现或其他模块依赖                             |
| `packages/native-bridge` | 原生桥接口、窗口主题壳与桌面菜单动作类型及校验                     | 无 Node、Electron、HTTP、产品链接策略或其他工作区包依赖                                   |

工作区包通过各自 `package.json` 的 `exports` 暴露公开入口。认证包主入口聚合账户服务、OAuth 客户端、业务错误、应用所需类型和 scope 常量，并通过接口接收存储。`@ashore/chatgpt-auth/links` 单独提供用量地址与 URL 守卫。 [认证包主入口](../packages/chatgpt-auth/src/index.ts) · [链接入口](../packages/chatgpt-auth/src/links.ts)

桌面源码收拢在 `src/` 下，按 `shared`（跨进程纯常量与地址判断）、`preload`（沙箱桥接）和 `main`（主进程编排、窗口、菜单、系统集成、协议代理、后端监管与 IPC）三层隔离，由 lint 约束单向边界。桌面主进程入口显式注册协议并编排应用启停，装配窗口、菜单与系统托盘；窗口模块创建无原生标题栏窗口（Windows/Linux 通过 `titleBarOverlay` 融合前端顶栏并隐藏传统菜单条，macOS 保留系统顶部菜单栏与红黄绿灯，各平台统一采用与主题一致的实色窗口背景），处理导航、关闭和页面恢复，IPC 处理器校验调用方并执行受限原生操作与桌面菜单白名单动作；窗口导航和 IPC 共用页面地址判断，允许哈希路由变化，地址的其余部分须与启动时的页面地址完全匹配。 [主进程入口](../apps/desktop/src/main/index.ts) · [窗口模块](../apps/desktop/src/main/window.ts) · [系统集成](../apps/desktop/src/main/integration.ts) · [IPC 处理器](../apps/desktop/src/main/ipc.ts) · [共享地址判断](../apps/desktop/src/shared/protocol.ts)

原生桥的 `openExternalUrl` 只定义打开外部地址的能力，应用负责组合链接规则与平台实现。桌面主进程先验证 IPC 调用方，再使用 `isChatGPTUrl` 校验后调用 `shell.openExternal`；Web 适配器通过同一守卫后调用带 `noopener,noreferrer` 的 `window.open`。当前仍仅允许 ChatGPT 授权与用量目的地，通用方法名不扩大允许范围。前端 ChatGPT 功能从 `chatgpt-auth/links` 取得用量地址，通过平台适配层打开；Web 和 Desktop 禁止导入认证主入口及其他子路径，纯链接入口与原生桥的依赖边界由 lint 和测试约束。

后端（`apps/server`）、执行运行时（`packages/agent-runtime`）与 ChatGPT 认证包（`packages/chatgpt-auth`）按业务能力、端口契约与基础设施单向分层；后端模块依赖表、领域错误归属、模型/MCP/OAuth 并发模型及进程级网络代理详见 [后端与运行时架构](backend-architecture.md)。

Web 与 Electron 共用 [apps/web](../apps/web/src/app/App.tsx)，内部按 `entry` → `app`（无业务外壳与桌面窗口栏）→ `features`（`chat`、`models`、`mcp`、`settings`）→ `components`（纯净 `shadcn/ui` 原语与项目复合层）/`api`/`platform`/`lib` 单向分层，采用 Tailwind v4 + 标准 `shadcn/ui` 令牌、Base UI 单一浮层栈与 [Orval + Fetch + TanStack Query + Zod](api-client-generation.md) 驱动页面状态与 SSE 快照同步。前端模块依赖表、组件与样式工程、跨端布局同构、设置哈希路由及内容渲染细节见 [前端架构](frontend-architecture.md)，草稿持久化与发送恢复见 [会话草稿与发送恢复](conversation-drafts.md)。

工作区、SDK 和包依赖边界由根目录 [lint 配置](../.oxlintrc.json) 约束；后端和前端内部方向与公开入口规则分别由 [后端模块检查](../scripts/checks/server-modules.mjs) 与 [前端模块检查](../scripts/checks/web-modules.mjs) 维护（基于 Oxc AST 与 `tsconfig` 解析，拦截循环依赖、越权导入与不可静态解析的本地依赖）；前端样式、设计令牌与浮层纪律由 [前端样式与令牌检查](../scripts/checks/web-styles.mjs) 维护（细则见 [前端架构](frontend-architecture.md#33-样式与边界门禁)）。`pnpm run check:server-modules`、`pnpm run check:web-modules` 与 `pnpm run check:web-styles` 可单独执行，`pnpm run check` 与仓库级边界测试也包含上述检查。根 Vite、TypeScript 和构建脚本是共享工具链；业务依赖由各工作区声明。

## 两种运行方式

运行时协作图：实线表示业务调用，虚线表示桌面集成。

```mermaid
flowchart LR
    UI["React 前端<br/>浏览器 / 桌面共用"]
    API["独立 Node 后端<br/>HTTP API + 事件流"]
    APP["应用服务<br/>会话、运行任务、事件订阅"]
    ENGINE["AgentEngine 接口<br/>(EngineRegistry 双轨分发)"]
    PI["内置 Pi 适配器"]
    ACP["外部 ACP 代理<br/>(agy / codex 等)"]
    DESKTOP["Electron<br/>窗口、系统能力、进程管理"]

    UI --> API
    API --> APP
    APP --> ENGINE
    ENGINE --> PI
    ENGINE --> ACP
    DESKTOP -.启动与监管本地服务.-> API
    DESKTOP -.受限原生能力.-> UI
```

| 模式     | 启动与配置                                                                                                                       | 连接与数据                                                                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 独立 Web | [独立入口](../apps/server/src/entry/cli.ts) 读取工作目录的 `.env`                                                                | 回环地址；直接启动默认数据目录 `.data/`，经 `pnpm run dev:web` 启动默认与开发态桌面共用系统应用数据目录 `<appData>/ashore-dev/agent`                     |
| 桌面     | [主进程](../apps/desktop/src/main/backend.ts) 生成令牌，经 IPC 向[子进程](../apps/server/src/entry/desktop-child.ts)发送启动参数 | 随机回环端口；安装版与显式 `--user-data-dir` 落 `userData/agent`，开发态默认隔离至系统应用数据目录 `<appData>/ashore-dev`（后端数据默认落其下 `agent/`） |

桌面在后端就绪后创建界面；子进程不读取工作目录的 `.env`。安装版桌面与独立服务的数据目录分开，不自动同步；本地开发态桌面（未传 `--user-data-dir`）与 `pnpm run dev:web` 默认共用仓库外的系统开发数据目录（支持 `APP_DATA_DIR` 覆盖，并由目录锁防止双写冲突），确保本仓库自身可安全作为项目目录打开。开发与安装版本的配置方式见 [README](../README.md#桌面运行)。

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
| ACP 外部代理配置、附加 `env` 与探测能力缓存                                                                                                | 后端数据目录 `acp/profiles.json`        | 受保护原子文件；读取仅返回脱敏键名与能力摘要                              |

桌面端用设备无关像素（DIP）保存普通窗口的位置和大小，单独记录是否最大化。页面缩放只改变内容的显示比例。首次启动、配置失效或主动重置布局时，窗口在工作区内按默认尺寸居中。已有有效配置优先恢复，显示器变化后超出工作区的部分会移回可见范围。

[窗口尺寸与恢复规则](../apps/desktop/src/main/window-state.ts)统一处理系统缩放产生的取整误差。工作区容不下常规最小尺寸时，只调整受限方向的下限。Windows 首次显示普通窗口后，系统可能再次移动或放大窗口。应用只在启动时短暂检查这次变化，用户开始拖动或调整大小后以用户操作为准。

SQLite 与 JSON 配置文件的版本策略、会话模型绑定、多账号 OAuth 并发与项目工作区工具安全边界详见 [后端与运行时架构](backend-architecture.md#4-数据格式与存储契约) 与 [项目工作区与本机工具安全边界](backend-architecture.md#5-项目工作区与本机工具安全边界)。

## 生命周期与资源所有权

后端在真实引擎启动前初始化进程级网络与代理策略（含桌面 `resolveProxy` IPC 代理与防凭据泄漏的 HTTP 重定向拦截，详见 [后端与运行时架构](backend-architecture.md#3-进程级网络与代理策略)）。

同一数据目录只允许一个服务拥有。在打开 SQLite 和 Pi 资源之前先取得 [目录锁](../apps/server/src/infra/ownership.ts)，避免两个服务同时修改会话或把对方的任务标成中断。

两个后端入口共用 [启动与清理逻辑](../apps/server/src/entry/lifecycle.ts)。

`ModelService.create` 成功返回后接管注入的 `ModelAccounts` 的关闭责任，当前实现为 `ChatGPTProvider`；HTTP 等其他持有者只借用该实例。`ModelService.close()` 保持幂等：重复调用只触发一次账号关闭，所有调用都等待账号关闭及模型在途操作结束。初始化失败时所有权仍归调用方，启动入口负责关闭尚未移交的账号实例；因此清理时选择 `models ?? chatgpt`，不重复关闭。

会话删除先清理引擎上下文，成功后再删除 SQLite 元数据。

### 正常关闭

按顺序执行：

1. 拒绝新业务操作和尚未开始的排队变更，关闭已有及启动中的 OAuth 回调监听器；取消活动任务并作有界等待，取消目录刷新和连接测试并等待已开始的操作结束。
2. 等待不可取消的上下文删除完成，再持久化未完成任务的中断状态。
3. 等待在途凭证刷新保存和已开始的账号退出结束，关闭 ACP 与 MCP 连接池并回收所有本地子进程树，关闭事件订阅、HTTP 连接和 Store。
4. 关闭引擎，在引擎真正停止后释放目录锁。

启动失败时也遵循同一目录锁规则：引擎关闭超过等待时限后，启动错误可以返回，但锁保留至引擎停止。延迟关闭或解锁失败会记录日志。

父进程断开也会触发后端关闭；桌面退出会取消恢复并回收在途子进程。桌面监管在 60 秒后仍会强制终止未退出的后端；被强制终止时不能保证未完成的退出操作成功。

### 故障与恢复

后端就绪后意外退出，桌面以有限次数的退避重启尝试恢复，稳定运行后重置恢复预算。代理在恢复期间返回 `503`，就绪后切换到新地址，不重试原请求。

异常终止后，下次打开 Store 会将遗留活动任务标为 `interrupted`，不会自动重放模型请求。

任务状态与取消的对外语义见 [状态与取消](protocol.md#状态与取消)。

## 当前取舍与未实现范围

| 方面       | 当前选择与范围                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 事件恢复   | 重连使用权威快照与 sequence，不维护增量历史或游标过期窗口；交互细节见 [SSE 协议](protocol.md#sse-事件)                                                                                                                                                                                                                                                                                                        |
| 运行模式   | 尚无桌面远程服务选择或 Worker 执行隔离                                                                                                                                                                                                                                                                                                                                                                        |
| 工具与权限 | Windows 桌面项目会话支持会话级 3 档执行权限（`只读`、默认工作区内自动编辑且删除与命令需确认的 `自动编辑`、带风险二次确认的 `全自动`）；其他桌面平台仅开放只读工作区。桌面项目会话、普通对话与独立 Web 均支持按项目默认或按会话勾选 MCP 服务器（Stdio 与静态 Header Streamable HTTP），并复用工具审批与有界预算机制；可通过 `APP_MCP_DISABLE_STDIO=1` 在独立部署中禁用本地 Stdio MCP。演示模式仅提供普通聊天。 |

## 扩展与维护

- 新增连接协议先扩展纯领域定义，再在 Runtime 内实现协议适配；不向应用暴露 SDK 类型。
- 新增引擎实现 AgentEngine；组合根通过 [EngineRegistry](../apps/server/src/chat/engine-registry.ts) 装配并统一管理执行引擎的关闭顺序。当前 `startServer` 的单引擎 `engine` 注入仍用于演示和测试（关闭模型配置与认证）；对外开放其他真实引擎时仍需同步扩展 HTTP 元信息与会话绑定契约。替换持久化实现从后端 Store 入手。
- 新增原生能力扩展最小桥接契约、preload 和平台适配。
- 新增工具在 Runtime 中实现并经过工具策略授权；工作目录本身不构成权限沙箱。

HTTP 路径、请求、响应和结构约束以 [OpenAPI](../api/openapi.yaml) 为源头。`api/` 只维护与语言无关的规范：入口通过外部 `$ref` 引用按聊天、模型和 ChatGPT 授权拆分的路径与 Schema，公共参数和错误响应集中复用。[公共生成工具](../scripts/codegen/openapi.mjs) 汇总本地引用，供两端的开发期生成器使用。后端生成物位于 `apps/server/src/contracts/generated/`，包括 TypeScript 类型、独立 Ajv 校验器与路由元数据；通过 [contracts 公开入口](../apps/server/src/contracts/index.ts) 供后端模块消费。前端的请求、hooks、Zod Schema 及版本、路径前缀、表单约束分别生成到 `apps/web/src/api/generated/`，不导入后端产物。应用运行时不读取 YAML。

后端从生成元数据注册路径、方法和成功状态码，按需读取正文并通过请求解析器校验和规范化，保留鉴权及状态错误的优先级。`contracts` 提供通用 Schema 校验，模型、认证和聊天模块负责各自的业务规则与响应字段。前端从同一份 OpenAPI 生成 HTTP 类型、Zod 校验及表单元数据，组合处使用生成请求和 Query 缓存。原生桥由 `native-bridge` 独立维护。 [聊天请求解析器](../apps/server/src/http/routes/chat-parsers.ts) · [模型请求解析器](../apps/server/src/http/routes/model-parsers.ts) · [协议维护约定](protocol.md#维护约定)

前端生成产物包含客户端与 Zod Schema，开发期工具不进入运行时依赖。统一 Fetch 传输层处理平台地址、错误、取消与 204，并执行生成 Schema；不保留旧 request 或逐 DTO 适配器。生成流程及产物同步门禁见 [客户端说明](api-client-generation.md)。后端和领域包不依赖前端产物。
