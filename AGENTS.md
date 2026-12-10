# AGENTS.md

## 项目约定

- HTTP 契约以 [OpenAPI](api/openapi.yaml) 为源头；修改契约或生成配置后运行 `pnpm run generate` 同步产物，禁止手改生成文件。
- 全仓静态检查入口为 `pnpm run check`，全仓测试入口为 `pnpm test`（日常优先按影响范围定向验证）。
- Web 测试按三层金字塔组织，新增或调整用例遵循 [Web 测试分层与选层原则](docs/testing.md#web-测试分层与选层原则)，优先落在 `unit/` 或 `browser/`，仅跨刷新、构建产物或多窗口场景放入 `apps/web/test/e2e/`；需穿透真实后端、Pi 与 OAuth 回调的跨端集成场景放入仓库级 `test/integration/`。
- 前端 UI 设计与修改遵循 [DESIGN.md](DESIGN.md) 及「一致性优先、位置零跳变」原则：样式采用 Tailwind v4 + 标准 `shadcn/ui` 令牌架构（[theme.css](apps/web/src/styles/theme.css) 采用 3 种子色 `--seed-bg` / `--seed-fg` / `--seed-accent` OKLab 单源派生，直接输出标准 `shadcn/ui` CSS 变量、少量作用域扩展与对称 `[data-contrast='strong']` 覆写；[global.css](apps/web/src/styles/global.css) 清零默认调色板 `--color-*: initial`、以单旋钮 `--radius` 派生圆角阶梯并经 `@theme inline` 同名桥接颜色令牌，搭配 `tw-animate-css` 与 `shadcn/tailwind.css`），常规布局与状态变体优先在 TSX 中使用 Tailwind 语义工具类及 `apps/web/src/components/ui/`（纯净 `shadcn/ui` · `base-nova` / `@base-ui/react` 原语，非必要不修改官方源码，禁止塞入业务私有变体或结构枚举）、`apps/web/src/components/composite/`（项目复合组件与业务扩展），仅跨文档/复杂伪元素/容器查询/原生滚动条/Markdown 正文等纯原生 CSS 保留在 [primitives.css](apps/web/src/styles/primitives.css) 与薄逃生舱样式表中（全仓样式表禁止 `@apply`）；弹窗、确认框、抽屉与浮层统一走 Base UI Portal 单一浮层栈（禁止直接使用原生 `<dialog>`）；新增基础组件遵循 [components.json](components.json)（`base-nova` / `@base-ui/react`，禁止混入 Radix 依赖），并满足生产严格 CSP（`style-src 'self'`，无运行时 `<style>` 注入）；动态文案、状态切换、异步更新与浮层不得引发锚点及周边元素位置跳变（文本 `min-w-0` 截断/限行且控件 `shrink-0`、动态数字 `tabular-nums`、状态预留槽位、浮层脱离文档流、交互态不改盒模型尺寸）。日常迭代以本约定、[DESIGN.md](DESIGN.md) 及 [UI 布局一致性与稳定性](.agents/skills/ui-layout-stability/SKILL.md) 为准，仅在明确要求全新视觉探索或整体改版时结合 `frontend-design`。
- 前端兼容基线（Browser Support）：桌面端（Electron）与独立 Web 端共用 `apps/web`，默认以 `Baseline Widely Available` 为无降级安全基线；允许使用 `Baseline Newly Available` 及仅影响视觉表现的现代特性（如 `@starting-style`），前提是可通过 `@supports`/特性检测或自然回退实现渐进降级且不影响核心功能；禁止为新特性引入第三方 Polyfill 依赖，且日常改动不借机大面积重写未触及的既有稳定实现。
- 文档编写与维护遵循「通俗直白、与代码解耦」原则：[DESIGN.md](DESIGN.md) 及 `docs/` 文档应面向读者平实清晰地说明长期稳定的设计原则、概念模型与边界，避免晦涩术语黑话与长句嵌套，复杂规则辅以简短直观示例；不在文档中重复抄录源码里的易变数值（如具体色值、像素、比例或动态计数）或过细实现细节，具体刻度以源码和门禁为权威源并附链接索引。
- 已启用 [测试基线维护](.agents/skills/test-baseline-maintenance/SKILL.md)、[文档基线维护](.agents/skills/documentation-baseline-maintenance/SKILL.md)、[UI 布局一致性与稳定性](.agents/skills/ui-layout-stability/SKILL.md) 与 [Electron 桌面安全与窗口壳](.agents/skills/electron-desktop-guardrails/SKILL.md) 技能。
- 工具、测试与构建输出沿用 `.cache/`、`.turbo/`、系统临时目录、`out/`、`dist/`；`.agent-tmp/` 已由 [.gitignore](.gitignore) 排除。

## 参考

- 视觉语言、色彩语义与组件形态边界见 [DESIGN.md](DESIGN.md)，样式与设计令牌门禁见 [前端样式检查](scripts/checks/web-styles.mjs)。
- 全局协作、配置归属和生命周期参见 [整体架构](docs/architecture.md)，前端模块分层、组件与样式工程参见 [前端架构](docs/frontend-architecture.md)，后端模块、Runtime 与工作区安全边界参见 [后端与运行时架构](docs/backend-architecture.md)，依赖边界见 [.oxlintrc.json](.oxlintrc.json)、[后端模块检查](scripts/checks/server-modules.mjs) 与 [前端模块检查](scripts/checks/web-modules.mjs)。
- HTTP 契约源头见 [OpenAPI](api/openapi.yaml)，生成与 HTTP/SSE 语义见 [前后端协议](docs/protocol.md) 与 [前端客户端生成](docs/api-client-generation.md)，原生桥见 [原生桥契约](packages/native-bridge/src/index.ts)。
- 环境、运行、构建与测试参见 [README](README.md)、[根脚本](package.json)、[构建与交付](docs/build-and-delivery.md) 和 [测试指南](docs/testing.md)。

<!-- BEGIN SHARED RULES (source: agent-kit@v1.0.0; do not edit manually) -->

## 交流

- 遵循格赖斯合作原则及四项会话准则：信息充分而不冗余，论述真实且有依据，回应紧扣问题，表达清晰有序；不以简洁为由牺牲准确性和必要深度。
- 保持输出给用户的内容通俗易懂，条理和逻辑清晰，避免过度简化和术语堆砌；说明复杂概念、流程或结构时，可辅以具体示例或简洁图示，简单场景直接给结论，避免过度解释。

## 开发

- 保持代码实现简洁，避免冗余、重复和过度设计。
- 按职责划分模块，减少模块间耦合；保持单向依赖，避免循环依赖，只导出调用方需要的接口。
- 存在权威契约、Schema 或代码生成源时，修改源文件并重新生成产物，禁止手改生成文件。
- 功能迁移时同步清理无用代码和样式，更新相关文档。
- 仅做与本次变更直接相关的必要小范围重构；范围外的高价值架构改进，说明问题、预期收益和影响范围，不自行扩大修改范围。

## 测试与文档

- 影响行为、契约或测试风险的变更及测试整理，若仓库启用 `test-baseline-maintenance` 技能则按其审查并维护相关测试，涵盖受影响的只读行为约束；类型、lint、模块边界和格式检查按项目质量门禁执行。
- 独立文档任务及系统变更涉及的文档，若仓库启用 `documentation-baseline-maintenance` 技能则按其审查与维护。

## 工作规范

- 执行命令或脚本前用一句话说明工作步骤和目的；同一批独立的只读检查可合并说明，写入操作需提前说明目标和影响。
- 涉及代码修改、命令验证或脚本执行的任务，最终回复记录关键结果、验证情况和复现命令，并说明本次新增或使用的临时脚本及其用途。

### 命令执行

- 优先使用工具支持且含义清楚的完整命令名和参数名；跨目录查找优先使用 `git ls-files` 或专用搜索工具，避免递归进入依赖目录（如 `node_modules`、`.venv`、`target`）。
- 一次 Shell 调用只完成一个工作步骤，不得用 `;`、`&&`、`||`、`if ($?)` 等串联多步。
- 同一目的且数据流向清楚的管道算一步：默认最多两条命令；仅用于只读筛选、汇总或格式化时可用三条，每条只做一件简单的事。
- 互不依赖的只读命令分别调用、并行执行；有依赖的步骤按顺序执行。
- 探查和修改分开执行：修改前用只读命令或工具预览确认目标；修改脚本在写入目标前核对参数、目标路径和原内容。
- 单个工作步骤需要分支、显式循环、嵌套脚本块、多层正则或其他难以复核的逻辑，或需通过 `python -c`、`bash -c`、heredoc 交给解释器执行时，按「临时脚本」写成脚本文件再执行。

### 临时脚本

- 优先复用仓库已有脚本；续作同一任务时可复用本任务临时脚本，执行前核对参数、目标路径和写入范围。
- 脚本开头写明用途、运行目录、参数、读取路径、输出位置及一条可直接运行的示例命令；涉及写入时说明目标路径和覆盖行为。
- 脚本按「检查输入 → 执行操作 → 报告结果」组织；文件名和变量名应能说明用途，关键操作单独成行。
- 为关键步骤加注释说明判断原因和特殊情况处理；报错时指出失败步骤和相关路径。
- 临时脚本的存放、复核和后续处理遵循 [临时产物管理](#临时产物管理)。

### 临时产物管理

- 工具、测试与构建的短期输出沿用项目既有目录（如系统临时目录、项目缓存与标准构建目录），仅在工具支持且兼容项目约定时才重定向输出，不破坏标准构建目录与共享缓存；不将临时产物放入仓库根目录或源码、测试、文档目录，且不得纳入提交。
- 按任务在当前 Git worktree 根目录（非 Git 项目则在工作区根目录）创建 `.agent-tmp/<timestamp>_<task-slug>_<short-id>/`，存放 Agent 管理的脚本、日志、报告与截图：`timestamp` 为 UTC 创建时间（`YYYYMMDDTHHmmssZ`），`task-slug` 为简短小写 kebab-case，`short-id` 用于避免冲突；首次使用前确认 `.agent-tmp/` 已加入 `.gitignore`。
- 不同独立任务使用各自目录保持隔离；同一任务续作复用原目录并保留创建时间；目录内并发执行时通过独立文件名或执行子目录避免覆盖。
- 按需在任务目录下分子目录，不引入无实际需要的嵌套、元数据文件或生命周期设施：`agent/`（草稿、分析笔记、临时脚本）、`build/`（编译与中间构建产物）、`run/`（执行输出、测试结果、覆盖率、截图与验证数据）、`logs/`（各类日志）。
- 完成任务前复核临时产物：有复用或交付价值的成果先移至合适的永久位置，再清理本任务创建且不再需要的临时文件；保留活跃执行或未完成、可续作任务所需产物。
- 未经明确授权不得删除用户创建、共享或归属不明的临时产物，不以目录年龄判断任务是否已结束；临时产物中不得写入真实凭据，日志与诊断输出保存前按 [安全与凭据](#安全与凭据) 脱敏。

## 安全与凭据

- Agent 不主动读取、复制、输出或记录真实凭据（如令牌、API Key、Cookie、`Authorization` 头、密码、私钥、敏感 `.env` 值及敏感个人数据），不将其纳入版本控制或 Agent 临时产物；不为寻找凭据而遍历环境变量、凭据存储或敏感配置。排查使用配置结构、变量名、示例或脱敏信息，测试使用虚拟凭据。
- 认证沿用已授权工具的机制并使用最小权限；凭据由工具或受信任的执行层管理，诊断信息在返回或保存前由该层脱敏。Agent 不通过命令行参数、环境变量或临时文件中转真实凭据。
- 超出已有授权范围的敏感或破坏性操作须先确认；所需权限、凭据或隔离能力不可用时说明限制，不绕过访问控制或削弱安全边界。
- 规则文档和 Git 忽略规则不能替代安全边界；凭据隔离由操作系统权限、沙箱或独立工具授权等机制落实。

<!-- END SHARED RULES -->
