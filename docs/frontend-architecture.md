# 前端架构

本文档说明 Ashore 前端（`apps/web`）的模块边界、组件与样式分层、跨端交互壳及状态数据流，面向前端开发与代码评审。

- 视觉语言、配色语义、字体排版与审美边界见 [DESIGN.md](../DESIGN.md)
- 系统全局架构、桌面宿主与运行生命周期见 [整体架构](architecture.md)
- 后端模块、Agent Runtime 与工作区工具安全边界见 [后端与运行时架构](backend-architecture.md)
- HTTP 客户端生成与查询约定见 [前端客户端代码生成](api-client-generation.md)
- 草稿持久化、首发接纳与发送恢复见 [会话草稿与发送恢复](conversation-drafts.md)

## 1. 模块分层与单向依赖

`apps/web/src/` 按「根入口 → 应用外壳 → 业务特性 → 公共基础层」单向分层，根目录仅保留 `main.tsx` 与 `env.d.ts`。跨模块引用统一经过各自的 `index.ts` 公开入口，禁止穿透内部私有子目录或反向依赖。

```mermaid
flowchart TB
  Entry["entry (main.tsx)"] --> App["app (顶层装配与无业务外壳)"]
  Entry --> Dev["features/dev (仅开发态调试工具)"]
  Entry --> Styles["styles (统一样式入口)"]
  App --> Features["features (chat / workbench / settings / models / mcp / acp)"]
  Dev --> Components
  Dev --> Api
  Dev --> Platform
  Dev --> Lib
  Features --> Components["components (ui / composite / 图标)"]
  Features --> Api["api (生成客户端与 Fetch 传输)"]
  Features --> Platform["platform (Electron / Web 适配)"]
  Features --> Lib["lib (纯工具与主题引擎)"]
  Components --> Platform
  Components --> Lib
  Api --> Platform
```

| 前端模块             | 职责                                                                                                                               | 允许依赖的前端模块                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `entry`              | 根入口 `main.tsx` 与环境声明 `env.d.ts`                                                                                            | `app`、`styles`、`features/dev`                                                                                                |
| `app`                | 顶层装配、错误边界、全局对称单顶栏与纯侧栏框架外壳（`app/shell/`）                                                                 | `features/chat`、`features/workbench`、`features/mcp`、`features/models`、`features/settings`、`components`、`platform`、`lib` |
| `features/settings`  | 居中双栏设置弹窗、哈希路由、离开守卫、设置搜索、通用、快捷键与关于页                                                               | `features/acp`、`features/mcp`、`features/models`、`components`、`api`、`platform`、`lib`                                      |
| `features/chat`      | 会话与项目历史、消息流、草稿持久化（`storage/`）、事件流（`run-events.ts`）与状态编排（`state/`）                                  | `features/workbench`、`features/acp`、`features/mcp`、`features/models`、`components`、`api`、`platform`、`lib`                |
| `features/workbench` | 右侧完整工作台（审阅 / 文件 / Git / 预览 / 运行 / 底部输出抽屉）、产物投影、工作区只读查询与引用序列化                             | `components`、`api`、`platform`、`lib`                                                                                         |
| `features/dev`       | 仅开发态（`DEV` 且非 `test`）加载的顶栏分支徽标、内存演示数据拦截与调试浮层，生产构建静态剔除                                      | `components`、`api`、`platform`、`lib`                                                                                         |
| `features/acp`       | 本地 ACP 外部代理预设表单、连通性探测、运行态保护与项目输入栏执行代理选择器                                                        | `components`、`api`、`platform`、`lib`                                                                                         |
| `features/mcp`       | MCP 服务器全局管理、脱敏凭据表单、连接测试/重连、逐工具开关、项目默认清单与输入栏多选器                                            | `components`、`api`、`platform`、`lib`                                                                                         |
| `features/models`    | 模型快捷选择、统一模型来源列表、单栈下钻详情、端点/ChatGPT 账户管理与目录缓存                                                      | `components`、`api`、`platform`、`lib`                                                                                         |
| `api`                | OpenAPI 生成客户端/Zod Schema/元数据与统一 Fetch 传输层                                                                            | `platform`                                                                                                                     |
| `components`         | 跨业务复用的纯净基础原语（`components/ui`）、项目复合组件（`components/composite`，含 Markdown / Diff / 源码阅读器）、浮层栈与图标 | `platform`、`lib`、`assets`                                                                                                    |
| `platform`           | Electron 原生桥接与独立 Web 宿主能力适配                                                                                           | 无                                                                                                                             |
| `lib`                | 纯前端工具（含代码高亮、Diff 与 Markdown 对照解析、路径展示、共享 `AgentId` 解析）、主题派生引擎与通用 DOM/滚动 Hook               | 无                                                                                                                             |

上述单向依赖、公开入口、静态资源引用与循环依赖（含聚合模块环、类型环与动态导入环）由 [前端模块检查](../scripts/checks/web-modules.mjs) 自动验证（`pnpm run check:web-modules`）。

## 2. 组件分层与浮层栈

### 2.1 `components/ui/` 与 `components/composite/` 分界

- **`apps/web/src/components/ui/`（纯净原语层）**：基于 [components.json](../components.json) 维护的标准 `shadcn/ui`（`base-nova` / `@base-ui/react`，禁止混入 Radix 依赖）基础组件。**非必要不改动官方源码**，禁止塞入业务私有变体或结构枚举，仅允许三类全站级必要改动：
  1. **宿主壳与浮层栈硬边界**：桌面窗口栏安全区避让（`--chrome-top`）、确定性层级刻度（`--z-*`）与后进先出 `Escape` 栈（[modal-stack.ts](../apps/web/src/components/modal-stack.ts)）；
  2. **全站无障碍与触控底线**：经 WCAG AA 校准的前景/危险文字色、键盘聚焦轮廓与触摸屏可点击行高；
  3. **上游模板真实 Bug 修复**。
- **`apps/web/src/components/composite/`（项目复合层）**：承载跨业务复用的组合形态与产品骨架（如双栏弹窗 `SplitDialog`、命令面板 `CommandPalette`、分段控件、单选卡、搜索框、密码框、复制按钮、状态点/横幅、空态以及设置/表单骨架），以及不适合放入官方原语的自定义扩展。
- **按需统一出口**：业务代码统一从 [components/index.ts](../apps/web/src/components/index.ts) 导入，不深引子文件路径，也不提前导出零调用接口。

### 2.2 Base UI 单一浮层栈

- 全站弹窗、确认框、抽屉、命令面板、下拉菜单、右键菜单、选择器（Base UI `Select` / `Combobox`）、Popover（含宽屏轮次导航 `TurnRail`）与 Tooltip 统一经 Base UI Portal 渲染，禁止直接使用原生 `<dialog>`。
- 所有可由 `Escape` 关闭的浮层均接入 [modal-stack.ts](../apps/web/src/components/modal-stack.ts) 的 `useOverlayOpenChange`，保持后进先出（LIFO）退栈隔离（例如在设置弹窗内展开下拉框时，首次按 `Escape` 只收起下拉框，不关闭外层设置弹窗）。
- 浮层脱离文档流并按统一 `--z-*` 刻度堆叠，始终遵循 `--chrome-top` 避让桌面顶部窗口栏。

## 3. 样式工程、主题引擎与静态门禁

### 3.1 Tailwind v4 与标准 `shadcn/ui` 令牌

样式由 [styles/index.css](../apps/web/src/styles/index.css) 统一按层加载，引入 `tw-animate-css` 与 `shadcn/tailwind.css`：

- **[styles/theme.css](../apps/web/src/styles/theme.css)**：以 3 种子色（`--seed-bg` / `--seed-fg` / `--seed-accent`）在 OKLab 空间单源派生，直接输出标准 `shadcn/ui` CSS 变量（`--background` / `--foreground` / `--card` / `--popover` / `--primary` / `--secondary` / `--muted` / `--accent` / `--destructive` / `--border` / `--input` / `--ring` / `--sidebar-*` 等）、少量作用域语义扩展及对称的 `[data-contrast='strong']` 覆写。
- **[styles/global.css](../apps/web/src/styles/global.css)**：清零 Tailwind 默认调色板（`--color-*: initial`），以单基准旋钮 `--radius` 派生圆角阶梯，经 `@theme inline` 1:1 同名桥接颜色令牌（禁止平行别名），并集中声明随构建发布的拉丁与等宽字体（[许可说明](../apps/web/public/font-notices)）、字号与字重收口、动效时长与 `--z-*` 浮层层级。
- **薄逃生舱原则**：常规布局与状态变体优先在 TSX 中使用 Tailwind 语义工具类表达；跨模块复用的基础样式收敛在 [styles/primitives.css](../apps/web/src/styles/primitives.css)、[styles/markdown.css](../apps/web/src/styles/markdown.css) 与 [styles/diff.css](../apps/web/src/styles/diff.css)，局部外壳与特性逃生舱保留在 [shell.css](../apps/web/src/app/shell/shell.css) 与 `features/chat/styles/`。全仓样式表严禁使用 `@apply`。

### 3.2 主题引擎、冷启动防闪烁与严格 CSP

- **[theme.ts](../apps/web/src/lib/theme.ts)** 管理外观配置（显示模式、标准/增强对比度、浅/深独立预设与 3 种子色自定义）与实时 WCAG 2.1 AA 护栏，以单键持久化至渲染端本地存储。
- **[theme-boot.js](../apps/web/public/theme-boot.js)** 在 React 挂载前同步回放主题类、对比度属性与种子变量，避免冷启动首帧闪烁。
- Electron 桌面端通过平台适配器调用原生桥 `syncWindowTheme`，将浅/深窗口底色与标题栏符号色单向同步给主进程，保持窗口壳与页面实色同源。
- 生产构建满足严格 CSP（`style-src 'self'`，零运行时 `<style>` 注入），Base UI 滚动锁定类经静态 `.base-ui-disable-scrollbar` 承接。

### 3.3 样式与边界门禁

[前端样式与令牌检查](../scripts/checks/web-styles.mjs)（`pnpm run check:web-styles`）自动守卫以下硬红线：

- 浅/深主题与增强对比度键名对称、单一 OKLab 混色空间、禁用硬编码色值与裸调色板；
- `--color-*: initial`、单旋钮 `--radius`、`@theme inline` 同名颜色映射、单主题令牌预算与自定义死令牌检测（标准 `shadcn/ui` 令牌豁免死变量误报）；
- 全仓零 `@apply`、禁止裸原生 `<dialog>`、未声明 `--z-*` 拦截、基础层零反向样式依赖、共享 `@keyframes` 归属、模块私有 CSS 封装、`@layer` 级联纪律与单样式文件行数上限。

## 4. 跨端外壳、布局同构与路由

Web 与 Electron 共用 [App.tsx](../apps/web/src/app/App.tsx) 入口，遵循「全局对称单顶栏、全平台同构工作台」原则：

- **全局对称通栏单顶栏（`AppTopBar`）**：所有平台在最顶部统一渲染单一通栏 `<header data-slot="app-topbar">`（[AppTopBar.tsx](../apps/web/src/app/shell/AppTopBar.tsx)），仅在最外侧轨道按宿主形态预留系统窗口控件安全区（macOS 窗口态左侧避让红黄绿灯，Windows/Linux 窗口态右侧经 `env(titlebar-area-*)` 避让 `titleBarOverlay`，Web 与全屏态左右留白归零）；全屏切换保持顶栏常驻（页面零垂直跳变），仅清零 `--chrome-top` 与原生控件安全区并隐藏置顶开关。顶栏宽屏下通过三轨 CSS Grid（左右外侧安全留白置于外轨内边距）实现会话标题组（轻面包屑、原地零跳变重命名标题与会话操作菜单）全平台 50% 绝对居中，紧凑模式下与侧栏抽屉同步降级为左对齐 Flex；内侧最左与最右镜像锚定侧栏开关与随行审阅台开关，桌面端补充缩放重置、置顶开关、单层应用菜单与窗口失焦柔暗。
- **一体化外壳与浮面工作台**。全局顶栏、左轨（品牌标识、新建对话、空间与项目切换、搜索和设置入口）与会话侧栏共享连续外壳底面，以表面阶差替代传统横竖分割线；桌面非紧凑态下，主对话区与并排审阅台以圆角浮面画布呈现并在两者间保留拖拽缝隙，侧栏与审阅台头栏在全局顶栏下方保持等高齐平；进入紧凑态时主画布全幅平铺，导航与审阅台以抽屉浮层呈现并遵循 `--chrome-top` 避让顶部窗口栏。
- **所见即所得的新建与快捷入口**：新建对话遵循「侧栏可见跟侧栏空间、收起或窄窗跟当前对话归属」的直观规则，空草稿支持普通对话与项目原地切换及未发送草稿显形。新建对话快捷键按平台避开浏览器保留键；`Ctrl/⌘+K` 命令面板统一支持搜索历史对话、快捷新建与 `@项目` / 无匹配直接提问。
- **设置弹窗与哈希路由**：设置通过居中双栏模态弹窗（`SettingsDialog`，基于 `SplitDialog`）覆盖展示，保持聊天主界面、草稿、滚动位置与事件订阅挂载不销毁。模型、MCP、ACP、通用、快捷键、关于分组分别对应 `#/settings`、`#/settings/mcp`、`#/settings/acp`、`#/settings/general`、`#/settings/shortcuts` 与 `#/settings/about`（兼容旧别名 `#/settings/accounts` 与 `#/settings/appearance`，定义见 [routes.ts](../apps/web/src/features/settings/routes.ts)）。未保存表单离开、关闭或刷新时触发确认守卫。

### 4.1 工作台怎样选择布局

[布局函数](../apps/web/src/app/shell/workbench-layout.ts)先判断页面能否容纳左轨、最窄侧栏和主对话区，再按左侧实际占位判断审阅台能否分栏。面板的切换条件和尺寸范围集中在这里维护。

| 模式            | 会话导航                           | 打开审阅台时                       |
| --------------- | ---------------------------------- | ---------------------------------- |
| 紧凑 `compact`  | 左轨和侧栏一起进入左侧抽屉         | 使用右侧抽屉，与导航互斥           |
| 标准 `standard` | 左轨常驻，侧栏按用户选择展开或收起 | 使用右侧抽屉                       |
| 宽屏 `wide`     | 与标准模式相同                     | 与主对话区并排，双方都保留最小宽度 |

例如，手动收起侧栏可能腾出空间让审阅台并排显示。继续缩窄窗口时，即使左轨移入抽屉腾出了空间，审阅台也保持抽屉形态。

- [面板尺寸与调节](../apps/web/src/app/shell/use-panel-sizes.ts)读取可用宽度和用户偏好。拖拽、键盘和无障碍取值共用同一范围。拖拽结束才保存宽度，窗口变化造成的临时限制不会改写偏好。
- [工作台布局](../apps/web/src/app/shell/use-workbench-layout.ts)统一控制面板、抽屉与宽度预设（`split` / `wide` / `focus`）。`wide` 与 `focus` 预设临时让位左会话栏而不覆盖用户保存的侧栏偏好；退出紧凑模式或收到新审批时关闭导航抽屉。拖宽侧栏时，工作台会等松手后再改用抽屉，避免打断拖拽。
- [工作台状态](../apps/web/src/features/workbench/state/use-workbench.ts)负责当前会话的视图切换（审阅 / 文件 / Git / 预览 / 运行）、Agent 补丁与工作区 Git 选区、多文件标签与行选区、底部输出抽屉及单点审批聚焦信号。

### 4.2 组件怎样适配可用空间

即使窗口很宽，拉宽审阅台也会让主对话区变窄。组件优先按自身可用空间伸缩、换行或截断文字，需要改变排列或隐藏次要信息时再使用容器查询，全仓遵循三层独立职责：

- **全局结构两档**：工作台骨架仅由 `.app-shell[data-compact]` 统一驱动，控制[顶栏](../apps/web/src/app/shell/shell.css)居中/靠左（靠左时移除居中对称占位）与侧栏停靠/抽屉同步切换；模态弹窗（[dialog.tsx](../apps/web/src/components/ui/dialog.tsx)、[split-dialog.tsx](../apps/web/src/components/composite/split-dialog.tsx)）、[命令面板](../apps/web/src/components/composite/command-palette.tsx)、[设置与表单骨架](../apps/web/src/components/composite/pane-layout.tsx)及防缩放表单字号统一在 `680px` 视口阈值切换到单栏紧凑形态。
- **对话主区与工作台各自容器自洽**：[正文和输入栏](../apps/web/src/features/chat/styles/chat-chrome.css)共用行宽、滚动条补偿与 `clamp()` 平滑留白；主对话区（`@container/chat-primary`）保留轮次刻度轨显隐与紧凑排版两档容器阈值（供[全局样式](../apps/web/src/styles/global.css)的 `composer-compact`、[composer.css](../apps/web/src/features/chat/styles/composer.css) 与 [transcript.css](../apps/web/src/features/chat/styles/transcript.css) 共享）；右侧工作台内部经 `@container/workbench` 独立决定目录树、变更列表与 Markdown 双屏预览的停靠或折叠形态。选择器的公共样式放在 [ComposerTrigger](../apps/web/src/components/composite/composer-trigger.tsx)。
- **能力与局部各自独立**：触控放大行高与点击热区仅按 `pointer: coarse` 触发，无悬停设备常显操作钮仅按 `hover: none` 触发，不与窗口宽度断点混写；矮屏纵向留白收缩、独立浮层（如[模型选择器](../apps/web/src/features/models/components/ModelPicker.tsx)横/竖排与锚点同步切换）与路径卡片（`@container/dlv-wrap`）按自身需要内部自洽。

## 5. 数据流、缓存与内容渲染

- **Query 与 SSE 状态协同**：前端统一通过 [Orval + Fetch + TanStack Query + Zod](api-client-generation.md) 访问后端。
  - 模型来源、协议适配器与账号目录按面板展开状态和账号可用性按需订阅，收起或写入前自动取消无人使用的读取，写入后发布已校验响应或失效刷新缓存；
  - 聊天列表、服务元信息、会话快照与登录进度由 Query 统一管理；SSE 事件校验后直接更新同一快照缓存，并拒绝较旧 HTTP 快照覆盖较新 SSE 事件；
  - 表单与草稿保持为本地界面状态；所有查询和 Mutation 允许离线访问本机服务，关闭自动重试与焦点刷新。
- **模型、MCP、ACP 与聊天联动**：
  - 模型设置将 API 端点与 ChatGPT 订阅统一为来源列表并提供右栏单栈下钻（列表 → 来源详情 → 端点配置/新增来源）；端点支持行内添加模型与能力微调，设为默认即时生效。聊天快捷选择器在展开时读取脱敏目录缓存，生成期间禁用切换，已绑定普通对话换模型时自动打开新草稿；模型不可用时的“检查连接 / 检查授权”经查询参数直接定位来源与模型；
  - MCP 设置管理全局 Streamable HTTP 与本地 Stdio 服务器、脱敏凭据与逐工具开关；项目与会话支持独立勾选并在发送时通过 `expectedMcpServerIds` 校验并发一致性；
  - ACP 与能力驱动输入栏：[session-state.ts](../apps/web/src/features/chat/state/session-state.ts) 将已落库快照中的 `snapshot.session` 与草稿态统一收敛为 `SessionView`，以声明式 `capabilities` 统一驱动输入栏控件：权限选择器按 `approvalModel` 呈现三档工作区权限或「逐次确认 / 自动放行」二元审批策略；MCP 选择器按 `supportsMcp` / `supportsMcpHttp` 驱动，外部 ACP 会话可直接勾选透传兼容的 Stdio MCP（不支持 HTTP MCP 时在列表内禁用并标注原因，提示逐工具开关仅作用于内置 Pi）；代理选择器与 `ProjectDialog` 统一使用 `AgentId`（`builtin:pi` / `acp:<id>`），新建项目草稿自动继承项目 `defaultAgentId` 并支持单次显式覆盖；`AcpConfigPickers` 将标准 `configOptions` 中的模型与思考等级合入与内置模式同构的双联胶囊并统一中文思考档位标签，已有会话空闲时经 `PUT /conversations/{id}/options` 实时调整；代理不可用时统一按 `recoveryTarget` 引导至 `#/settings/acp`。
- **Markdown 渲染、沙箱与滚动锚定**：
  - 助手回复按顶层块缓存渲染 GFM Markdown、KaTeX 数学公式与按需懒加载的 Mermaid 图表（纯 SVG 以 `data:image/svg+xml` 图像沙箱展示，单块异常局部降级并联动主题）；
  - 宽表格与代码块提供复制、下载及遵循 `--chrome-top` 的全屏模态弹窗查看，所有剪贴板写入经平台适配器完成；
  - 流式输出期间检测主动上翻意图与顶层浮层状态以防抢滚；各会话独立记住阅读位置与重连/中断状态。
- **执行过程轮次手风琴、同轮直接插话与纯文件交付**：
  - [过程叙事投影](../apps/web/src/features/chat/state/process-narrative.ts)将原始 `process` 与 `toolSteps` 归并为顺序编号的轮次节拍，自动配对失败与自愈重试、在长任务中折叠早期历史步骤折包，并提取去噪后的命令实时/报错日志尾行；
  - [ProcessRail](../apps/web/src/features/chat/components/ProcessRail.tsx) 协同 [ProcessBeatNode](../apps/web/src/features/chat/components/ProcessBeatNode.tsx)、[ProcessInlineApproval](../apps/web/src/features/chat/components/ProcessInlineApproval.tsx)、[ProcessSettledView](../apps/web/src/features/chat/components/ProcessSettledView.tsx) 与 [FileTypeIcon](../apps/web/src/features/chat/components/FileTypeIcon.tsx)（样式收口在 [process-accordion.css](../apps/web/src/features/chat/styles/process-accordion.css)）承载统一 0 层摘要与树形轮次手风琴：执行中与终态共用同一总览摘要行（执行中实时计时、支持手动折起并在新待审批时自动展开，终态原位收合且仅外露截断防溢出的用户插话条）；展开区沿左侧递归导轨平铺编号轮次（已执行轮次自动折起、超长任务折合更早步骤，活跃轮次默认展开，单句思考与步骤标题一致时自动去重），命令原地展开日志并提供「完整日志」跳转；待审批统一轻卡外壳并与工作台单点避让，行内可见时隐藏 [ActionDock](../apps/web/src/features/chat/components/ActionDock.tsx)，离屏或折起后再由停靠条承接回跳；
  - [TurnDeliverables](../apps/web/src/features/chat/components/TurnDeliverables.tsx)（由 [deliverables.ts](../apps/web/src/features/chat/state/deliverables.ts) 投影）仅汇总本轮已完成的文件修改（合并同文件修订、以 Symbol Icons 标识文件类型并对齐总增删统计）；
  - [useRunStream](../apps/web/src/features/chat/state/use-run-stream.ts) 与 [useChat](../apps/web/src/features/chat/state/use-chat.ts) 处理实时命令输出尾行与无排队同轮直接插话，在最终正文已开始输出时透明衔接 `supersedeRunId` 转向。
- **右侧完整工作台、只读工作区浏览与引用闭环**：
  - 顶层模块 `features/workbench` 通过 [artifacts.ts](../apps/web/src/features/workbench/state/artifacts.ts) 将工具产物按展示形态（`presentation: 'file_change' | 'command' | 'tool'`）与产物来源（`kind`）正交解耦，使携带文件补丁的 ACP 步骤与内置文件写入一等接入[交付台账](../apps/web/src/features/chat/components/TurnDeliverables.tsx)、同目标修订切换栏、[工作台](../apps/web/src/features/workbench/components/WorkspaceWorkbench.tsx)的[分组导航投影](../apps/web/src/features/workbench/state/inspector-nav.ts)与宽幅审阅弹窗，并保留 ACP 代理原生多选审批 `optionId` 回传；
  - 工作台「审阅」视图专注 Agent 文件修改与审批（不混入命令、普通工具或本地 Git 改动；多轮时按「轮次 → 轮内文件」递进选择，文件目录与步进器严格锁定在当前轮内）；「Git」视图独立承接只读工作区 Git 状态与差异，按「已暂存更改 / 未暂存更改」分组并支持同一文件双状态独立对照；「文件」视图通过 [workspace-queries.ts](../apps/web/src/features/workbench/state/workspace-queries.ts) 懒加载单层目录树（显式标注敏感锁定路径）、全文搜索跳转、多文件标签与 [CodeViewer](../apps/web/src/components/composite/code/code-viewer.tsx) 行区间选择，并可经 [quote.ts](../apps/web/src/features/workbench/state/quote.ts) 一键生成结构化上下文胶囊附着至 `ChatComposer`，发送时自动序列化拼入消息前缀；「预览」视图复用懒加载 Markdown/Mermaid 能力并承接普通对话的轻量产物画布；「运行」视图独立承接命令、MCP 与外部 ACP 工具的执行详情、修订切换、审批与日志输出（普通对话下复用为「工具记录」），并与常驻底部 [OutputDrawer](../apps/web/src/features/workbench/components/OutputDrawer.tsx) 经 [diagnostics.ts](../apps/web/src/features/workbench/state/diagnostics.ts) 解析报错路径与行号一键跳转源码；
  - 工作台审阅与通用宽幅弹窗（[DiffFullscreenDialog](../apps/web/src/features/workbench/components/DiffFullscreenDialog.tsx)，复用 Base UI `Dialog` 单一浮层栈与 `--chrome-top` 避让）共用下沉至公共层的 [DiffReader](../apps/web/src/components/composite/diff/DiffReader.tsx)。[补丁解析](../apps/web/src/lib/diff.ts)、[词级对齐](../apps/web/src/lib/diff-text.ts)与[Markdown 对照](../apps/web/src/lib/markdown-diff.ts)保留变更块范围与完整性，支持语法与稀疏词级高亮、块内上下文折展、`J/K` 与 `[/]` 快捷键、并排同步横滚与 Markdown 双屏对照；纯新增与纯删除文件自动收敛为单列阅读且不覆盖用户的并排偏好。
- **本地存储分工**：未发送草稿与待确认发送按用户资料保存在 IndexedDB（见 [会话草稿与发送恢复](conversation-drafts.md)）；当前会话选择、侧栏状态、面板宽度、工作台预设、输出抽屉高度、对比布局、自动换行偏好与完整外观配置保存在渲染端本地存储。

## 6. 平台适配与质量基线

- **宿主能力隔离**：`platform` 层封装 `window.electronAPI` 与独立 Web 回退实现；`apps/web` 不导入 Node、Electron、Pi 或后端代码，跨包仅允许使用 [native-bridge](../packages/native-bridge/src/index.ts) 与纯链接入口 [chatgpt-auth/links](../packages/chatgpt-auth/src/links.ts)。
- **布局稳定与测试分层**：界面迭代遵循 [UI 布局一致性与稳定性](../.agents/skills/ui-layout-stability/SKILL.md) 的「元素位置零跳变」约束，测试按 [Web 测试分层与选层原则](testing.md#web-测试分层与选层原则) 归入 `unit/`、`browser/` 或 `e2e/`。
