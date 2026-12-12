# 测试指南

以下命令均在仓库根目录执行；环境安装见 [README](../README.md#环境)。自动化测试不需要真实模型密钥。

Web 界面测试使用 Playwright 和本机 Chrome，可用 `PLAYWRIGHT_CHANNEL=msedge` 切换 Edge。

## 日常验证

测试按所属应用、包或仓库级职责维护，按改动影响选择验证范围：

| 验证范围                                    | 命令                                      |
| ------------------------------------------- | ----------------------------------------- |
| 后端全量测试（含契约检查与类型检查）        | `pnpm run test:server`                    |
| Web 单元测试与属性测试（不构建、无浏览器）  | `pnpm run test:web:unit`                  |
| Web 真浏览器组件集成测试（不构建）          | `pnpm run test:web:browser`               |
| Web 端到端测试（Fake API，自动构建）        | `pnpm run test:web:e2e`                   |
| Web 全量三层测试                            | `pnpm run test:web`                       |
| Web 与真实后端、Pi 跨端集成测试（自动构建） | `pnpm run test:integration`               |
| ChatGPT OAuth、令牌生命周期与链接规则       | `pnpm --filter @ashore/chatgpt-auth test` |
| AgentEngine 与 Pi 适配                      | `pnpm run test:runtime`                   |
| 全部纯 Node 测试（并行、无浏览器）          | `pnpm run test:node`                      |
| 全部浏览器与 Electron 测试（串行）          | `pnpm run test:ui`                        |
| 仓库级与全部工作区测试                      | `pnpm test`                               |
| 依赖边界测试                                | `pnpm run test:boundaries`                |
| 后端模块单向依赖与无环检查                  | `pnpm run check:server-modules`           |
| 前端模块单向依赖与无环检查                  | `pnpm run check:web-modules`              |
| 前端样式、设计令牌与跨模块类名边界检查      | `pnpm run check:web-styles`               |
| OpenAPI 规范检查                            | `pnpm run lint:api`                       |
| OpenAPI 规范及后端产物一致性                | `pnpm run check:server-api`               |
| 前端客户端、Schema 与元数据一致性           | `pnpm run check:client`                   |
| 全仓库静态检查                              | `pnpm run check`                          |
| 桌面冒烟与日常集成测试                      | `pnpm run test:desktop`                   |
| 桌面启动与聊天链路                          | `pnpm run test:desktop:smoke`             |
| 桌面窗口布局与 DPI 恢复                     | `pnpm run test:desktop:window-state`      |

CI 在各平台依次运行 `pnpm run check`、`pnpm run test:node` 与 `pnpm run test:desktop`，并在 Windows 补充运行 `pnpm run test:web` 与 `//#test:integration:run`；工作流通过 `actions/cache` 按平台、架构与 `.nvmrc`/`pnpm-lock.yaml` 隔离缓存 `.turbo/cache`，在单次与跨次运行中复用检查、构建及测试结果。`pnpm run check` 与 `pnpm test` 均通过根 [turbo.json](../turbo.json) 编排并缓存（本地缓存落 `.turbo/`，排障时可向 Turborepo 子命令追加 `-- --concurrency=1` 或 `-- --force`）：`pnpm test` 先通过 `pnpm run test:node` 并行执行全部纯 Node 套件，再通过 `pnpm run test:ui`（`--concurrency=1`）串行执行浏览器与 Electron 套件并自动去重复用前置类型检查与构建产物；`pnpm test` 和 `pnpm run test:desktop` 默认跳过窗口布局与 DPI 恢复用例。需要验证窗口时，运行 `pnpm run test:desktop:window-state`，或手动启动 Check 工作流并开启 `window_state`。其他测试命令见 [根脚本](../package.json)与各工作区的 `package.json`。

## 定向测试

通过根 `pnpm run test:*` 入口运行时，已声明的准备步骤（Turborepo 任务依赖的契约检查、类型检查、构建，以及 `test:web:e2e`、`test:integration` 前置 `build:web` 和桌面可选套件的 `pretest:*`）会自动执行并尽量命中缓存；直接执行工作区 `pnpm --filter ... test` 或底层测试器会跳过这些准备步骤。

### Web 测试分层与选层原则

Web 测试按三层金字塔组织在 `apps/web/test/` 下，全部使用 TypeScript 并由 `pnpm run typecheck:web-test` 纳入类型门禁；必须穿透真实后端与 Pi 的跨端联调测试单独放在仓库根级 `test/integration/`，由 `pnpm run typecheck:integration` 与 `pnpm run test:integration` 守护。新增或调整用例时，优先落在成本最低且能真实复现问题的层级：

| 层级                           | 运行器与构建要求                                                                                                                                   | 准入场景                                                                                                                                                                                                                                                                                                                                                                                                                   | 不应放在本层                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `apps/web/test/unit/*.test.ts` | Vitest（Node）+ `fast-check`，免构建、无浏览器（`pnpm run test:web:unit`）                                                                         | 纯函数、Fetch/Zod、SSE 状态归约、草稿合并、思考等级裁剪、代码高亮往返与 Web 平台边界                                                                                                                                                                                                                                                                                                                                       | 需要真实 DOM、CSS 布局或浏览器 API 的交互                                            |
| `apps/web/test/browser/*.tsx`  | Vitest Browser Mode + MSW v3（`worker-only` 内存 Worker，不提交 `mockServiceWorker.js`），真 Chromium、免构建（`pnpm run test:web:browser`）       | **UI 默认优先层**：组件交互、真实 CSS 与容器查询、键盘与焦点、TanStack Query 缓存/取消/竞态，以及 MSW 可模拟的整页路由与表单流程（`model-catalog`、`chatgpt-login`、`settings-navigation`、`settings-unsaved`、`model-picker`、`provider-form`、`thinking-ui`、`markdown-output`、`chat-sidebar`、`chat-workbench`、`chat-composer`、`chat-stream`、`chat-stream-errors`、`mcp-picker`、`mcp-settings`、`project-dialog`） | 需要整页 `reload`、真实构建产物资源（如字体分包）、多标签页/弹窗或真实后端进程的场景 |
| `apps/web/test/e2e/*.spec.ts`  | `@playwright/test`（[playwright.config.ts](../apps/web/playwright.config.ts)）+ Fake API，需 `out/web` 构建（`pnpm run test:web:e2e`）             | 跨 `reload` 持久化、字体子集加载、IndexedDB 与多窗口协作、触屏/鼠标拖拽（CDP）、长连接分块 SSE（`shell-layout`、`chat-stream`、`drafts-attachments`、`agent-projects-pins`）                                                                                                                                                                                                                                               | 已在 `browser/` 覆盖的单页 UI 细节或表单校验矩阵                                     |
| `test/integration/*.spec.ts`   | `@playwright/test`（[playwright.config.ts](../test/integration/playwright.config.ts)）+ 真实后端与 Pi，需 `out/web`（`pnpm run test:integration`） | 必须穿透真实 HTTP/SQLite、凭据文件、模型上游、Pi 与 OAuth 回调的跨端闭环（`chatgpt`、`connections`）                                                                                                                                                                                                                                                                                                                       | 可用 Fake API 或 MSW 覆盖的前端交互与错误提示                                        |

维护约束：

- 同类风险优先下沉到最底层，不在 `e2e/` 重复堆砌已在 `unit/` 或 `browser/` 覆盖的断言；
- 不在用例中硬编码无断言的手工截图，失败现场由 Vitest 与 Playwright 自动留存至 `.cache/`。

两端生成物的重复生成与只读检查测试包含在仓库级 `test:boundaries` 入口中，客户端定向命令见[客户端生成说明](api-client-generation.md#验证)。

`apps/web/test/browser/chat-stream.test.tsx`、`apps/web/test/browser/model-catalog.test.tsx` 与 `apps/web/test/browser/chatgpt-login.test.tsx` 的并发回归通过夹具延迟已生成的 GET/SSE 响应，验证写前旧 GET 的隔离、写后确认期间导航、确认失败后复用原键重试、列表写入取消旧读取，以及登录请求在途时切换供应商后保持当前选择。重命名回归先验证重连后的独有增量，再释放终态事件，确认界面自行结束生成，不依靠取消接口或 HTTP 刷新代替 SSE 恢复。

`apps/web/test/unit/api.test.ts` 使用可控 ReadableStream 模拟未及时响应 AbortSignal 的传输，验证旧监听在中止后收到事件、延迟完成 reader 清理或返回错误时，不再交付事件或影响新监听；同时确认新监听仍可处理增量和终态。以上时序显式等待请求、事件和清理屏障，不靠固定网络延迟触发竞态；仍保留只读 GET 不访问上游的约束。

桌面与 Web 端到端测试需要与当前源码匹配的构建产物；Web 单元测试与 Vitest 浏览器组件测试直接加载源码，无需预构建。后端、认证包和 Runtime 测试不依赖桌面产物。

后端可按被测入口或组件所属模块定向运行，例如：

```powershell
pnpm run typecheck:server
node --conditions=development --import tsx --test --test-concurrency=4 "apps/server/test/http/*.test.mjs"
node --conditions=development --import tsx --test --test-concurrency=4 "apps/server/test/component/chat/*.test.mjs"
```

`component/**/*.test.mjs` 递归执行组件测试，`integration/*.test.mjs` 执行跨模块集成测试；`pnpm run test:server` 递归执行全部后端测试并自动运行类型检查。

Web 与跨端集成测试可按层或按单文件定向运行，例如：

```powershell
pnpm run test:web:unit chat-state.test.ts
pnpm run test:web:browser model-picker.test.tsx
pnpm run test:web:e2e chat-stream.spec.ts
pnpm run test:integration chatgpt.spec.ts
```

桌面单文件测试示例：

```powershell
pnpm run build
pnpm exec install-electron
node --test --test-concurrency=1 apps/desktop/test/lifecycle.test.mjs
```

构建输入未变时可以复用产物。变更后重新准备，避免用旧构建验证新源码。桌面用例放在 `apps/desktop/test/`，按文件串行执行。`window-state.test.mjs` 和 `packaged.test.mjs` 各有独立入口。

[窗口专项测试](../apps/desktop/test/window-state.test.mjs)通过 `pnpm run test:desktop:window-state` 运行。每个场景使用独立配置目录，连续重启沿用该目录。窗口在真实 Electron 进程中运行，渲染进程保持沙箱隔离。

- 首次启动和重置布局检查窗口是否居中。贴边、最大化、最小化和全屏场景检查还原后的普通窗口位置与大小，并覆盖损坏配置和屏外位置。
- Windows 在多档分数 DPI 下叠加页面缩放，检查内容区宽度随缩放变化且外窗保持不变。等首次显示后的原生调整结束，再比较贴边、临界尺寸和铺满工作区时的实际边界、普通窗口边界与写盘记录，防止连续重启产生漂移。
- 测试进程模拟不同原点、单轴或双轴受限的工作区，以及显示器移除和工作区恢复。独立隐藏窗口测量原生最小尺寸。能容纳常规下限时严格保留下限，受限时逐轴验证更大的可用尺寸是否还能放入。尝试把窗口缩到最小时，实际大小应等于测得的有效下限，且四边都不能越界。受限场景还会重复重置布局，检查尺寸是否稳定。

后端测试入口最多同时运行四个文件（`--test-concurrency=4`），仓库级跨端集成测试（[playwright.config.ts](../test/integration/playwright.config.ts)）固定 `workers: 2`，控制真实 Pi 与本机并发资源竞争；Web Fake API 端到端入口（[playwright.config.ts](../apps/web/playwright.config.ts)）启用 `fullyParallel: true`（本地按 CPU 核数自适应 `2–4` 个 worker，CI 固定 `workers: 2`）。直接运行多个相关后端测试文件时也应指定 `--test-concurrency=4`。测试夹具清理目录前等待进行中的启动、重启、子进程退出及 stdio 结束；IPC 入口另等待通道断开，避免依赖显式断开 IPC 后可能缺失的进程 `close` 事件。目录删除对 Windows 短暂占用进行有限重试。

## 覆盖范围

| 层次       | 主要验证内容                                               |
| ---------- | ---------------------------------------------------------- |
| Web        | Fetch/Zod 结构与语义校验、Query 缓存、SSE 与浏览器交互     |
| 后端       | HTTP/SSE、SQLite、请求输入校验与规范化、模型目录缓存       |
| 连接核心   | 纯配置与选择校验、模型引用、协议兼容及凭据头边界           |
| 认证包     | OAuth/OIDC、账号隔离、令牌轮换、撤销、关闭顺序与链接白名单 |
| 仓库级生成 | OpenAPI 引用、两端产物同步、元数据、缺失/过期及只读检查    |
| Pi 适配    | 离线验证真实 session 与上下文持久化                        |
| 桌面集成   | 原生窗口、系统交互、后端子进程和安装包运行                 |

连接配置回归覆盖模型引用、默认值、模型关系和协议兼容。后端请求解析与 Web 生成 Schema 的测试覆盖凭据头约束，连接集成测试验证已存配置重载后仍按实例提供凭据，并拒绝含禁用请求头的配置。 [配置解析](../apps/server/test/component/models/connections.test.mjs) · [HTTP 解析](../apps/server/test/component/http/model-parsers.test.mjs) · [Web 生成契约](../apps/web/test/unit/generated-api.test.ts) · [连接集成](../apps/server/test/integration/model-connections.test.mjs) · [协议集成](../apps/server/test/integration/model-protocols.test.mjs)

崩溃恢复测试覆盖正常恢复与恢复启动阶段的超时取消。取消回归用受控 Promise 暂停启动，验证启动结束、服务关闭、目录删除的顺序，并检查取消后不再执行后续恢复操作。监听失败回归暂停引擎关闭，验证目录锁在引擎停止前保持，之后允许服务重新启动。

后端测试按被测入口组织：`component/chat` 验证会话服务与 Store，`component/models` 验证模型配置与操作生命周期，`component/providers` 验证认证适配与凭据文件，`component/infra` 验证受保护文件与 Windows 凭据目录 ACL 权限；组件测试可使用真实 SQLite 与本地 OAuth 夹具。`http` 使用真实 HTTP/SSE 连接；`integration` 按业务主题（`model-connections`、`model-protocols`、`attachments`、`chatgpt`、`agent-workspace`、`lifecycle`、`entrypoint`）覆盖跨模块、进程与生命周期，保留账号退出、上下文恢复和目录锁交接等联动场景。共享夹具放在 `helpers`，测试文件之间不互相导入。测试可以组合多个生产模块，并为持久化与故障注入直接访问模块内部；生产代码不得依赖测试。HTTP 测试覆盖 Host、Origin、Bearer 与预检顺序、路由方法、按需读取正文及大小边界；关闭回归读取 SSE 至正常结束，并核对中断事件。

模型组件测试用受控账号关闭 Promise 验证生命周期所有权：创建成功后并发及完成后的重复关闭只触发一次账号关闭，所有并发调用均等待其完成；创建失败时验证初始化被拒绝且账号仍由调用方清理。断言聚焦关闭效果、完成时机和所有权，不限定 Promise 或异常对象的引用身份。聊天组件继续验证 `ChatError` 类型与业务错误码，HTTP 测试验证所属模块错误的状态和 DTO 映射。

完整边界与错误矩阵由行为所属包维护。后端保留真实存储、应用适配及跨模块覆盖，浏览器和桌面保留客户端状态与宿主集成验证；相同业务经过不同边界时仍有独立价值。同层用例按风险集中维护：连接绑定用例负责显式选择、默认值变化、重启续聊及删除后不回退；配置用例负责脱敏、旧环境凭据隔离、保存失败和生成期间的修改限制。

SSE 快照准备包含异步模型状态读取，回归覆盖准备期间任务结束和客户端断开：返回最新终态，或释放新建订阅，不留下等待中的连接，也不取消模型生成。

生成恢复回归验证 Web 在原回复处自动或手动重连，保持阅读位置和单次提交，并可复制中断的回复。后端验证部分回复持久化、任务不会重跑，以及 SSE 终态和历史快照的结束原因一致。桌面生命周期测试在普通模拟聊天的 SSE 正在传输时终止后端子进程，验证原页面通过 `app://desktop` 重连同一任务、重启次数受限，以及退出应用时停止恢复。原生剪贴板桥由桌面系统交互用例验证。绑定模型修复使用同名端点与不同默认实例，验证状态读取只访问本机服务、显式目录刷新恢复原绑定、发送前后的会话草稿和默认值，以及实例移除后带草稿另开对话。

Web 草稿回归覆盖刷新后恢复输入和附件、保存失败时停止发送、达到等待上限只查询一次，以及双窗口共享草稿和原稿晚到。后端验证首发去重、只读查回与删除后旧请求终止。进程崩溃后，重启服务仍能查回首发，改稿重试复用原会话与任务。场景见 [会话草稿与发送恢复](conversation-drafts.md#验收场景)。

阅读位置回归验证 Web 切换会话时分别恢复中间和顶部，临时调整窗口高度后仍能回到原偏移，回到底部后切回仍跟随最新回复；浏览器层另覆盖流式输出期间向上滚轮立即暂停贴底与模态弹窗打开期间暂缓后台滚动。正文渲染回归在单元测试验证流式块拆分、LaTeX 定界符与货币/环境变量边界、表格序列化与 SVG 清理，在浏览器层验证 KaTeX 公式、主题同步 Mermaid 沙箱预览与不支持语法局部降级、表格复制/全屏及代码块下载，并在生产构建 E2E 核对无 `unsafe-inline` 的严格 CSP 下零控制台报错。

设置浏览回归验证 Web 恢复选中实例、详情标签、供应商和模型搜索、列表滚动及高级设置展开，并覆盖临时扩大视口和窄窗分类切换。离开确认验证表单和默认模型草稿、切换供应商及浏览器前进后退，检查表单修改时阻止重载，恢复原值后允许重载。Electron 验证 renderer 阻止重载时出现原生确认，取消保留原页面，放弃后重新加载。

Ashore 界面验收以 v49 为参考。Web 检查 `1440×960` 浅深色首页、`390×844` 抽屉与消息列，以及 `390×460` 下长草稿滚动、横向附件条的键盘操作与发送。侧栏回归覆盖拖拽和键盘调宽、刷新恢复、清除搜索与设置往返后的滚动位置。设置搜索覆盖键盘定位、打开高级字段和未保存离开确认。字体回归检查首页只请求常用中文子集，生僻字触发完整字库回退。失败现场截图与错误上下文由测试框架自动写入 `.cache/`（`vitest-attachments/`、`playwright-results/`、`playwright-integration-results/`）。桌面冒烟验证 renderer 隔离、字体加载，以及原生最小窗口的导航和一轮 `app://desktop` 聊天往返。桌面主题用例验证原生显示模式与窗口、页面同步以及重启恢复。

工作台的精确断点、分数宽度和面板取值范围集中在[布局单元测试](../apps/web/test/unit/workbench-layout.test.ts)验证。浏览器选取能触发布局切换的代表性窗口，检查[侧栏](../apps/web/test/browser/chat-sidebar.test.tsx)和[审阅台](../apps/web/test/browser/chat-workbench.test.tsx)的实际占位、分隔条读数、偏好恢复与抽屉互斥。[项目弹窗测试](../apps/web/test/browser/project-dialog.test.tsx)覆盖取消目录选择后返回导航的键盘焦点。[布局端到端测试](../apps/web/test/e2e/shell-layout.spec.ts)覆盖跨刷新恢复和拖拽中断。

组件适配用 Chromium 比较变化前后的实际位置。悬停标题时检查文字和菜单，发送状态切换时检查按钮右边缘，滚动条出现时检查正文和输入栏对齐。验证窄栏时要确认次要文字已收起，宽窗口中打开分栏也可能触发这种状态。[模型选择器测试](../apps/web/test/browser/model-picker.test.tsx)在临界宽度和略窄的宽度同时核对列表方向与浮层位置。侧栏与工作台测试另在紧凑临界宽度和窄屏高/矮窗下核对顶栏、抽屉、输入栏与消息区留白的同步切换。

置顶排序回归验证旧库按原列表迁移、v7 手动顺序保留、稀疏排名调整、事务回滚、相对移动与过期目标，并核对重新打开数据库后的顺序。Web 覆盖插入线、取消拖拽、键盘焦点、搜索限制、触屏边缘滚动及冲突后刷新。

重新生成回归核对原提问和回复 ID 保留、新任务幂等、跨操作的键冲突和过期来源拒绝。Pi 使用模拟提供商核对原生上下文与重开引擎后的分支。Web 覆盖生成失败后重新生成、快照丢失时重试、草稿保留及旧 SSE 连接向新任务交接。

附件回归通过本地模型端点核对文本和 PNG 实际载荷，覆盖会话绑定的图片能力、附件限额、原字节幂等比较、重启后原位重新生成和历史元数据。Web 验证通过文件输入添加附件、移除、仅发送附件和快照丢失后的原请求重试。

自动标题回归覆盖标题提取和长度上限、仅发送附件、手动命名和幂等提交。Web 使用真实服务验证顶栏与侧栏同步。

后端项目回归验证数据库迁移、目录去重、项目元数据持久化，以及目录失效后的会话限制和元数据编辑。Web 用桌面桥夹具验证取消选择后保留输入、刷新后恢复项目草稿并迁移旧徽标、首发接纳前的会话状态，以及搜索和取消置顶归位。[桌面目录选择回归](../apps/desktop/test/project-picker.test.mjs)覆盖选目录、确认与取消、重复目录和编辑项目，并从同一用户资料重启 Electron 验证元数据与草稿的恢复。

项目 Agent 的 Runtime 测试使用临时项目验证路径边界、配置点文件放行与敏感凭据黑名单、目录联接、UTF-8 行号、`find_files` / `search_text`（glob、正则、大小写与忽略目录）和读取预算。Windows 测试覆盖多处编辑、自动创建缺失父目录、256 KiB 大文件创建/编辑/删除截断预览、并发写入、BOM、换行、访问控制规则、Node `.cmd` shim 无 shell 直启、受控 `.cmd` 参数元字符拒绝、白名单环境变量与头尾输出截断。

代码与 Markdown 补丁审阅回归共用[断线重连示例](../apps/web/test/helpers/reconnect.ts)：[单元测试](../apps/web/test/unit/diff-review.test.ts)验证变更块行号与完整性、智能行配对与中英文词级差异、TS/Markdown 作用域标题提取、残缺 Markdown 拦截及审阅台分组导航投影；[浏览器测试](../apps/web/test/browser/diff-review.test.tsx)验证语法与词级归并高亮、纯新增文件降噪、吸顶作用域条与上下文折叠、自动换行持久化、并排同步横滚、切布局行锚定、`J/K` 导航、GFM 表格与 Callout 渲染对照、窄栏并排宽幅引导、通用宽幅弹窗（代码并排、Markdown 双屏及窄屏降级、待审批操作、非补丁新审批焦点交接与 LIFO `Escape` 退栈）。

后端验证停止与重启后的步骤、200 步调用上限、5 分钟空闲看门狗（持续推进刷新计时、工具执行与等待审批期间暂停计时、完成或拒绝后无响应中止）、重复审批、`supersedeRunId` 直接追问取代（含待审批转 `superseded`、流式部分文本保留、过期目标拒绝及 `applying` 并发保护）和 ChatGPT Responses 工具结果回传，并使用本地 Chat Completions 夹具验证编辑和每条命令分别审批。批准执行的命令能读到刚修改的文件，结束后保留补丁、结构化命令（含 `via`）与截断终端输出。Windows [后端生命周期回归](../apps/server/test/integration/lifecycle.test.mjs)在创建文件待审批时终止服务，验证重启后步骤中断、旧审批失效、模型调用仍为一次且目标文件未创建。Web 单元与浏览器层覆盖左对齐回合分组、并排 diff 配对、执行轨只读折叠（含 `find_files`）、正文末变更文件回执（同文件合并、按改动量排序与展开定高滚动、窄容器自适配）、随行审阅台（桌面分栏拖拽与窄屏抽屉、同项多版本切换、行内/并排切换、截断警示条、新建目录提示、命令启动方式与输出回看）、浮离停靠条及 `applying` 保护下的直接追问；E2E 验证命令参数和删除补丁预览、审批 ID、SSE 与 HTTP 响应的两种到达顺序、刷新后的补丁回看与流式直接追问跨刷新持久化。重连时保留创建补丁并禁用审批，收到中断快照后移除审批预览、显示步骤已中断，并恢复发送。Web 也覆盖快照读取失败时的过期审批和断线期间结束的命令。

通用连接测试使用本地四种协议上游与真实 Pi，覆盖前端配置 API、手填模型、目录发现、独立测试、字面值凭据、不回显、无认证、跨连接隔离、配置保存失败、取消与重启续聊。测试目标无效时也必须释放更新互斥，后续操作仍可执行。浏览器集成从空配置添加自定义提供商、测试、聊天、编辑与重载恢复，检查密钥不进入浏览器存储及移动端表单；验证缺少凭据和模型时的提示、保存及测试进行中的状态，以及保存期间不能误关表单。ChatGPT 登录仅在订阅预设和账号详情中出现，切换供应商时授权仍能完成。旧环境模型凭据被忽略，不承接为配置兜底。安全回归对四种协议的真实生成与连接测试返回跨源 307，并覆盖改变请求方法的 303，确认目标服务没有收到任何请求；401、429、404 生成失败保留分类错误码且不泄漏上游内容。

ChatGPT 测试使用本地 OAuth/Responses 服务及真正签名的 ID token，不读取用户凭证或访问真实模型。认证包覆盖 JWKS 身份校验、注册复用、权限不足、取消/超时与令牌轮换；多账户回归验证按 ID 解析凭据、失败只影响指定账户，退出一个账户时另一个仍可用。后端组件验证凭据文件、应用名称、运行时模型过滤、生成限制与错误类型转换。HTTP 集成覆盖 `PUT /model` 的完整目标、无效模型不改变原选择、真实 Pi、SSE、重启续聊和失败不回退 API Key；未选中账户的连接测试不写会话或切换目标，修改默认选择后，已绑定会话继续使用原账号令牌与原生上下文，新会话使用新选择；两个 ChatGPT 实例同时生成时，退出其中一个只取消它的任务。混合连接回归覆盖登录成功、取消、失败、超时、重启与迟到响应都保留原目标，显式选择保存失败保留原连接和有效凭据，注销非活动账户不取消其他连接任务，注销活动账户仍取消其任务；其他实例的授权过程不暂停当前实例。

认证包的 [生命周期测试](../packages/chatgpt-auth/test/lifecycle.test.mjs) 使用可控内存存储和 [OAuth 夹具](../packages/chatgpt-auth/test/helpers/oauth.mjs)，不依赖 Pi 或应用实现；保存失败、关闭等待和重新创建认证服务均通过存储接口验证。后端的 [适配测试](../apps/server/test/component/providers/chatgpt-provider.test.mjs) 使用真实凭据文件，保留现有 v2 缓存兼容性，并验证调用方取消期间两个账号并发刷新的文件重读与服务重建；注入凭据写入失败后核对原文件、重试保存和重建后的替换令牌，确认不重复刷新旧令牌。临时刷新错误保留原文件，终止性错误清除令牌并持久化重新授权状态，重建服务后状态仍一致。后端 OAuth 夹具复用认证包夹具，补充 Pi 支持的模型和 Responses 流供 HTTP、浏览器集成使用。

数据格式回归覆盖旧模型连接文件、旧 ChatGPT 凭据文件、无版本及旧版 SQLite 数据库，以及未来版本数据库；验证拒绝打开时不改写原文件和记录。当前格式的模型、凭据、会话绑定和原生上下文在重启后保留；演示会话不能切换到真实模型续聊。

认证包的授权生命周期回归用受控 Promise 暂停退出、令牌刷新和回调监听启动：退出期间拒绝同实例重新授权，其他实例仍可申请；关闭时拒绝排队登录、关闭启动中的监听器，同时确认已开始的令牌轮换完成保存。退出中的关闭分别等待任务停止、远程撤销和凭据保存，退出失败也会释放等待。后端另保留双服务重启回归，验证关闭与目录锁交接后其他账号和新实例均保留。受控并发用例清理前等待相关异步操作结束。

[依赖边界回归](../scripts/checks/test/dependency-boundaries.test.mjs) 归属仓库级测试，在隔离目录中使用仓库的导入规则，检查认证包、连接核心、后端核心、Runtime、Web 和桌面对 SDK 与包子路径的限制。该组测试允许后端内部路径交由模块守卫处理，避免在 lint 中重复维护内部依赖方向。`pnpm run test:boundaries` 单独执行，根目录 `pnpm test` 仅执行一次，CI 也显式运行；认证包测试不再重复承载这组规则。

[后端模块边界回归](../scripts/checks/test/server-modules.test.mjs)、[前端模块边界回归](../scripts/checks/test/web-modules.test.mjs) 与 [前端样式与令牌边界回归](../scripts/checks/test/web-styles.test.mjs) 同属 `test:boundaries`，分别检查真实 `apps/server/src` 与 `apps/web/src`，并用隔离夹具验证允许和禁止的依赖、公开入口、类型导入、重新导出、动态导入、静态资源与路径别名，以及前端主题对称性、OKLab 混色、`--color-*: initial` 与单旋钮 `--radius`、`@theme inline` 同名颜色映射、自定义死令牌、零 `@apply`、禁止原生 `<dialog>`、基础层零反向样式依赖、共享 `@keyframes` 归属与模块私有 CSS 封装。循环检查同时覆盖模块聚合后成环但文件图无环的情况，以及模块内部的类型环、动态导入环。依赖方向分别以 [整体架构](architecture.md#模块与依赖)、[后端与运行时架构](backend-architecture.md#1-后端模块分层与单向依赖) 与 [前端架构](frontend-architecture.md#1-模块分层与单向依赖) 为准；`pnpm run check:server-modules`、`pnpm run check:web-modules` 与 `pnpm run check:web-styles` 执行源码检查，`pnpm run check` 也包含它们。入口文件、模块目录、设计令牌或公开 API 变化时同步维护规则与相应夹具，不通过排除生产文件或忽略类型依赖放行。

直接选择回归覆盖同供应商多实例、显式选择、默认值改变、重启和目标实例移除：重启后新会话仍采用保存的默认值，已绑定会话保留原目标；删除非默认实例时其他默认模型仍可用，但失效绑定不回退；删除默认实例时清空默认值和对应凭据。端点删除分别覆盖无其他实例和仍有其他实例两种情况；后者在重启后仍不自动选择备用实例，失效会话不转发请求，保留实例的已绑定会话仍可使用原凭据与原生上下文续聊。

并发与失败回归覆盖会话快照与选择的一致性、不同客户端切换空会话后的目标校验、ChatGPT 测试期间同实例退出和重新授权、不同账号同时刷新令牌及其他账号退出期间仍可取令牌，以及删除账号时两份文件分别保存失败后的重试。受控连接测试与目录发现验证不同实例的配置操作不会被远端请求阻塞，发现结果不会覆盖其他实例已保存的变更，关闭会等待在途测试。连接测试的认证及权限失败只更新对应账号。浏览器验证迟到的模型元数据不会覆盖较新结果，发送使用界面显示的目标；删除部分失败后刷新默认值，登录启动失败后复用新实例，保存成功但刷新失败时关闭表单并提示。账号授权中和更新中的状态及同邮箱实例的显示区分也有覆盖。

Web 验证聊天页初次加载不读取连接配置，展开快捷选择器后才读取脱敏实例和所选 ChatGPT 模型缓存，不调用模型；进入独立设置页后只有一次统一连接状态读取。覆盖设置路由刷新、前进后退、草稿保留和生成不中断。实例列表浏览、登录、保存和测试都不切换默认值，点击“设为默认”才提交，定向注销后状态一致。登录恢复回归分别验证轮询、取消遇到 `404 login_not_found` 后结束旧尝试并重新登录，以及临时错误时保留进行中的登录。真实浏览器、后端及 Pi 的集成在授权中于同一端口重启后端，验证页面不刷新、跨聊天与设置页保留草稿、重新授权后完成两轮上下文聊天；保留授权进度刷新恢复、历史重载和退出检查，并区分添加账户与重新授权的请求。快捷选择回归覆盖实例与模型选择、取消浏览、空会话原地修改、失败后保留草稿并重试，以及已有会话切换后保留历史、使用新实例凭据且不转发旧上下文；验证默认值不变、迟到快照不覆盖新选择、生成期间禁用、移动端弹层、深色模式和 ChatGPT 账号的缓存目录。后端同时验证空会话选择更新的序号、无效选择回滚及绑定后拒绝修改。桌面测试验证设置路由与刷新后的 IPC，以及受限的系统浏览器入口。

Web 使用真实会话选择验证常用模型、跨实例搜索、切换提供商标签后重置高亮、图片附件筛选、思考等级选择（默认 `medium`、跨模型裁剪、会话内与锁定项目内按轮次切换）、思考过程流式展开与自动折叠及刷新恢复、高级设置中的思考能力模型与思考参数格式、Enter 选用和 Esc 焦点恢复，并覆盖无匹配时 Enter 保留草稿、未授权实例过滤、目录失败重试与连续滚动目录。

模型查询回归按目录取消与重新展开、首次及后台失败恢复、账号退出、写入后旧响应隔离四条流程组织。首次读取失败会结束加载状态，重开设置后可恢复；后台目录校验失败会显示错误且不被操作成功提示遮住，快捷选择器禁用失效目录。收起弹层和退出账号会中止在途目录读取，取消不作为错误缓存；刷新成功的目录不被旧读取覆盖，缺失的默认模型不自动替换。现有实例浏览流程同时验证浏览器报告离线时本机 API 仍可读取、设置页与快捷选择器共享目录缓存，以及迟到的其他账号目录不恢复已退出账号的模型，也不修改默认值。

Pi 代理回归使用独立 Node 进程和真实本地 HTTP 代理，验证 SDK 初始化前后都经过环境代理或动态 `resolveProxy`（含 PAC 解析、来源脱敏、回环绕过、重定向拒绝、热切换、挂起取消及环境变量优先）；桌面[系统代理回归](../apps/desktop/test/proxy.test.mjs)通过真实 Electron 会话代理验证主进程 IPC 解析、运行时热切换、回环直连以及 ChatGPT OAuth 回调后的令牌交换经代理转发；均不替换 `fetch` 或访问外网。

自动化测试不覆盖真实提供商网络连接；页面恢复测试不验证操作系统原生崩溃事件投递。

真实账户验收直接在界面连接 ChatGPT：在系统浏览器授权计划使用，选择账户和模型并点击“使用此模型”，连续发送两轮消息，重启应用后续聊，查看 ChatGPT 用量设置，再验证退出和重新授权。检查真实上游成功前，不将模拟授权测试视为订阅可用性的证明。网络、账户/工作区政策及上游权限失败应记录实际状态，不关闭 TLS、绕过站点验证或改用 API Key。

`pnpm run test:server` 通过 Turborepo 在运行后端测试前执行并缓存 `check:server-api` 与类型检查：先执行 Spectral，再检查 OpenAPI 与后端生成产物是否一致，不修改契约或生成物。仓库级 [后端生成回归](../scripts/codegen/test/server-api-generation.test.mjs) 在隔离副本中修改外部路径和 Schema，验证引用解析、类型、校验器、路由、版本与前端表单约束随之改变，并拒绝无法解析的引用。[前端生成回归](../scripts/codegen/test/client-generation.test.mjs) 与后端生成回归覆盖每个产物的缺失、过期、可重复生成及只读检查，包含输出目录尚不存在的情形。[客户端运行时回归](../apps/web/test/unit/generated-api.test.ts) 检查前端打包不加载后端源码或 Ajv 校验器。

后端 [聊天输入测试](../apps/server/test/component/http/chat-parsers.test.mjs) 和 [模型请求测试](../apps/server/test/component/http/model-parsers.test.mjs) 保留 UTF-16 长度与 trim 顺序、请求头结构与安全限制及嵌套模型引用规范化；内部契约测试保留生成的 Schema 校验行为。HTTP/SSE 响应的必填字段、版本、公开字段剔除、登录状态和跨字段标识一致性由前端 Fetch/Zod 与 SSE 测试维护；模型关系与唯一性由连接领域和生成的 Zod Schema 测试覆盖。HTTP/SSE、供应商及 OAuth 集成夹具直接校验实际响应和事件，保留 GET 只读、不调用上游及状态错误优先级的回归。

认证包的 [URL 测试](../packages/chatgpt-auth/test/links.test.mjs) 通过公开 `links` 入口集中覆盖链接白名单的有效与拒绝输入；Web 和桌面回归只验证合法调用、非法调用及各自的执行边界，不重复 URL 输入矩阵。[Web 平台测试](../apps/web/test/unit/platform.test.ts) 验证 `openExternalUrl` 的地址检查与安全窗口参数；[桌面外链与 IPC 安全回归](../apps/desktop/test/ipc-security.test.mjs) 验证主进程执行校验后才调用系统浏览器，并覆盖窗口导航与 IPC 来源校验。原生桥接口由类型检查覆盖，主题行为由现有[桌面主题](../apps/desktop/test/theme.test.mjs)与 [Web 界面](../apps/web/test/e2e/shell-layout.spec.ts)回归承接。依赖边界测试仅针对 `links` 例外保留允许导入、认证主入口及未公开子路径拒绝的回归，纯链接入口只保留一个认证实现依赖的拒绝用例。

## 交付验证

发布前需在 Windows 显式运行以下命令；该验证不在常规 `pnpm test` 或 CI 中：

```powershell
pnpm run test:desktop:packaged
```

该命令通过桌面工作区的 `pretest:packaged` 准备 `win-unpacked` 应用，并复制到仓库外。测试验证无系统 Node 时可运行、重启能读取历史、退出清理后台进程，以及包内 Pi 和 ChatGPT 认证依赖可离线加载。NSIS 安装与卸载、签名和更新按任务需要另行验证。
