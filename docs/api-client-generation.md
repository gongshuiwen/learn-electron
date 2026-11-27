# 前端请求、校验与缓存

前端以 Orval 8.48.0 + Fetch + TanStack Query v5 + Zod 4 为统一数据访问链路。普通 HTTP 操作全部使用生成客户端；聊天历史、快照、服务信息、供应商与登录进度由 Query 管理，写操作及组合流程由 Mutation 管理。草稿、表单、弹层、选中项和提示属于界面状态。

## 生成与检查

在仓库根目录执行：

```powershell
npm run generate          # 分别生成后端契约和前端客户端、Schema、元数据
npm run generate:client   # 前端请求函数、hooks、缓存键、Zod Schema 与元数据
npm run check:client      # 检查三个产物，不创建或修复目标文件
npm run typecheck:web
```

提交契约或生成配置变化时，同步提交 [client.ts](../apps/web/src/api/generated/client.ts)、[schemas.ts](../apps/web/src/api/generated/schemas.ts) 和 [metadata.ts](../apps/web/src/api/generated/metadata.ts)，禁止手改。Orval 是开发依赖，Zod 是 Web 运行时依赖。检查脚本先在标准临时目录生成、格式化并比较内容，结束时清理临时目录；`npm run check` 和跨平台 CI 包含产物同步与类型检查。

## 单一 HTTP 边界

[orval.config.mjs](../orval.config.mjs) 复用 [公共 OpenAPI 加载器](../scripts/openapi.mjs)，保留具名组件并禁止远程引用。生成结果统一调用 [httpFetch()](../apps/web/src/api/http.ts)，由它处理平台地址、HTTP 错误、取消、JSON、204 和 Zod 解析。Schema 由 `includeZodSchemaInArguments` 自动传入，无需逐操作或逐 DTO 绑定解析器。

生成客户端只提供相对路径；传输层添加平台地址及 `/api/v1`，Web/Electron 代理注入服务令牌。成功请求直接返回校验后的业务数据，失败拒绝 Promise；ApiRequestError 保留状态、错误码和可重试分类，ProtocolError 表示 JSON、结构、版本或语义不兼容。错误页和不满足错误 Schema 的响应使用状态码提示。

前端 HTTP 类型和校验统一从生成 Schema 导入。`metadata.ts` 从同一份 OpenAPI 输出 `API_PREFIX`、`API_VERSION` 和 `httpConstraints`，分别用于请求地址、版本错误提示及表单 `maxLength`、`min`、`max`，避免手工复制限制。后端类型、Ajv 校验与路由元数据生成到后端内部契约模块；两端均不依赖对方的生成物。原生桥接口、主题类型与校验通过 native-bridge 共享；ChatGPT 用量地址和 URL 守卫归 `chatgpt-auth/links` 的独立纯入口。供应商预设属于前端界面数据。

lint 与依赖边界测试禁止 Web 源码导入后端及已移除的 contracts 包，HTTP 类型、校验及元数据使用自身生成层；Web 和 Desktop 均通过 native-bridge 使用共享原生契约，认证包仅允许导入 `chatgpt-auth/links`。外链能力与准入规则见[整体架构](architecture.md#模块与依赖)。客户端操作覆盖测试直接从 OpenAPI 读取操作标识，打包回归检查前端运行时不加载后端源码或 Ajv 校验器。

## 校验规则

生成配置移除解析默认值，缺少必填响应字段时失败。Zod 对象剔除不属于 DTO 的字段；禁止用默认值或类型断言掩盖不兼容。跨字段规则通过生成 refinement 实现，包括快照与任务标识、事件序列与外层标识、模型 ID 唯一性和最大输出不超过上下文。

`x-utf16-maxLength` 与 `x-trimmed-utf16-maxLength` 使用明确的 JavaScript 字符串长度 refinement，分别检查原始与 trim 后长度；不能用 Unicode 字符计数代替。生成 Schema 中拒绝控制字符的正则是契约要求，仅对该生成文件关闭 `no-control-regex` lint 规则。

后端负责请求的权威校验与规范化，并在组装响应时投影公开字段。前端表单使用生成 Schema。凭据头的键名、数量和内容限制来自 OpenAPI，Orval 扩展在 Zod 记录解析之外校验原始键名。 [凭据头定义](../api/components/schemas/models.yaml#L134) · [前后端协议](protocol.md)

## Query 与 Mutation

查询、取消、预取、失效、更新和移除全部使用生成的 key 工厂，不另建手写缓存键。普通读取直接使用生成 hook，业务仅配置启用条件、缓存时效和分组元数据。例如：

```typescript
const providers = useGetProviders()
const catalog = useListProviderModels(accountId ?? '', {
  query: { enabled: Boolean(accountId), meta: { domain: 'model-catalog' } },
})
```

账号状态和计划权限决定目录查询是否启用；空 ID 显式禁用。模型弹层收起或账号不可用时切换或移除查询订阅，取消已无使用方的读取。

[模型缓存协调](../apps/web/src/features/models/cache.ts) 集中声明供应商、服务信息、会话模型状态与目录的刷新关系。写入使用已校验的公开响应更新缓存，或失效并刷新活跃查询；发布响应前取消旧读取，避免旧请求覆盖新结果。写入失败与写入成功后刷新失败分别提示。组合操作使用 Mutation 覆盖完整流程，不另存一份 pending 状态。

QueryClient 的查询与写操作均配置 `networkMode: 'always'`，允许离线访问本机后端；关闭自动重试、窗口聚焦与恢复联网刷新。Mutation 缓存只在内存中，`gcTime: 0`；供应商凭据写入完成后显式 reset，避免表单凭据留在 Mutation 变量中。Query 只保存已校验的公开响应。

## 聊天、SSE 与登录

[useChat](../apps/web/src/features/chat/state/use-chat.ts) 只在 Query 缓存中保存会话列表和快照。SSE 经过生成的 RunEvent Schema 及标识校验后更新同一个快照缓存；结构共享拒绝落后的 HTTP 快照覆盖较新事件。选中会话和提交尝试 ID 属于本地流程状态，保留不确定 POST 的幂等重试规则。

应用创建、更新、删除或置顶排序的结果前，先取消同 key 的旧列表读取。置顶顺序、图钉和操作按钮都从列表读取状态。拖动只预览落点，保存成功时使用返回的完整顺序更新列表，写入失败后重新读取权威列表。普通导航和手动刷新通过 Query 去重读取快照，不无条件取消在途请求。

提交和取消操作的写后确认由 Mutation 持有：先取消旧 Query 读取，再直接等待生成的 `getConversation()` 返回，成功后更新同一个快照缓存，沿用序号比较防止落后结果覆盖 SSE。确认不复用写入前的请求，也不使用被取消 Query 的返回值；当前 Query 的取消回退可能把旧缓存作为成功结果返回。导航和普通 Query 刷新不能取消这个确认请求。响应仍只在统一 Fetch 边界校验一次，不用 POST 返回的任务拼接快照。确认成功后释放提交尝试 ID；确认失败则保留草稿、原键和目标，重试不会重复创建任务。

重命名不增加消息流的 `sequence`，仅比较序号不能保护标题。重命名成功后先取消旧 HTTP 快照读取，并中止、重建当前会话的 SSE；新连接从写入后的权威快照恢复。旧监听即使随后退出，也不能更新缓存或覆盖新监听的连接状态。

SSE 的[流读取与监听生命周期](../apps/web/src/features/chat/run-events.ts)复用统一地址、错误类型与 Zod Schema，负责分帧、终态、取消和重连；不将事件流当成普通 JSON 查询。监听器在交付事件、处理终态、错误和退避前检查自己的 AbortSignal；即使传输未及时响应取消，旧监听也不能继续写缓存、报错或改变新监听的连接状态。Hook 负责选择检查、缓存更新及控制器替换，并用任务 ID 关联重连状态和对应回复。“立即重连”中止旧监听并重新获取 SSE 快照。Markdown 渲染器按需加载，加载期间以安全文本展示内容。

[登录进度](../apps/web/src/features/models/use-chatgpt-connection.ts) 使用带生成缓存键的 Query 轮询，终态或失效尝试停止轮询，临时错误延迟重试，卸载时取消。创建、授权、取消、退出由 Mutation 执行；已创建的实例和授权成功状态不因后续刷新失败而丢弃。

供应商选择变化不取消登录轮询。轮询终态通过每次界面提交后更新的回调引用通知当前界面，避免请求开始时捕获的旧选择在响应到达后把用户切回其他账号。

## 验证

```powershell
node --import tsx --test --test-concurrency=2 apps/web/test/api.test.mjs apps/web/test/generated-api.test.mjs
node --test scripts/test/client-generation.test.mjs
npm run test:web
```

单元测试保护普通操作覆盖、SSE 排除、只读 GET、地址与路径编码、取消、公开字段投影、结构与语义校验、UTF-16 边界、必填字段、错误和 204；生成器测试检查客户端、Schema 与元数据三种产物的缺失、过期和只读行为。浏览器测试覆盖查询取消与缓存竞争、供应商配置、登录恢复、幂等提交、会话隔离和 SSE 重连。质量门禁见[测试指南](testing.md)。
