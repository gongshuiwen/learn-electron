# 前后端协议

本文记录当前 `/api/v1` 的交互语义。路径、方法、请求、响应、鉴权和数据结构以 [OpenAPI](../api/openapi.yaml) 为源头；[后端契约模块](../apps/server/src/contracts/index.ts) 提供生成类型与通用校验，HTTP 模块负责输入解析及规范化，前端通过生成的 Zod Schema 校验 HTTP 响应与 SSE。HTTP 行为见 [HTTP 层](../apps/server/src/http/index.ts)，任务语义见 [ChatService](../apps/server/src/chat/chat-service.ts)。

## 通用约定

- 客户端先读取 `GET /api/v1/meta`，检查 `apiVersion === API_VERSION`，再使用 `configured`、`model` 和 `capabilities` 展示模型状态。当前 `API_VERSION` 为 `1`。`configured` 由本地模型与凭据配置决定；远端鉴权、额度和网络问题在执行时报告。
- `/meta` 描述默认内置模型。会话快照统一返回 `session: SessionView`（含代理标识 `agent`、就绪态 `ready`、能力集 `capabilities` 与可选会话配置项 `options`）作为前端权威状态源；`model` 仅在内置 Pi 会话中返回，外部 ACP 会话省略 `model`。两者中的模型状态均提供 `selection`、具体 `target`、`configured`、可选的图片输入能力 `supportsImages`、可选的思考等级列表 `thinkingLevels` 和不可用原因 `reason`。
- ChatGPT 模式额外返回 `authMode: "chatgpt"`。登录、连接与模型更新后重新读取 `/meta`；该接口不触发远端调用。未登录、缺少计划权限、未选可用模型或连接更新中时 `configured=false`。
- `capabilities` 声明工作区工具（`tools`、`editFiles`、`runCommands`）、MCP 能力（`mcp`、`mcpStdio`）与外部 ACP 代理能力（`acp`），尚未实现版本范围或完整能力协商，不保证跨版本旧客户端兼容。
- 后端仅监听回环地址，校验精确的 Host、Origin 白名单与 `Authorization: Bearer <token>`。通过 Host/Origin 检查的 `OPTIONS` 预检返回 `204`，无需 Bearer。
- Web 的代理、Electron 的主进程代理负责注入 Bearer，renderer 无需保存服务令牌；模型凭据仅在配置提交时传入，读取接口不回显。直接调用后端的其他客户端自行携带 Bearer。
- 写入消息和更新会话使用 `Content-Type: application/json`。携带附件的新消息正文上限为 6 MiB，其他 JSON 请求正文上限为 160 KiB。普通响应使用 JSON，`204` 返回空正文。
- 后端通过生成 Schema 和 HTTP 请求解析器校验消息提交和会话更新参数；前端使用同一份 OpenAPI 生成的 Zod Schema 校验 HTTP 响应与 SSE，另外保留版本、标识与跨字段约束。JSON 或响应形状不兼容时报告协议错误。
- 已知类型的额外字段可被当前解析接受，保留或剔除行为不作协议保证。未知事件类型按协议错误处理，恢复行为见 [重连恢复](#重连恢复)。

本地服务令牌不是多用户账户系统。生产 Web 部署见 [构建与交付](build-and-delivery.md#独立-web-部署)。

## HTTP 接口

完整接口定义见 [OpenAPI 的 paths 和 components](../api/openapi.yaml)，以下只说明交互语义。路径省略 `/api/v1`。

### 模型供应商与默认选择

OpenAPI 定义 HTTP 数据结构及凭据头约束，后端 `models` 提供连接配置和模型引用的规范化。供应商品牌 `vendor`、实例 `id` 与接口协议相互独立，同品牌、同地址可以有多个实例，各自保存凭据和模型目录。 [模型请求解析器](../apps/server/src/http/routes/model-parsers.ts) · [连接配置](../apps/server/src/models/connections.ts)

`ModelRef` 直接指定供应商实例和模型：

```json
{ "instanceId": "实例", "modelId": "模型" }
```

`ProvidersState` 返回 `instances`、`defaultSelection: ModelRef | null` 和 `chatgpt: { enabled, pendingLogin? }`。实例以 `kind` 区分端点与 ChatGPT 账号；保存、登录、目录与测试均不修改默认选择，只有 `PUT /model` 显式设置新会话的默认值。

端点配置包含 `vendor`、名称、协议、基地址、认证方式、模型元数据（含可选 `supportsImages`、`thinkingLevels`）与兼容选项，读取时另有稳定 ID 和配置版本。现有适配器支持 `openai-chat`、`openai-responses`、`anthropic-messages`、`google-generative`；前端根据适配器描述显示协议和认证选项。兼容这些协议的供应商可直接配置，其他协议需实现适配器。OpenAI 兼容协议支持无需认证与自定义请求头。模型最多 200 个，ID 可手填；最大输出不超过上下文。兼容选项只适用于 Chat Completions（含 `thinkingFormat`、`supportsReasoningEffort`），未知选项拒绝。

写入时 `apiKey` 缺省保留、字符串替换、`null` 清除；`headers` 缺省保留、对象替换、`{}` 清除。值按字面量处理，不插值环境变量或执行命令。读取只返回 `hasCredential`、`hasHeaders`，不返回原始密钥和请求头。端点发现保留手填模型并合并目录，失败保留原配置。无目录接口时可手填接入。

配置先持久化再发布，不要求重启。更换端点协议或地址返回 `409 connection_identity_changed`，须新建实例。更新、删除、测试、刷新和重新授权按实例排他；该实例有活动任务时返回 `409 connection_busy`，其他实例仍可生成。默认选择可在生成期间修改，已绑定会话不受影响。删除实例会清空引用它的默认选择，不自动选择替代模型；已有会话保留绑定并显示不可用。ChatGPT 实例需先退出或取消登录后才能移除。

删除 ChatGPT 实例时先保存模型配置、再删除账号记录。任何一步失败均可重试；如果第二步失败，默认选择可能已清空，但账号记录仍保留。

测试发送独立简短请求，不创建会话或改变原生上下文；测试和端点目录刷新最长 15 秒，服务关闭时取消。ChatGPT 测试发现认证失效或计划权限不足时，只更新该账号的授权状态。模型生成与测试保留脱敏分类错误码 `auth_required`、`quota_exceeded`、`model_unavailable`、`provider_failed`，不回显上游正文。模型传输拒绝 301/302/303/307/308 重定向，避免转发凭据。旧 `/providers`、`/connections` 和 `/auth/chatgpt/*` 不再提供。

### 实例授权

登录 DTO 由 OpenAPI 生成；后端通过内部契约模块复用登录与退出类型，通过 [认证存储适配](../apps/server/src/providers/chatgpt/storage.ts) 校验模型目录缓存，前端通过生成的 Zod Schema 校验登录和账号响应。先通过 `POST /model-providers { "kind": "chatgpt" }` 创建实例，再按其 ID 登录或重新授权。

真实引擎开放 ChatGPT 登录；mock 的供应商列表返回 `chatgpt.enabled=false`，配置操作返回 `409 engine_disabled`。多个 ChatGPT 实例可在不同会话同时使用，凭据与失败状态按实例隔离。重新授权复用该实例的注册并校验身份一致；需要其他账号时新建实例。

授权只保存凭据，成功、取消、失败、超时或迟到结果都不改变默认选择。进行中的授权只阻止该实例的新调用。登录结果 `completed` 返回 `instanceId`，客户端可随后通过 `PUT /model` 选用；选择保存失败不丢弃已保存凭据。登录进度为 `pending`、`completed`、`cancelled`、`expired`、`failed`，不含 token。首期每次一个登录尝试，十五分钟超时，退出进程时取消；进行中的尝试经 `GET /model-providers` 的 `chatgpt.pendingLogin` 恢复，终态保留到下次尝试。

重启或新尝试替换旧尝试后，查询、取消可能返回 `404 login_not_found`。客户端停止旧轮询并刷新实例和模型状态，无需重载页面；临时错误保留进度并重试。账号状态有 `signed_out`、`connected`、`reauth_required`、`authorizing` 和 `busy`，后两者表示该实例暂不可用；`planUsage` 表示实际授予的计划权限。账号显示名包含实例标识，即使使用相同邮箱也可区分。目录为账号权限与执行适配器支持范围的交集；GET 只读缓存，显式刷新才访问上游。

退出先阻止指定实例的新调用，只取消绑定该实例的活动任务，再等待在途刷新、撤销最新远程令牌并清除本地令牌。退出进行中，同实例重新授权返回 `409 connection_busy`；其他实例仍可申请授权，其任务不受影响。历史、注册信息、默认选择和会话绑定保留，退出完成后可重新授权同一实例。`revoked=false` 表示本地退出已完成，远程撤销未确认。

正常关闭开始后拒绝尚未开始的排队登录；若回调监听器正在启动，先回收监听器再结束登录请求，不发布新的待完成尝试。已开始的令牌轮换仍等待落盘，避免丢失已签发的替换令牌。已开始的账号退出在停止任务、远程撤销和本地保存期间均会被关闭流程等待，成功或失败后才释放数据目录。桌面宿主仍有 60 秒强制终止兜底，强制终止时无法保证退出操作完成。

### MCP 工具服务器

真实引擎（桌面与独立 Web）均开放 `/mcp-servers` 配置管理；演示引擎的 `GET /mcp-servers` 返回 `{ enabled: false, stdioEnabled: false, servers: [] }`，其余写入、测试与重连操作返回 `409 engine_disabled`。当服务设置了 `APP_MCP_DISABLE_STDIO=1` 时，`capabilities.mcpStdio` 与 `McpServersState.stdioEnabled` 为 `false`，创建、更新、测试或重连 `stdio` 类型服务器返回 `409 mcp_stdio_disabled`。

`GET /mcp-servers` 只读本地脱敏配置、实时连接状态与最近缓存的工具摘要，不触发远端 HTTP 请求或拉起本地子进程。`POST /mcp-servers` 与 `PATCH /mcp-servers/{id}` 接收 `SaveMcpServerRequest`，支持 `stdio`（`command`、`args`、可选 `cwd` 与 `env`）和 `http`（Streamable HTTP `url` 与静态自定义 `headers`），以及 `enabled`、`timeoutSeconds`（1–300，默认 60）、`approvalPolicy`（`always` / `read_only_auto` / `auto`，默认 `always`）和 `disabledTools`。写入时 `env` 与 `headers` 缺省保留已有值、对象替换、`{}` 清空，值按字面量保存且不插值宿主机环境；读取仅返回 `hasEnv`/`envKeys` 或 `hasHeaders`/`headerNames`。HTTP 地址拒绝内嵌凭据、非法协议及指向后端自身回环监听端口的地址（防 SSRF），并沿用进程级网络代理与禁止 3xx 重定向策略；Stdio 子进程强制 `inheritEnv: false`，仅透传跨平台基础系统/工具链白名单变量与显式配置的 `env`。

更新、删除或重连正在被活动任务使用的 MCP 服务器返回 `409 mcp_server_busy`。删除成功后同步断开长驻连接并清理所有项目和会话中的该服务器勾选引用（历史任务的 `Run.mcpServerIds` 保留供审计）。`POST /mcp-servers/{id}/test` 与 `POST /mcp-servers/{id}/reconnect` 显式建立或重建连接并刷新缓存工具目录（单次测试超时 15 秒，连接失败返回 `502 mcp_connection_failed` 并在状态中记录脱敏错误信息）。

### ACP 外部代理

桌面真实引擎模式默认开放 `/acp-agents` 配置管理（设置 `APP_ACP_DISABLE=1` 关闭；独立非桌面模式与演示模式默认关闭，写入与探测返回 `409 acp_disabled` 或 `409 engine_disabled`）。`GET /acp-agents` 只读本地脱敏配置、缓存能力（含 `supportsLoadSession`、`supportsImages`、`supportsMcpHttp` 与 `configOptions`）与连接态，不拉起子进程；`POST /acp-agents` 与 `PATCH /acp-agents/{id}` 保存 `name`、`preset`、`command`、`args`、可选 `env`（缺省保留、`{}` 清空，读出仅返回 `hasEnv`/`envKeys`）和 `timeoutMs`。`POST /acp-agents/{id}/test` 显式执行 ACP `initialize` 握手并缓存代理名称、能力与预探测配置项；正在被活动任务使用的配置更新、删除或探测返回 `409 acp_profile_busy`，外部代理运行时通信错误映射为 HTTP `502`。

会话、项目与任务统一采用命名空间代理标识 `AgentId`（`builtin:pi` 或 `acp:<profileId>`，省略时视为 `builtin:pi`）。通过 `POST /conversations` 或 `POST /runs` 传入 `agentId: "acp:<profileId>"` 可创建外部 ACP 代理会话：必须同时绑定已授权项目 `projectId`，且不可与内置模型 `selection`/`expectedTarget` 混用；ACP 会话不支持 `PUT /conversations/{id}/model` 或 `POST /runs/{id}/regenerate`。首次运行经 `session/new` 绑定并持久化 `Conversation.externalSessionId`；若代理声明支持 `loadSession`，服务重启、连接回收或透传 MCP 选择变化时自动经 `session/load` 恢复上下文。ACP 会话支持直接勾选 Ashore 中已配置的 `mcpServerIds` 透传给外部代理：服务端在内存中按 `initialize.agentCapabilities.mcpCapabilities`（Stdio 默认支持，HTTP 仅在代理显式声明支持时传入）组装 ACP v1 `mcpServers`，绝不向前端或日志暴露凭据；MCP 的逐工具禁用开关仅作用于内置 Pi。ACP 代理通过 `session/request_permission` 上报的审批统一映射为 `tool: "acp_tool"` 步骤（携带 `approval: {id, acp, options?, diff?}`），复用 `POST /runs/{id}/approval` 决定接口并在 `full_auto` 模式下自动放行。

### 项目工作区只读浏览与 Git

工作台通过 5 个 `GET` 端点只读访问已登记项目的工作区（相对路径均经 Query 参数传递，继承 Bearer、Host 与 Origin 校验；响应数据结构与参数约束见 [workspace.yaml](../api/paths/workspace.yaml)）：

- `GET /projects/{id}/workspace/tree?path=...`：读取单层目录，受工作区安全边界保护并在条目中标记敏感锁定项（`locked`）；
- `GET /projects/{id}/workspace/file?path=...`：读取单个 UTF-8 文本文件（含推断语言、行数、换行类型、二进制或有界截断标记），拒绝敏感黑名单与越界路径；
- `GET /projects/{id}/workspace/search?q=...&path=...&caseSensitive=...`：执行受限全文检索，返回结构化命中行与起止列偏移；
- `GET /projects/{id}/workspace/git/status` 与 `GET /projects/{id}/workspace/git/diff?path=...&scope=unstaged|staged`：通过白名单只读 `git` 子命令读取分支、未提交文件列表与单文件有界 Diff（支持未跟踪文件合成纯新增补丁），非 Git 仓库或缺少 Git 时返回 `available: false`。

错误映射：路径非法或命中敏感黑名单返回 `400 workspace_path_invalid`，文件或项目不存在返回 `404 workspace_file_not_found` / `404 project_not_found`，文件超出单文件硬上限返回 `413 workspace_file_too_large`，项目目录失效或正在删除返回 `409 workspace_unavailable`。

### 参数规范化

字段、枚举和长度上限见 OpenAPI。`message` 先检查原始长度，再去除首尾空白用于保存和幂等比较；`title` 先去除首尾空白，再检查长度。长度按 JavaScript `string.length` 计算，由 `x-utf16-maxLength` 和 `x-trimmed-utf16-maxLength` 明确声明；生成的校验器执行相同规则，避免把 UTF-16 长度改成 Unicode 码点数。

真实引擎的新任务还要求 `expectedTarget` 等于界面显示的实例和模型引用，演示引擎可省略。这类依赖运行状态的约束由业务层检查。

## 会话与任务语义

### 会话操作

桌面通过原生目录选择器和确认表单登记项目。`GET /projects` 按登记时间倒序返回 `id`、显示名称 `name`、目录名 `workspaceName` 及已设置的 `shortName`、`color`、默认执行权限 `executionMode` 与默认勾选的 `mcpServerIds`（空或跟随平台默认时省略）。独立 Web 和演示模式返回空列表。`PATCH /projects/{id}` 更新已登记项目的名称、徽标、默认 `executionMode` 或默认 `mcpServerIds`（传空数组清空），返回保存后的项目。请求需提供至少一个可编辑字段，`shortName`、`color` 或 `executionMode` 设为 `null` 时恢复自动/平台默认；指定当前平台不支持的 `executionMode` 返回 `422 execution_mode_unsupported`，指定不存在的 MCP 服务器 ID 返回 `404 mcp_server_not_found`。`DELETE /projects/{id}` 移除已登记项目并级联删除该项目下的全部会话记录及 Pi 原生上下文，返回 `204`（绝不删除本机目录中的任何文件；目录已失效的项目同样支持移除）；项目不存在返回 `404 project_not_found`，项目下存在活动任务或正在删除返回 `409 project_busy`，非桌面项目模式返回 `503 engine_not_configured`。

界面通过 `POST /runs` 接纳首条消息并创建会话。API 调用方也可用 `POST /conversations` 预建空会话。两种接口均可带 `projectId`（省略时创建普通对话）、项目专属的初始执行权限 `executionMode`（枚举 `read_only | auto_edit | full_auto`，项目会话省略时自动继承该项目当前默认 `executionMode` 并按平台能力裁剪，未设置时 Windows 默认 `auto_edit`、不支持写入的平台默认 `read_only`）以及普通对话和项目对话均支持的 `mcpServerIds`（项目会话省略 `mcpServerIds` 时自动继承该项目当前默认 `mcpServerIds`，普通对话省略时为空）。项目会话的 `agent` 包含 `projectId`、真实目录名 `workspaceName` 及当前 `executionMode`，会话顶层按需返回 `mcpServerIds`（空时省略）。普通对话或不支持所选档位的平台传入 `executionMode` 时返回 `422 execution_mode_unsupported`。未知项目返回 `404 project_not_found`，目录不可用的会话创建或发送返回 `409 workspace_unavailable`，非桌面项目模式返回 `503 engine_not_configured`。

会话和任务 ID 由服务端生成，客户端按不透明标识使用。会话列表先返回按保存顺序排列的置顶项，再返回按更新时间倒序排列的普通会话，当前不分页。新会话默认未置顶，普通对话初始显示“新对话”，项目 Agent 对话初始显示项目目录名。通过 PATCH 保存的标题视为手动命名，即使与初始标题相同。会话列表及单条会话元数据响应可附带轻量可选字段 `activity: ConversationActivity`，投影该会话最新非取消任务的终态或当前活跃任务的实时阶段（含 `waiting_approval` 时的工具类型与简短摘要），无任务或最近任务为 `cancelled` 时省略。

`PATCH /conversations/{id}` 可更新 `title`、`pinned`、项目会话的 `executionMode` 或任意会话的 `mcpServerIds`（至少提供一个字段），返回保存后的会话。`pinned` 可在生成期间修改，新置顶项进入组首，已置顶项重复设置 `true` 时保留顺序，取消置顶后按原 `updatedAt` 回到所属项目或普通对话列表。`executionMode` 与 `mcpServerIds` 仅支持在会话空闲时修改，不刷新 `updatedAt`；活动任务期间返回 `409 conversation_busy`，普通会话设置 `executionMode` 或平台不支持所选档位返回 `422 execution_mode_unsupported`。

`PUT /conversations/{id}/pin-order` 接收目标会话的 `targetId` 和 `position`（`before` 或 `after`）。服务端在事务内按当前置顶组计算相对位置，并返回完整会话列表。源或目标已删除或未置顶时返回 `409 pin_order_conflict`，客户端重新读取列表。相对位置已满足或目标为源自身时返回当前列表。排序与聊天活动独立，可以在生成期间执行，保留会话时间及 SSE 序号。

删除活动会话返回 `409 conversation_busy`。资源清理失败时，删除请求失败，会话和消息记录仍保留。资源清理顺序见 [生命周期与资源所有权](architecture.md#生命周期与资源所有权)。

### 提交与幂等

1. 草稿首发通过 `POST /runs` 提交，已有会话使用 `POST /conversations/{id}/runs`。提交包含消息和新的 `requestId`，真实引擎还须提交界面显示的 `expectedTarget: ModelRef`。Web 和桌面端的首发还提交同一份草稿共用的 `draftId`。
2. 服务端在一个事务中保存用户消息及其附件、占位助手消息和任务。首发接口在同一事务中创建会话并关联草稿。会话尚未命名时同时写入自动标题，然后返回含 `conversationId` 的 `202 Run`。带 `draftId` 的首发返回实际接纳的 `requestId`。
3. 客户端获取会话快照，并在当前任务活动时连接事件流。

首发的 `requestId` 与 `draftId` 以当前服务数据目录为范围，已有会话的提交键以会话为范围。同一发送键与相同规范化消息和附件返回原任务。首发原样重试还须匹配项目、初始 `executionMode` 和真实模型目标。附件以原始字节、文件名、媒体类型及顺序比较，不匹配时返回 `409 idempotency_conflict`。同一草稿用新发送键提交修改稿时，若已有版本接纳，返回实际接纳的版本及原会话和任务。已接纳的结果在服务重启或模型缺少配置时仍可读取。幂等返回的 `202` 任务可能已经结束。项目会话续聊可携带 `expectedExecutionMode` 核对界面所见的权限模式，不匹配时返回 `409 execution_mode_changed`，普通会话携带该字段返回 `422 execution_mode_unsupported`；项目任务实际生效的权限模式记录在 `Run.executionMode` 中。

普通对话的两个提交接口都可在 `attachments` 中携带文件，每批最多 4 个，总量最多 4 MiB。单个 UTF-8 文本附件最多 32 KiB，图片支持 PNG 和 JPEG。每个附件包含 `name`、`mimeType` 和标准 Base64 编码的 `data`。带附件时 `message` 可为空字符串。当前会话或模型不支持附件时返回 `422 attachment_unsupported`。快照和 SSE 中的用户消息附件提供 `name`、`mimeType` 和原始字节数 `size`。

发送结果可用 `GET /runs/drafts/{id}`（草稿标识）或 `GET /conversations/{id}/runs/requests/{requestId}` 只读查询。两者返回含实际发送标识的任务，未知结果返回 `404 submission_not_found`。会话删除后的查询以及旧草稿再次首发返回 `410 conversation_deleted`。同一次提交重试复用原键和目标，确认后再次发送相同文本使用新键。演示引擎没有真实目标，可以省略 `expectedTarget`。客户端恢复时序见 [会话草稿与发送恢复](conversation-drafts.md)。

每个会话只允许一个活动任务，其他新提交默认返回 `409 conversation_busy`；不同会话可各自生成。删除中的会话也拒绝新任务。已有会话通过 `POST /conversations/{id}/runs` 直接追问时，可显式携带 `supersedeRunId` 指向当前活动任务：服务端在完成幂等、工作区、模型目标与附件校验后，要求当前活动任务 ID 与 `supersedeRunId` 匹配且不存在 `status = applying` 的工具步骤（否则返回 `409 conversation_busy`），随后中止并收敛旧任务（保留部分文本并将助手消息标记为 `finishReason: "steered"`，未决的 `waiting_approval` 步骤标记为 `superseded` 并移除预览），再接纳新消息与新任务。

在活动任务尚未开始输出最终正文时，客户端优先通过 `POST /runs/{id}/steers`（载荷 `{ text, requestId }`）在同一任务与同一助手回复内直接插话纠偏（不设排队队列）：思考或常规执行阶段立即中断当前轮次并注入新指令续跑；存在 `waiting_approval` 时将未决审批标为 `superseded`（不写盘）并携新要求重规划；存在 `applying` 命令步骤时立即中止当前命令进程树并切入新轮次。若最终正文已开始流式输出，接口返回 `409 prose_already_streaming` 以便客户端改走 `supersedeRunId` 转向；任务已结束返回 `409 run_not_active`。

`POST /runs/{id}/regenerate` 用原提问重新生成普通对话的最新回复。请求提交 `requestId`，真实引擎还须提交 `expectedTarget`。可作为来源的任务状态为 `completed`、`cancelled` 或 `failed`。旧任务、服务中断的任务、项目 Agent 请求以及**包含工具调用步骤（含 MCP）的普通对话回复**均返回 `409 reply_not_regenerable`，活动任务返回 `409 conversation_busy`。

重新生成在同一事务中清空原助手消息并创建新任务。用户消息及附件、助手消息 ID 和原模型绑定继续沿用，新任务使用新的任务 ID。如果当前模型已经不支持原附件，返回 `422 attachment_unsupported`。相同的来源任务和 `requestId` 幂等返回同一次重新生成，换来源任务或提交新消息时使用新键。客户端仍以权威快照确认写入，通过新任务的 SSE 接收增量。Pi 从原提问前的原生会话历史续写，后续提问沿用替换后的上下文。

桌面通过私有 IPC 登记 Agent 项目，随后通过聊天 HTTP API 提交项目消息。`Conversation.agent.workspaceName` 是展示用的目录名。工作区失效时，新提交返回 `409 workspace_unavailable`，用户可以重新选目录创建会话。已接纳的 Agent 任务达到执行上限时返回终态 `failed` 和 `agent_limit_exceeded`。

引擎未配置时仍可读取历史，但新任务返回 `503`，不会自动改用 mock。

草稿默认显示 `GET /meta` 中的默认选择。`GET /model?instanceId=…&modelId=…` 只读指定模型的本地状态，供草稿选用模型和校验附件。首发接口按 `expectedTarget` 确认并绑定界面显示的目标，避免其他客户端修改默认值后意外发送到其他实例。

通过 `POST /conversations` 预建空会话时，可指定模型选择，省略时复制当前默认选择。可通过 `PUT /conversations/{id}/model` 更新空会话的选择并读取快照。服务端先验证目标，再在事务中检查会话仍未绑定且没有消息。成功时增加 `sequence`，已有绑定或消息返回 `409 connection_changed`。未保存选择的空会话在首次提交时读取默认值。

接纳任务时在事务中检查 `expectedTarget` 与实际目标一致，并确认选择未发生并发变更。真实引擎缺少目标或目标不匹配返回 `409 connection_changed`。首次接纳时将具体 `binding: {instanceId, modelId}` 与消息、任务一起写入 SQLite，`Run.target` 记录实际目标。之后只使用绑定，默认选择变化不会将旧上下文发往其他实例。

绑定实例或模型不可用时，新任务返回 `503 engine_not_configured`，不写消息、不调用其他实例。演示会话或缺少具体模型绑定的会话不能切换到真实模型续聊，继续生成返回 `409 connection_changed`。原 requestId 的幂等查询优先返回原任务。

会话服务负责历史、幂等、取消和绑定，模型服务解析选择并提供实例凭据，执行端口接收明确目标与取消信号，不读取全局当前模型。Pi 的原生上下文由适配器管理。任何实例均不回退到环境 Key 或其他实例；成功要求完整终止事件，截断或失败流保留部分文本并标记失败。

### 工具审批与会话执行权限

`GET /meta` 的 `capabilities.editFiles` 和 `capabilities.runCommands` 分别表示桌面 Agent 的平台能力上限；单个项目会话的执行策略由 `Conversation.agent.executionMode` 控制，按能力裁剪后生效为 3 档：

- `read_only`（只读）：仅向模型暴露只读工作区工具，不注册写入、删除与命令工具。
- `auto_edit`（自动编辑，默认）：工作区内 `create_file` 与 `edit_file` 自动跳过审批进入 `applying` 并保留 `appliedDiff` 供审阅台回看；`delete_file` 与 `run_command` 仍需确认。
- `full_auto`（全自动）：文件创建/编辑/删除与本机命令均自动执行（仍保留路径守卫、敏感黑名单、环境变量白名单与运行预算）。

待审批步骤状态为 `waiting_approval`。`create_file`、`edit_file` 和 `delete_file` 共用 `approval: {id, diff}`（截断状态与待建目录记在步骤顶层的 `diffTruncated` 与 `createDirs`），命令使用 `approval: {id, program, args, via?}`，MCP 工具调用（`tool: "mcp_tool"`）使用 `approval: {id, mcp}` 并在步骤顶层同步保留结构化 `mcp` 元信息（`serverId`、`serverName`、`toolName`、截断后的 `argsPreview` / `argsTruncated` 及注解提示），ACP 外部代理工具调用（`tool: "acp_tool"`）使用 `approval: {id, acp, options?, diff?}` 并在步骤顶层保留 `acp` 元信息（代理名称、工具名、标题、位置及截断输入预览），其中可选 `options` 透传代理原生的多选审批项（如允许一次、始终允许、拒绝等），可选 `diff` 承载代理下发的文件变更补丁预览；步骤的 `path` 表示工作区相对路径或相对工作目录。MCP 工具在普通对话与 `auto_edit` 项目模式下按各 MCP 服务器的 `approvalPolicy`（默认 `always`）决定是否审批，项目 `read_only` 模式仅暴露显式声明 `readOnlyHint: true` 且非破坏性的 MCP 工具，项目 `full_auto` 模式自动放行。步骤先保存，再通过 `message.tools_updated` 发布，刷新时由会话快照恢复。

向 `POST /runs/{id}/approval` 提交 `{approvalId, decision, optionId?}`，决定为 `approve` 或 `reject`；ACP 多选审批可附带目标 `optionId`（服务端校验该选项存在于当前待审批列表，否则返回 `400 invalid_request` 且不消耗审批；省略时按 `decision` 自动回退匹配）。保存决定后返回 `204`，重复或过期的审批返回 `409 approval_unavailable`。决定保存后从步骤移除预览，批准转为 `applying`，拒绝转为 `rejected`，结果交回同一任务；若待审批步骤被带 `supersedeRunId` 的直接追问取代，则移除预览并转为 `superseded`。单次 Agent 任务最多执行 200 个工具步骤，并启用 5 分钟空闲看门狗（模型持续输出或工具推进时刷新计时，**存在任意在途工具或等待审批期间暂停计时**，仅连续无响应满 5 分钟中止并报 `agent_limit_exceeded`）。

确认文件操作成功的步骤与携带 `diff` 内容块的 ACP 工具步骤可通过 `appliedDiff` 保留原补丁，并在超出预览上限或自动创建目录时分别记录 `diffTruncated` 与 `createDirs`；命令步骤在移除预览后继续保留结构化 `command: {program, args, via?}`，并在结束后可通过 `output` 保留头尾截断的脱敏终端输出；`appliedDiff` 与 `output` 均受有界 UTF-8 上限保护。只读步骤可携带轻量结构化参数 `input`（`query`、`regex`、`include`、`pattern`、`startLine`、`lineCount`）。每个步骤开始时记录可选时间戳 `startedAt`（ISO 8601），结束时可记录有效执行耗时 `durationMs`（毫秒，等待审批期间暂停计时）；同轮并发的只读工具（工作区只读工具与免审批只读 MCP 工具）可同时处于 `running` 态并按真实完成顺序原地更新，客户端可按 `[startedAt, startedAt + durationMs]` 合并重叠区间计算精确墙钟耗时。会话快照和工具步骤事件都会带上已保存的补丁、命令产物与元数据。

项目可通过 `PATCH /projects/{id}` 设置或清空默认执行代理（`defaultAgentId`，传 `null` 或 `builtin:pi` 恢复内置 Pi；删除对应 ACP 代理配置时服务端自动清空项目默认引用）。新建 ACP 会话可在 `POST /runs` 或 `POST /conversations` 附带 `sessionOptions` 作为初始会话级配置覆盖，已有会话在空闲时通过 `PUT /conversations/{id}/options` 传入 `{ optionId, value }` 调整单个配置项（如模型、思考等级或模式，返回更新后的 `ConversationSnapshot` 及 `session.options`；任务运行中返回 `409 conversation_busy`）。`GET /acp-agents` 与 `GET /conversations/{id}` 始终只读本地状态与内存/配置缓存，不主动拉起外部 ACP 进程。

助手消息可通过有序数组 `process`（最多 800 项）按真实因果顺序记录思考段（`kind: "thinking"`，含 `id`、`text`、`startedAt?`、`durationMs?`、`active?`）、Agent 过程说明或流式过程草稿（`kind: "note"`，含 `id`、`text`、`startedAt?`、`active?`）、工具步骤引用（`kind: "tool"`，通过 `stepIndex` 指向 `toolSteps[stepIndex]`）以及同轮插话记录（`kind: "steer"`，含 `id`、`text`、`delivery`、`createdAt`）。当后续过渡句、工具步骤、插话记录、正文增量或任务终态到达时，仍在输出的思考段自动清除 `active` 并按 `startedAt` 结算 `durationMs`。运行中的命令步骤还可通过 SSE 携带瞬时输出尾行，结束后由持久化的 `toolSteps[i].output` 承接。历史消息省略 `process` 时，客户端按 `thinking` 与 `toolSteps` 降级展示。内置 Pi 工具模式与外部 ACP 代理在尚未确定当前文本是过渡说明还是最终答复时，统一通过 `message.process_note_delta` 以瞬时 `active: true` 过程草稿流式预览（仅驻留活动任务内存并在重连快照中叠加，不提前写入 `message.content`）；若后续触发思考、计划或工具调用，则以同一 `id` 经 `message.process_note` 原地定格为持久化步骤说明；若本轮正常结束，则由 `message.completed` 原子提交最终答复并清除瞬时草稿（取消时丢弃未定格草稿）。

每次批准只对应一个工具调用。停止任务会终止等待中的审批，运行中的命令会尝试停止进程树，已提交给系统的文件操作会等待结果。服务中断时，旧审批失效，未结束的步骤转为 `interrupted`，处于 `applying` 的步骤按工具提示结果待核对。

### 状态与取消

| 对象    | 状态                    | 含义                                     |
| ------- | ----------------------- | ---------------------------------------- |
| Run     | `running`、`cancelling` | 活动任务；取消已请求不等于已经结束       |
| Run     | `completed`             | 模型调用成功                             |
| Run     | `cancelled`             | 取消完成，保留已保存的部分文本           |
| Run     | `failed`                | 模型或任务处理失败，公开错误使用脱敏信息 |
| Run     | `interrupted`           | 服务关闭或异常退出后恢复，不自动重放     |
| Message | `streaming`             | 助手消息尚未结束                         |
| Message | `complete`              | 用户消息或成功完成的助手消息             |
| Message | `interrupted`           | 未完整完成的助手消息，可保留部分输出     |

未完整完成的助手消息可带 `finishReason`，值为 `cancelled`、`failed`、`interrupted` 或 `steered`，分别对应手动取消、执行失败、服务中断与因后续补充而转向。会话快照和 `message.completed` 使用同一字段。快照按消息关联已保存的任务终态，因此继续提问后仍可区分历史回复的结束原因。缺少原因的历史消息仍可显示为未完成。

取消接口幂等。活动任务通常先返回 `cancelling`，客户端继续接收最终状态；已经结束的任务返回其现有状态。关闭页面或断开 SSE 不会取消模型调用，客户端主动取消须调用 cancel 接口。

单次回复正文最多保存 1,000,000 个字符（按 `string.length` 计算），流式增量超限会由后端取消任务并保留已保存文本；单次回复思考过程最多保存 500,000 个字符，超限后停止继续追加思考文本而不中止正文回复。提交与重新生成可携带可选 `thinkingLevel`（枚举 `off | minimal | low | medium | high | xhigh | max`）；支持思考的模型缺省按 `medium` 裁剪到最接近的可用档位，实际生效值记录在 `Run.thinkingLevel` 中。

## SSE 事件

### 格式与载荷

连接使用 `Accept: text/event-stream`。每条事件由 `id`、`data` 和空行组成；类型在 JSON 的 `type` 中，服务端不发送 SSE `event:` 字段。例如：

```text
id: 2
data: {"apiVersion":1,"conversationId":"conversation-id","runId":"run-id","sequence":2,"type":"message.delta","messageId":"assistant-id","delta":"你好"}

```

示例中的标识仅为占位值。所有事件均包含版本、会话 ID、任务 ID 和序号，事件载荷如下：

| `type`                       | 载荷                                              | 客户端处理                                                       |
| ---------------------------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| `snapshot`                   | `snapshot: ConversationSnapshot`                  | 用权威快照替换当前视图                                           |
| `message.delta`              | `messageId`、`delta`                              | 向目标助手消息追加最终正文文本                                   |
| `message.thinking_delta`     | `messageId`、`delta`、可选 `entryId`、`startedAt` | 向目标助手消息与对应思考段追加思考文本                           |
| `message.process_note_delta` | `messageId`、`entryId`、`delta`、可选 `startedAt` | 在目标助手消息的过程时间线流式追加瞬时过程草稿（`active: true`） |
| `message.process_note`       | `messageId`、`entry: ProcessNoteEntry`            | 在过程时间线原地定格同 `id` 活跃草稿或追加 Agent 中间意图过渡句  |
| `message.process_steer`      | `messageId`、`entry: ProcessSteerEntry`           | 在目标助手消息的过程时间线追加已生效的同轮插话记录               |
| `message.completed`          | `message: Message`                                | 用最终消息替换投影，不能只依赖此前增量                           |
| `message.tools_updated`      | `messageId`、`toolSteps`                          | 替换该助手消息的已保存工具步骤，并同步新增步骤到过程时间线       |
| `message.tool_output_delta`  | `messageId`、`stepIndex`、`outputTail`            | 更新运行中命令步骤的实时输出尾行（瞬时态，不替代最终产物）       |
| `run.updated`                | `run: Run`                                        | 更新任务状态，终态结束当前任务监听                               |

### 顺序与终态

事件与快照中的 `sequence` 是同一会话内持久化的单调序号，不是全局或仅属于某次连接的计数。客户端应用增量时忽略不大于当前快照序号的事件，并校验流的 `runId`、`conversationId` 一致。

重命名和设置置顶状态可以在同一 `sequence` 下更新会话元数据。写入后的读取与旧监听隔离见[前端请求、校验与缓存](api-client-generation.md#聊天sse-与登录)。

活动任务结束时，服务端在事务中保存最终消息和任务状态，再向现有订阅依次发送 `message.completed`、终态 `run.updated` 并关闭连接。这里的 `message.completed` 表示消息写入已结束，其 `status` 在失败或取消时仍可以是 `interrupted`。

Agent 运行时以 `message.tools_updated` 展示进度，最终答复由 `message.completed` 提交。工具步骤与会话序号同时落库，重连直接读取助手消息的 `toolSteps`。任务取消或中断时，仍在运行的步骤保存为 `interrupted`。

终态保存失败时的行为见 [终态保存失败](#终态保存失败)。

### 重连恢复

1. 每次连接的首条事件必须为最新会话快照 `snapshot`；当前不根据 `Last-Event-ID` 重放历史增量。
2. 连接提前结束且任务仍活动时，客户端重新连接，由新快照恢复。网络故障及 HTTP `408`、`429`、`5xx` 使用有上限的指数退避；其他 HTTP 错误停止自动重连并显示提示。
3. 刷新页面从 HTTP 快照恢复选中的会话，然后订阅当前活动任务。
4. 版本、JSON、事件形状或标识不兼容属于协议错误，停止自动重连；用户手动重试时先结束旧监听，再重新加载权威快照。

订阅的是 URL 中的任务，`snapshot.run` 表示会话的最新任务。查询已经结束的旧任务流时，服务端只发当前会话快照。客户端收到包含新任务的快照后结束旧监听，并在新任务仍活动时订阅它。

### 全局会话活动流

除单任务详情流 `GET /runs/{id}/events` 外，客户端可建立一条轻量的全局活动流 `GET /conversations/events`（`Accept: text/event-stream`），用于跨会话实时同步侧栏、空间左轨与未读状态。每条事件遵循 `ConversationActivityEvent`（携带 `apiVersion` 与 `type`，不发送 SSE `id:` 或 `event:` 字段）：

- `activity.snapshot`：连接建立时立即下发的首帧，包含当前所有处于活跃状态（`running`、`waiting_approval`、`cancelling`）会话的 `items: [{ conversationId, activity }]`。
- `activity.updated`：仅在会话任务启动、进入或退出工具审批、切换活跃工具、进入取消或到达终态（`completed`、`failed`、`interrupted`）以及取消/删除清空（`activity: null`）时去重推送，绝不随正文或思考文本增量高频触发。

断线重连后由新的 `activity.snapshot` 恢复当前活跃集；若此前活跃的会话在重连快照中消失，客户端按需刷新会话列表以对齐终态。

### 传输限制

- 快照包含完整会话历史，客户端按网络分片累积完整事件，不设固定帧长度上限；当前仍未分页。
- 服务端每 15 秒发送 `: heartbeat` 注释保持连接。
- 慢消费者使写缓冲超过 1 MiB 时会被断开，应按快照重连；该缓冲阈值不限制单个快照的大小。

## 错误

后端 API 的 HTTP 错误采用 `ApiError`，例如：

```json
{
  "error": {
    "code": "conversation_busy",
    "message": "请先停止当前任务，再删除会话"
  }
}
```

| HTTP 状态 | 主要 `error.code`                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 400       | `invalid_request`、`invalid_json`、`request_aborted`                                                                               |
| 401       | `unauthorized`                                                                                                                     |
| 403       | `invalid_host`、`invalid_origin`                                                                                                   |
| 404       | `conversation_not_found`、`run_not_found`、`not_found`                                                                             |
| 405       | `method_not_allowed`                                                                                                               |
| 409       | `conversation_busy`、`project_busy`、`idempotency_conflict`、`execution_mode_changed`、`run_not_active`、`prose_already_streaming` |
| 413 / 415 | `body_too_large` / `unsupported_media_type`                                                                                        |
| 422       | `attachment_unsupported`、`execution_mode_unsupported`                                                                             |
| 503       | `engine_not_configured`、`storage_unavailable`、`shutting_down`                                                                    |
| 500       | `internal_error`                                                                                                                   |

任务被接收后发生的模型失败通过 `Run.status = failed` 与 `Run.error` 表达，不会把已返回的 `202` 改成 HTTP 错误。可识别的模型错误还返回可选 `Run.errorCode`：`auth_required`、`permission_missing`、`quota_exceeded`、`model_unavailable`、`connection_changed`、`provider_failed`。公开文本始终脱敏，客户端不依赖中文原文控制业务。SSE 响应头已经发送后发生错误会关闭连接，不再追加 JSON 错误正文。

桌面主进程代理连接不到后端时，另返回 `503 SERVICE_UNAVAILABLE`。客户端统一保留 HTTP 状态、错误 code 和显示消息；代理返回非 JSON 错误页时使用状态码提示。错误消息用于显示，不应依赖其中文原文控制业务。

### 终态保存失败

- 服务端保留原结果并断开订阅，保存重试不重新调用模型。
- 查询该会话或任务、重连、提交或删除该会话时重试保存；正常关闭时也会尝试保存待提交结果。
- 保存重试仍失败时，对应请求返回 `503 storage_unavailable`；取消请求仍会中止正在运行的模型。
- 读取服务信息、会话列表及其他会话不会触发无关任务的保存重试。
- 若进程在保存成功前退出，下次启动仍按 `interrupted` 恢复，不保证恢复尚未落盘的最终结果。

## 维护约定

1. 通过 [openapi.yaml](../api/openapi.yaml) 维护路径和组件索引；路径定义位于 `api/paths/`，Schema 位于 `api/components/schemas/`，均按聊天、模型和 ChatGPT 授权分组。公共参数与错误响应分别位于 `api/components/parameters.yaml` 和 `api/components/responses.yaml`。入口的每个路径项使用 `$ref`；跨文件引用相对所在文件解析，仅支持本地文件。请求与响应的 JSON 载荷必须引用入口 `components.schemas` 中登记的具名 Schema。
2. 在仓库根目录运行 `pnpm run generate`，提交 `apps/server/src/contracts/generated/` 和 `apps/web/src/api/generated/` 中的产物。`generate:server-api` 汇总本地引用并保留具名组件，校验后生成后端类型、Ajv 校验器和路由元数据；`generate:client` 通过 Orval + Fetch + TanStack Query + Zod 生成前端请求、hooks、缓存键和 Schema，同时从同一份 OpenAPI 生成 `metadata.ts`，提供版本、路径前缀及表单约束。所有生成文件禁止手改，具体职责及调用方式见[客户端说明](api-client-generation.md)。
3. 调整受影响的业务处理、领域校验和测试。后端 HTTP 输入先按生成 Schema 校验再规范化，响应由业务模块组装公开字段；前端响应由生成 Zod Schema 校验与公开字段剔除，不补默认值或改写常量掩盖不兼容。请求允许的默认值、trim、URL 规范化和凭据头限制归后端领域处理；模型长度关系、唯一性、快照/事件标识与 UTF-16 扩展在前端生成 refinement 中保留。后端模块通过内部 contracts 的公开入口使用路由元数据、类型及通用校验；前端 HTTP 类型和校验只消费自身的 Orval 生成 Schema，常量和字段约束来自自身生成的 `metadata.ts`，原生桥由 native-bridge 独立维护。
4. 运行 `pnpm run check:server-api` 和 `pnpm run check:client`：前者先按 [Spectral 规则](../api/.spectral.yaml) 检查引用、操作标识、路径参数、鉴权继承和默认错误响应，再校验 OpenAPI 结构与后端产物；后者检查前端客户端、Schema 和元数据与契约、生成配置是否一致。两者均不修改契约或生成目标，已纳入 `pnpm run check`；后端测试准备步骤运行 `check:server-api`，CI 另运行客户端检查。`pnpm run lint:api` 可单独执行约定检查。再按影响运行类型、lint、格式和相关测试。修改任务、状态或恢复语义时同步更新本文；不兼容变更需明确版本策略。

OpenAPI 3.1 的 SSE 响应以 `text/event-stream` 字符串描述传输，`x-event-schema` 指向每条 `data` JSON 的 `RunEvent` Schema；不将整个流误描述为 JSON 响应。`x-max-body-bytes` 声明 JSON 正文的字节上限。两种 UTF-16 长度扩展由生成器注册为校验关键字；外部工具需实现这些扩展才能执行同样的长度检查。生成的校验器无需在应用启动时编译 Schema，也不依赖 Node、Ajv 编译器或运行时动态代码生成。

Electron [原生桥契约](../packages/native-bridge/src/index.ts) 继续独立维护，ChatGPT 链接规则由独立的 [chatgpt-auth/links](../packages/chatgpt-auth/src/links.ts) 入口维护，外链能力与准入规则的归属见[整体架构](architecture.md#模块与依赖)。OpenAPI 仅作为 HTTP API 契约源头。

HTTP 错误响应同样按 `ApiError` Schema 解析；代理返回 HTML 或不满足该结构的 JSON 时，客户端使用 HTTP 状态提示，不信任部分字段。表单请求头和输入长度、数值上限使用生成校验器及 `httpConstraints`，避免另写结构判断或复制限制。供应商预设属于界面数据，模型连接和认证包的内部类型属于领域模型；它们独立于 HTTP DTO，HTTP 边界的类型使用生成定义。
