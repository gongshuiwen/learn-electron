# 后端与运行时架构

本文档说明 Ashore 后端服务（`apps/server`）、执行运行时（`packages/agent-runtime`）与 ChatGPT 认证包（`packages/chatgpt-auth`）的模块边界、并发与凭据模型、网络代理策略、数据契约及本机工作区工具安全边界，面向后端与运行时开发及安全评审。

- 系统全局协作、两种运行方式、数据归属与关闭生命周期见 [整体架构](architecture.md)
- 前端工程与状态架构见 [前端架构](frontend-architecture.md)
- HTTP 接口、幂等提交与 SSE 协议见 [前后端协议](protocol.md)

## 1. 后端模块分层与单向依赖

`apps/server/src/` 按业务能力与传输职责组织，根目录只保留对外装配薄入口 [server.ts](../apps/server/src/server.ts)，进程与组合根代码收拢在 `entry/`（`bootstrap.ts`、`lifecycle.ts`、`cli.ts`、`desktop-child.ts`）。所有已登记模块的跨模块引用必须经过各自的 `index.ts` 公开入口；模块内部可按职责划分私有子目录（如 `http/routes/`、`chat/store/`、`contracts/generated/`）并内部直引。

```mermaid
flowchart TB
  Entry["entry / server (组合根与进程入口)"] --> Http["http (Fastify / SSE / 鉴权)"]
  Entry --> Chat["chat (会话 / 任务 / Store)"]
  Entry --> Workspace["workspace (工作区只读浏览与 Git)"]
  Entry --> Models["models (连接配置 / 默认选择)"]
  Entry --> Mcp["mcp (MCP 配置与互斥编排)"]
  Entry --> Acp["acp (ACP 代理配置与探测)"]
  Entry --> Provider["providers/chatgpt (账号适配与目录)"]
  Http --> Chat
  Http --> Workspace
  Http --> Models
  Http --> Mcp
  Http --> Acp
  Http --> Provider
  Chat --> Models
  Provider --> Models
  Http --> Contracts["contracts (OpenAPI 生成校验)"]
  Chat --> Contracts
  Workspace --> Contracts
  Models --> Contracts
  Mcp --> Contracts
  Acp --> Contracts
  Provider --> Contracts
  Entry --> Infra["infra (原子文件 / 目录锁)"]
  Http --> Infra
  Chat --> Infra
  Workspace --> Infra
  Models --> Infra
  Mcp --> Infra
  Acp --> Infra
  Provider --> Infra
```

| 后端模块            | 职责                                                   | 允许依赖的后端模块                                                                     |
| ------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `entry` / `server`  | 组合根装配、回调注入、启动入口、IPC 与进程生命周期     | `http`、`chat`、`workspace`、`models`、`mcp`、`acp`、`providers/chatgpt`、`infra`      |
| `http`              | HTTP/SSE、鉴权、按域拆分的路由与输入解析、统一错误映射 | `chat`、`workspace`、`models`、`mcp`、`acp`、`providers/chatgpt`、`infra`、`contracts` |
| `chat`              | 会话、项目、任务执行与审批、事件订阅、SQLite Store     | `models`、`infra`、`contracts`                                                         |
| `workspace`         | 项目工作区只读目录树、文本文件、全文检索与白名单 Git   | `infra`、`contracts`                                                                   |
| `mcp`               | MCP 服务器配置存储、脱敏投影、排他互斥与连接测试编排   | `infra`、`contracts`                                                                   |
| `acp`               | ACP 外部代理配置、脱敏视图与连接探测                   | `infra`、`contracts`                                                                   |
| `providers/chatgpt` | ChatGPT 应用适配、模型目录筛选与凭据文件存储           | `models`、`infra`、`contracts`                                                         |
| `models`            | 连接配置、适配器目录、默认选择、模型解析与账号能力端口 | `infra`、`contracts`                                                                   |
| `contracts`         | OpenAPI 生成类型、Ajv 校验器、路由元数据与通用校验     | 无                                                                                     |
| `infra`             | 纯技术基础设施：受保护原子文件、数据目录锁与有界等待   | 无                                                                                     |

- **端口解耦与组合注入**：`models` 定义 `ModelAccounts` 端口由 `providers/chatgpt` 实现；`chat` 定义 `McpToolProvider` 与 `AcpAgentProvider` 端口分别由 `mcp` 与 `acp` 实现；`workspace` 定义 `ProjectWorkspaceResolver` 端口由 `chat` 提供项目目录授权解析；组合根 [bootstrap.ts](../apps/server/src/entry/bootstrap.ts) 注入具体实例、双轨引擎（`'pi'` 与 `'acp'`）及跨模块回调（忙碌查询、退出取消任务、删除 MCP/ACP 清理项目与会话引用、连接测试执行器）。基础设施不依赖业务模块，业务模块不反向依赖 `entry`。
- **领域错误归属**：[ChatError](../apps/server/src/chat/errors.ts) 属 `chat`，[WorkspaceServiceError](../apps/server/src/workspace/errors.ts) 属 `workspace`，[ModelServiceError](../apps/server/src/models/errors.ts) 属 `models` 并供账号适配器共用，[McpServiceError](../apps/server/src/mcp/errors.ts) 属 `mcp`，[AcpServiceError](../apps/server/src/acp/errors.ts) 属 `acp`，[HttpError](../apps/server/src/http/errors.ts) 仅用于 HTTP 内部，`infra` 不承载业务错误码；模型执行错误 `ModelError` 与 ACP 运行时错误 `AcpRuntimeError` 由 [Agent Runtime 入口](../packages/agent-runtime/src/index.ts) 提供。HTTP 状态码映射统一收口在 HTTP 层。
- **静态边界守卫**：上述方向、公开入口与循环引用（含聚合模块环、类型环与动态导入环）由 [后端模块检查](../scripts/checks/server-modules.mjs) 自动验证（`pnpm run check:server-modules`）。新增模块或供应商目录须显式登记依赖规则。

### 核心组件职责

- **[HTTP 层](../apps/server/src/http/index.ts)**：基于 Fastify 注册按域拆分的[会话](../apps/server/src/http/routes/chat.ts)、[工作区只读](../apps/server/src/http/routes/workspace.ts)、[模型](../apps/server/src/http/routes/models.ts)、[ChatGPT 授权](../apps/server/src/http/routes/chatgpt.ts)、[MCP](../apps/server/src/http/routes/mcp.ts)与[ACP](../apps/server/src/http/routes/acp.ts)路由，统一校验 Host、Origin、Bearer 与预检。为保持无正文接口、鉴权及可用性错误的优先级，实例禁用框架自动正文解析；所有路由须按需读取正文并执行生成 Schema 校验与输入规范化。
- **[WorkspaceService](../apps/server/src/workspace/workspace-service.ts)**：为前端工作台提供单层目录树、只读文本文件、结构化全文检索与白名单只读 Git 查询；每次请求经 `ProjectWorkspaceResolver` 复核项目与目录授权，并将 HTTP 客户端断开信号透传给底层扫描与 Git 子进程。
- **[SSE 传输](../apps/server/src/http/events.ts)**：将任务快照与事件写入原生响应流，处理心跳、慢消费者断开与订阅清理。
- **[ChatService](../apps/server/src/chat/chat-service.ts)**：处理会话与项目操作、幂等提交、取消、同轮直接插话与订阅，经 [EngineRegistry](../apps/server/src/chat/engine-registry.ts) 按会话 `agentId` 解析内置 `'pi'` 或外部 `'acp'` 引擎，并由 [session-view.ts](../apps/server/src/chat/session-view.ts) 统一组装 `SessionView` 与处理会话级选项更新；运行执行、并发工具步骤、多审批槽位、同轮直接插话（立即中止在途命令并开启新轮次）、命令实时尾行转发及终态重试由 [RunExecutor](../apps/server/src/chat/run-executor.ts) 承载（不耦合 ACP 配置服务），观察者分发由 [RunSubscriptions](../apps/server/src/chat/run-subscriptions.ts) 管理，SQLite 事务与恢复由 [Store](../apps/server/src/chat/store/index.ts)（拆分 `schema.ts`、`mappers.ts`、`projects.ts`、`conversations.ts`、`runs.ts`）执行。
- **[ModelService](../apps/server/src/models/model-service.ts)**：管理端点实例、独立持久化解码与默认模型选择，统一列出端点与 ChatGPT 账号；通过 `CredentialResolver` 按实例隔离解析请求凭据。
- **[McpService](../apps/server/src/mcp/mcp-service.ts)**：管理 Stdio 与静态自定义 Header 的 Streamable HTTP 配置、受保护存储、脱敏视图与工具缓存，通过 Runtime 的 [McpManager](../packages/agent-runtime/src/mcp/manager.ts) 复用长驻连接池，并仅在内存中向 `chat` 提供 `resolveAcpMcpSpecs` 以支持 ACP 会话 MCP 透传（不记录凭据日志）；启动与 `GET /mcp-servers` 不连接远端或拉起子进程。
- **[AcpService](../apps/server/src/acp/acp-service.ts)**：管理外部 ACP 代理配置、受保护存储、能力与 `configOptions` 缓存及脱敏视图，向 `chat` 仅暴露纯只读静态端口（`AcpAgentProvider`），并通过 `createAcpManager({ onProfileConfigOptions })` 回调自动同步热会话上报的新配置项；显式测试连接时会做 best-effort `session/new` 探测以缓存可用能力（含 `supportsMcpHttp`）与配置选项，删除代理时自动清理项目的 `defaultAgentId` 引用。桌面模式默认启用（可通过 `APP_ACP_DISABLE=1` 关闭），独立非桌面模式默认关闭。
- **[ChatGPTAuth](../packages/chatgpt-auth/src/service.ts)**：按账户 ID 管理 OAuth/OIDC 授权（[oauth.ts](../packages/chatgpt-auth/src/oauth.ts) 执行 JWKS 验签与 issuer/audience/有效期/nonce 校验）、令牌刷新、目录缓存与退出；[后端适配器](../apps/server/src/providers/chatgpt/provider.ts)负责模型目录筛选与运行态协调，[storage.ts](../apps/server/src/providers/chatgpt/storage.ts)处理受保护原子存储。

## 2. Agent Runtime、模型绑定与认证并发

### 2.1 Runtime 分层与 Pi 隔离

`packages/agent-runtime/src/` 按 `contracts`（[引擎契约](../packages/agent-runtime/src/contracts/engine.ts)、[模型契约](../packages/agent-runtime/src/contracts/model.ts)、[MCP 契约](../packages/agent-runtime/src/contracts/mcp.ts)与[ACP 契约](../packages/agent-runtime/src/contracts/acp.ts)）、`process`（底层叶子层：跨平台子进程环境变量白名单隔离、Windows `.cmd` Node shim 无 shell 启动解析与进程树回收）、`diff`（零外部依赖的有界统一补丁生成叶子层，由 `workspace` 与 `acp` 共用）、`protocols`（[静态协议表](../packages/agent-runtime/src/protocols/index.ts)）、`workspace`（零 Pi 依赖的工作区安全边界与 `win32/` 底层文件操作）、`mcp`（长驻连接池与 Stdio/HTTP 传输适配）、`acp`（四层收口：NDJSON `transport` → `PooledAcpConnection` → `AcpSession` → `AcpEngine`）和 `pi`（[Pi 模型适配](../packages/agent-runtime/src/pi/models.ts)、工作区与 MCP 工具适配）单向分层；根目录仅保留 `index.ts`、`network.ts` 与 `mock-engine.ts`。

- **执行契约解耦**：[AgentEngine](../packages/agent-runtime/src/contracts/engine.ts) 提供能力声明、执行、可选的会话配置读写（`getSessionOptions` / `setSessionOption`）、上下文删除与关闭能力，不暴露 Pi 或外部代理协议细节给上层应用。内置 Pi 与外部 ACP 代理统一经 `onDelta` / `onThinkingDelta` / `onProcessNote` / `onToolEvent` / `requestApproval` 与 `AbortSignal` 驱动服务端 `ToolStep` 状态机（内置 Pi 另通过 `onSessionControl` 暴露同轮转向控制与在途命令中止）。
- **双轨隔离与轻量 MCP 透传**：Pi 使用应用专属工作目录、设置、内存凭据存储与原生会话目录，不读取环境密钥或用户全局 Pi 配置；ACP 外部代理按项目工作区与配置隔离连接池，透传基础用户目录/代理变量以复用本机 CLI 登录态，同时隔离宿主机 `APP_API_TOKEN` 与模型密钥。`acp` 子模块严守零 Pi/工作区实现依赖边界，共用 `diff/` 生成有界统一补丁，在 `AcpSession` 内完成单会话状态托管、标准 `configOptions`（兼容旧版 `modes`/`models` 回退）与多选审批 `optionId` 透传；根据 `initialize.agentCapabilities.mcpCapabilities` 在 `session/new` 与 `session/load` 中透传兼容的 ACP v1 `mcpServers`（Stdio 默认透传，HTTP 仅在代理声明支持时透传），并在热会话 MCP 选择变化时经 `session/load` 重建上下文，同时结合 `externalSessionId` 与持久化 `session_options` 自动恢复上下文与配置。

### 2.2 会话模型绑定与实例并发

- **首次绑定不可漂移**：会话创建时记录显式选择或当前默认选择；发送前在事务内校验前端展示目标与会话选择一致，首次运行后将具体实例与模型永久绑定到该会话。后续修改默认模型不影响既有会话；每次调用捕获实例 ID、配置版本与模型快照，不同实例即使品牌、名称或地址相同也不共享身份。
- **按实例并行、按文件串行**：更新与生成冲突按实例隔离检查，不同实例可在不同会话并行；模型发现与连接测试的远端请求不阻塞配置写入队列，但单个实例的发现到提交全过程互斥合并。整份配置文件的写入统一走单队列原子落盘，先持久化再发布。
- **失败与删除边界**：删除 ChatGPT 实例先清默认选择再移除账号，任一步失败均可重试；删除实例或凭据失效后相关目标标为不可用，绝不静默回退到其他实例。启动、元数据和缓存读取均不主动请求远端。

### 2.3 ChatGPT 多账号 OAuth 与令牌轮换

- **独立 OAuth 生命周期**：ChatGPT 模式包装 Pi 的 `openai` provider 并禁用环境密钥解析，每次请求经通用连接解析器从认证包获取有效令牌。由于应用需要多账号隔离、重授权身份核对与独立生命周期，因此维护自有 OAuth 流与存储，不读取 Pi 全局登录；可用模型取账号授权目录与 Pi 本地目录的交集。
- **回环回调与并发串行**：登录使用独立临时回环监听器，不豁免业务 API 鉴权，授权码仅由后端接收。令牌刷新、授权回调与退出按账号串行，互不阻塞其他账号；调用取消只中止等待，**已开始的令牌轮换必须落盘**（写盘失败时保留内存新令牌并优先重试保存，避免复用已作废的 refresh token）。
- **退出与关闭协同**：退出仅阻止该账号新调用、取消绑定它的活动任务并撤销最新令牌；服务关闭须等待已开始的退出流程结束后再释放目录锁。新实例先落盘稳定 ID，重新授权复用注册并校验身份，同一时间只允许一个待完成登录尝试。

## 3. 进程级网络与代理策略

后端在真实引擎启动前显式调用 [configureRuntimeNetwork](../packages/agent-runtime/src/network.ts) 初始化进程级网络策略，Pi 适配层在 SDK 导入后再次重装同一策略，防止 SDK 依赖覆盖 Node 全局 dispatcher 或丢失桌面代理回调：

- **代理优先级**：显式设置 `HTTP_PROXY` / `HTTPS_PROXY` 时优先使用 Undici `EnvHttpProxyAgent`（配合 `NO_PROXY` 保持回环直连）；未设置环境变量时，桌面后端经子进程 IPC 向 Electron 主进程请求 `session.defaultSession.resolveProxy(origin)`（仅传来源地址、不暴露路径与查询参数，按来源短缓存并复用 `ProxyAgent` 连接池，支持 HTTP/HTTPS/SOCKS5 与 PAC，回环默认直连），独立 Web 后端直接连接。
- **重定向防护**：OAuth 令牌交换、目录发现、JWKS 与模型请求共用该网络策略，外层使用 Undici dispatcher 拦截器在跟随前拒绝 `301/302/303/307/308` 重定向，覆盖不能注入 fetch 的 SDK，防止 API Key 与自定义凭据头跨地址转发；不修改全局 `fetch`，也不将传输策略渗入领域包。

## 4. 数据格式与存储契约

- **SQLite 版本迁移**：Store 通过 `PRAGMA user_version` 校验结构版本。空库按当前版本初始化，v4 起的历史会话库在单事务内顺次升级；非空的无版本库、v1–v3 及高于当前版本的库在打开时一律拒绝且不改写原文件。具体表结构、索引与版本升级明细以 [schema.ts](../apps/server/src/chat/store/schema.ts) 为权威源。
- **JSON 配置文件契约**：`models/connections.json`、`chatgpt/connections.json`、`mcp/servers.json` 与 `acp/profiles.json` 各自携带独立版本号，采用权限受保护的原子文件写入（Windows 当前用户 ACL / 其他平台所有者权限）。不自动读取或迁移不兼容旧文件，也不导入历史 `.env` 模型配置；旧文件不自动删除。
- **上下文与演示隔离**：当前格式的会话重启后保留原模型绑定与 Pi 原生上下文；演示会话没有真实模型绑定，只允许查看历史，不能切到真实引擎继续发送。

## 5. 项目工作区与本机工具安全边界

### 5.1 项目登记与生命周期

- Electron 主进程校验调用方并呼出系统目录选择器，后端子进程通过私有 IPC 预检路径并查重，用户确认后按规范绝对路径去重写入 SQLite；预检与每次运行前均会校验目录存在、非系统根/主目录/符号链接，且**不得与应用自身的 `dataDir` 或桌面 `userData` 目录相互包含或重叠**。
- 一个项目可关联多条独立会话，删除会话保留项目；移除项目时级联删除应用内全部会话记录、Pi 原生上下文及对应前端草稿，**绝不触碰或删除本机目录中的任何文件**（目录失效时仍可查看历史、编辑元数据或移除项目）。后端在新建项目会话和每次新运行前复核目录状态。

### 5.2 只读工作区工具与执行预算

- Pi 通过受限只读工具（`list_files`、`find_files`、`search_text`、`read_file`）按工作区相对路径访问用户自行管理的本机目录，拒绝路径越界、符号链接/重解析点、跨设备路径与多硬链接文件。
- **敏感黑名单**：允许访问常规工程点配置（如 `.github/`、`.gitignore`、`.oxlintrc.json`、`.env.example`），同时硬性拒绝版本库目录（`.git`/`.svn`/`.hg`）、凭据与云配置目录（`.ssh`/`.aws`/`.gnupg`/`.kube`/`.docker`）、依赖目录（`node_modules`）、包管理器凭据文件（`.npmrc`/`.yarnrc`/`.pypirc`/`.netrc`）、除显式模板名外的全部 `.env*` 文件及常见私钥文件；搜索工具默认跳过构建/缓存目录与根 `.gitignore` 规则。工作台只读浏览接口（[browse.ts](../packages/agent-runtime/src/workspace/browse.ts)）复用同一安全边界，在目录树中对受限路径返回锁定标记并在读文件/检索接口中拒绝访问。
- **工作台白名单只读 Git（[git.ts](../packages/agent-runtime/src/workspace/git.ts)）**：不直接读取 `.git/` 目录，仅通过固定白名单只读 `git` 子命令（`rev-parse`、`status --porcelain=v1 -z -b`、`diff`）获取分支、变更状态与有界 Diff；无 shell 启动、关闭交互提示与可选锁（`GIT_TERMINAL_PROMPT=0`、`GIT_OPTIONAL_LOCKS=0`）、沿用进程环境变量白名单隔离与有界超时进程树回收，并对输出路径二次执行工作区安全校验；非 Git 目录或本机未安装 Git 时温和返回 `available: false` 降级。
- **并发与看门狗**：工作区只读工具与免审批只读 MCP 工具支持单轮有界并发；写入、删除、命令及需审批工具强制串行（同一轮混入串行工具时整批串行）。每次任务受总工具调用预算与空闲看门狗保护（模型输出或工具推进时刷新计时，工具执行中或等待人工审批时暂停计时）。文件读取、搜索扫描与输出预览均受有界截断保护，具体限额以 `packages/agent-runtime/src/workspace/` 与 [RunExecutor](../apps/server/src/chat/run-executor.ts) 源码为准。

### 5.3 Windows 桌面写入与删除审批

- **`edit_file`**：在已有 UTF-8 文件中精确匹配不重叠文本，保留原 BOM 与 LF/CRLF 换行；候选字节、原文件身份与摘要暂存于当前后端进程内存，超长 Diff 预览安全截断并标记 `diffTruncated`。批准后同一文件串行应用，再次核对路径、文件身份与内容摘要，经系统 PowerShell 调用 `File.Replace` 替换（同目录临时文件继承目标 ACL，结果待核对时保留备份）；外部改动报冲突。
- **`create_file`**：提议创建受限大小的 UTF-8 文件，缺失父目录按安全路径校验收集并在审批预览中显式列出；批准后串行复核最深已存在祖先目录身份、确认无重解析点后逐级建目录，并通过同目录临时文件 `File.Move` 原子发布，目标已存在时报冲突。
- **`delete_file`**：为已有 UTF-8 文件生成删除预览；批准后复核工作区路径，在同一 Windows 文件句柄上核对文件 ID 与原始字节摘要后再标记删除，文件变化或消失时报冲突。

### 5.4 Windows 本机命令执行（`run_command`）

- 从已校验的工作区目录（默认根目录）启动本机 `.exe`、`.cmd` 或 `.bat`。对 `.cmd`/`.bat` 优先识别标准 Node/包管理器 shim（如 `npm`、`pnpm`、`node_modules/.bin/*`），直接解析至本机 `node.exe` 或底层 `.exe` 无 shell 启动，并同时绑定复核 shim、入口脚本与运行时元数据；非标准批处理脚本严格拒绝含 shell 元字符的参数后再经 `cmd.exe /d /s /c` 受控启动。
- **审批绑定与环境隔离**：审批同时绑定解析后的程序路径、启动方式（`via`）、逐项参数与相对工作目录，批准后再次复核。子进程关闭标准输入，仅按白名单透传基础系统与工具链定位环境变量，隔离真实 API Key 与服务令牌，并以当前 Windows 用户权限运行。
- **超时、实时尾行与进程树回收**：命令受有界超时与合并输出截断保护（超限时保留头尾错误摘要），执行期间按节流间隔上报受限长度的输出尾行供界面即时查看；主动停止、超时或收到同轮直接插话后，若主进程仍在运行则经系统 `taskkill` 回收整棵进程树（后者仅中止当前命令并切入新轮次而不中断外层任务），无法确认回收时标记「命令结果待核对」。所有工具步骤、预览与有界输出随回复持久化至 SQLite 并进入 Pi 会话上下文。
