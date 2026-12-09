# DESIGN.md — Ashore 设计语言与视觉总纲

本文档定义 Ashore 桌面端（Electron）与独立 Web 端共享的视觉语言、色彩语义与组件形态边界，用于指导日常 UI 迭代与代码评审。具体色值、字号、圆角、投影和动效刻度均以源码为唯一权威源，不在此重复维护数值清单。

## 1. 视觉气质与基本原则

- **双主题色板与克制中性底色（90 / 10）**：Ashore 提供两套对称主题色板，默认采用 **极简中性色板（`默认`）**（纯中性灰阶 + 高对比主操作），并保留可选的 **矿石海松青（`brand`）**（低饱和冷矿石灰阶 + 海松青品牌主色）。两套主题共享 6 阶表面层次与 6 语义色职责，界面约 90% 面积留给低饱和灰阶与呼吸感留白，仅约 10% 彩度用于主操作与明确状态语义，保证长文本对话与代码阅读的视觉静谧感。
- **桌面与 Web 视觉同源**：跨平台统一使用不透明实色表面，不启用 Windows Mica 或系统透底材质；桌面端原生窗口底色与标题栏符号色始终随深浅模式与所选主题色板与 Web 同源同步。
- **一致性优先、位置零跳变**：交互态与异步状态反馈仅通过色彩、描边或占位槽位表达，不扰动盒模型尺寸；布局稳定性细则见 [UI 布局一致性与稳定性](.agents/skills/ui-layout-stability/SKILL.md)。

## 2. 空间层次与表面模型

### 6 阶中性表面

界面由外向内划分为 6 阶中性表面（默认主题采用纯中性灰阶，`brand` 矿石海松青采用冷矿石灰阶），全部声明于 [theme.css](apps/web/src/styles/theme.css)：

| Token       | 空间职责                                 | 浅色层次（纸面抬升）         | 深色层次（单调景深）       |
| ----------- | ---------------------------------------- | ---------------------------- | -------------------------- |
| `--rail`    | 最外层工作空间导轨与桌面顶栏             | 最深灰框底                   | 最暗外框底                 |
| `--sidebar` | 会话侧栏与设置导航面板                   | 略亮于导轨的次级框底         | 略亮于导轨（沉于画布之后） |
| `--canvas`  | 主阅读画布与设置内容底色                 | 微落灰纸面，自然托起纯白浮层 | 主画布基面                 |
| `--subtle`  | 内嵌静音面（代码块、消息底、骨架卡）     | 略深于画布的内嵌面板底       | 略亮于画布的内嵌面板底     |
| `--surface` | 浮起容器（主输入框、弹窗、菜单、卡片）   | 纯白浮起面                   | 高于内嵌面的浮起面         |
| `--soft`    | 弱强调控件底（胶囊、快捷键标签、次按钮） | 与浮起面可区分的实心浅灰底   | 最亮一级控件灰底           |

- **深色单调递增约束**：深色模式严格遵循 `rail < sidebar < canvas < subtle < surface < soft` 由外向内逐级提亮，禁止侧栏比主画布更亮的倒挂层次。
- **嵌入式卡片对**：表格、交付文件回执卡、审阅台输出区共享 `--card-body` / `--card-head`（及 Callout 内嵌代码块 `--callout-code`），浅色采用白体灰头、深色采用浅炭体亮头，不再为单个组件另起平行表面变量。
- **交互底色按载体查表**：容器悬停与按压统一复用 `--hover-surface` / `--active-surface` / `--hover-subtle` / `--hover-soft` / `--active-soft`，保证每层底面上的状态反馈清晰且方向一致。
- **跨端窗口色联动**：调整默认或 `brand` 色板的 `--canvas` / `--ink` / `--quiet` 时，必须同步更新 [apps/desktop/src/main/theme.ts](apps/desktop/src/main/theme.ts) 中的 `WINDOW_CHROME_COLORS`、`windowBackground()`、`titleBarOverlayOptions()` 及桌面端主题测试，避免启动、缩放与切换主题时露底闪烁。

## 3. 语义色体系与双档底色纪律

### 6 语义色职责矩阵

全站语义色严格收敛为 6 个互斥角色，禁止为边缘场景临时扩充全局色板：

| 语义角色    | 色相基调                           | 唯一职责               | 典型落点                                                                          |
| ----------- | ---------------------------------- | ---------------------- | --------------------------------------------------------------------------------- |
| `action`    | 极简中性高对比（`brand` 为海松青） | 主交互与品牌强调       | 主 CTA 按钮、发送/批准钮、开关开启、选中项、正文链接、聚焦框、运行中状态          |
| `info`      | 板岩蓝                             | 说明与常规变更         | 信息提示横幅、GFM `NOTE`、文件「修改」图标                                        |
| `success`   | 草木绿                             | 成功、通过与新增       | 成功反馈、GFM `TIP`、文件「新增」图标、Diff 新增行（与海松青保持约 38° 色相间距） |
| `important` | 克制梅紫                           | 重要与高优提示         | GFM `IMPORTANT` 与高优先级标注（对齐 GitHub Primer 行业心智）                     |
| `warning`   | 琥珀金                             | 注意、待审批与风险     | 审批停靠条、GFM `WARNING`、高权限模式、需关注提示                                 |
| `danger`    | 陶土红                             | 错误、删除与破坏性操作 | 错误状态、GFM `CAUTION`、文件「删除」图标、Diff 删除行、危险操作按钮              |

> 项目 6 色标（`--badge-*`）与代码块语法高亮（`--syn-*`）属于内容区分色板，独立于上述状态语义色维护，且不得在样式表中跨用途借色。

### 双档底色纪律（`subtle` vs `soft`）

每种语义色按实际使用场景按需提供两档带色底面，不提前声明无业务调用的空变量，并按承载面积严格分工：

- **大面积容器用 `*-subtle` + `*-subtle-border`**：用于 GFM Callout、行内提示横幅、回复状态条、输入框顶部托盘、拖拽文件遮罩等宽幅区块，基于 `--canvas` 低浓度混合，克制透气不抢正文。
- **小控件与高亮单元用 `*-soft` + `*-border`**：用于状态胶囊、菜单/列表当前选中行、Diff 增删行、悬停轻染等小面积或高辨识目标，基于 `--surface` 适度提浓，确保清晰聚焦。

### `--action` / `--action-text` 双轨分工

为同时满足实心按钮的高对比度与暗底/亮底前景文字的可读性，两套色板统一采用双轨分工：

- **`--action`（配 `--action-ink` 反色字）**：仅用于实心主操作载体——主按钮（`Button default`、发送钮、批准并应用）、开关开启轨、复选框/单选框选中态及输入框 `::selection`（默认主题为高对比近黑/近白，`brand` 主题为海松青/深宝石青配纯白字）。
- **`--action-text`**：用于所有前景与线框表达——链接、强调文字、激活图标、`:focus-visible` 与输入框聚焦边框、运行中圆点/脉冲环、调整线与 Mermaid 主强调色（默认主题取高对比中性前景，`brand` 主题浅色取深松青、深色取亮海青）。

### 单源 OKLab 派生与无障碍底线

- **100% 单源 OKLab 与自动防膨胀门禁**：所有浅底、悬停底、边框与聚焦光环均在 [theme.css](apps/web/src/styles/theme.css) 中通过 `color-mix(in oklab, ...)` 直接由基础色派生，禁止写入独立硬编码混色锚点；`:root` 与 `:root.dark` 及色板覆写块 `:root[data-palette='brand']` 与 `:root.dark[data-palette='brand']` 均须保持 100% 键名对称，并由 [web-styles.mjs](scripts/checks/web-styles.mjs) 自动拦截零业务调用的死主题变量、超过 100 个单主题令牌预算上限及 `color-mix(in srgb, ...)` 混色空间回潮。
- **WCAG 2.1 AA 底线**：全部文字、语义文本、项目 6 色标及 7 阶语法高亮色在双色板 × 深浅色全部 4 组主题组合下均须满足对比度 `>= 4.5:1`，由浏览器实测矩阵自动守护。

## 4. 排版、边框、投影与动效哲学

- **排版与 4 阶文字**：西文与数字优先 `Inter`，中文界面内嵌 `Ashore Han Sans UI`，代码与路径使用 `JetBrains Mono`；文字信息层级依次为 `--ink`（主标题/主文）→ `--md-body`（长正文柔化阅读）→ `--muted`（次级说明）→ `--quiet`（辅助元信息），动态数字统一 `tabular-nums`。字号、字重与圆角刻度见 [global.css](apps/web/src/styles/global.css)。
- **2 级边框与 5 档投影**：边框仅使用常规 `--line` 与控件强调 `--strong-line`（不引入第三档微弱边框）；悬浮阴影统一采用 `--elevation-xs` 至 `--elevation-xl`，严格体现物理景深——例如主输入框浮岛始终高于其上方的底部托盘或审批停靠条（`--elevation-xs`）。
- **克制动效**：状态切换优先作用于颜色、`opacity` 与 `transform`，复用 [global.css](apps/web/src/styles/global.css) 的标准时长与缓动曲线，并严格尊重 `prefers-reduced-motion`。

## 5. 组件架构、形态隔离与反模式（Do / Don't）

- **统一组件层与单一 Portal 浮层栈**：
  - 基础 UI 原语收拢于 `apps/web/src/components/ui/`（基于 `shadcn/ui` `base-nova` 与 `@base-ui/react`，通过 [global.css](apps/web/src/styles/global.css) 的 `@theme inline` 语义层桥接项目令牌）；业务复用的组合控件收拢于 `apps/web/src/components/composite/`（`ComposerTrigger`、`RadioCardGroup`、`SplitDialog`）。
  - 全部弹窗（`Dialog`）、破坏性确认框（`AlertDialog`）、抽屉（`Sheet`）、命令面板（`CommandPalette`）、下拉/右键菜单（`DropdownMenu`、`ContextMenu`）、浮层面板（`Popover`）与提示（`Tooltip`）统一走 Base UI Portal 单一浮层栈与 `--z-*` 分层顺序（`sheet < dialog < popover < menu < alert-dialog < tooltip`），并统一遵循 `--chrome-top` 桌面窗口栏安全区；禁止在 `.tsx` 中直接使用原生 `<dialog>`（由 [web-styles.mjs](scripts/checks/web-styles.mjs) 静态拦截），生产构建通过 `<CSPProvider disableStyleElements>` 严格遵守 `style-src 'self'`。
- **长文阅读区保持中性**：Markdown 无序列表圆点、引用块竖线、行内代码、长提问展开按钮、已发与草稿附件缩略图均使用中性灰阶，防止强强调色在阅读流中泛滥。
- **符号与形态职责隔离**：
  - 主对话顶栏的项目归属统一使用微圆角字母标（`.project-badge-xs`），将实心状态圆点专留给运行中或待审批反馈。
  - 停止生成按钮统一为中性描边胶囊（悬停轻染危险红），避免常态实心红块干扰发送主钮。
  - 文件变更严格三色分家（新增 `--success` / 修改 `--info-text` / 删除 `--danger-text`）；工具执行与 MCP 图标在过程轨与审阅台统一使用 `--muted`。

| 推荐做法（Do）                                                                                 | 禁止做法（Don't）                                                                                            |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 在 [theme.css](apps/web/src/styles/theme.css) 复用既有中性面与 6 语义色双档变量                | 在功能 CSS 中硬编码颜色字面量、原生 Tailwind 调色板类或零散 `color-mix(in srgb, ...)`                        |
| 通用容器直接消费 `--subtle` / `--card-body` / `--warning-subtle`                               | 为单个组件新增平行别名（如 `--turn-surface`、`--code-surface`、`--dock-warn-bg`）                            |
| 链接、激活图标、聚焦边框与运行圆点统一使用 `--action-text`                                     | 将实心按钮底色 `--action` 直接用作前景文字、图标或聚焦描边                                                   |
| 宽幅提示框/Callout 用 `*-subtle`，徽章/选中行/Diff 用 `*-soft`                                 | 在大面积横幅上铺满 `*-soft`，或用 `action` 冒充 `info` 说明底色                                              |
| 优先使用 JSX Tailwind 语义工具类与 `components/ui/`、`components/composite/`、`primitives.css` | 在 CSS 中使用 `@apply`、手写原生 `<dialog>`、自研定位浮层、跨模块引用私有 CSS 类名或在 `@layer` 外声明裸规则 |

## 6. 权威源码与自动门禁

| 维度                                     | 权威位置                                                                                                                                                                           | 自动验证入口                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 颜色与深浅阴影 Token（双色板）           | [apps/web/src/styles/theme.css](apps/web/src/styles/theme.css)                                                                                                                     | `pnpm run check:web-styles` |
| 排版、圆角、层级、动效与 `@theme` 桥接   | [apps/web/src/styles/global.css](apps/web/src/styles/global.css)                                                                                                                   | `pnpm run check:web-styles` |
| 共享原语、Base UI 组件与复合组件         | [primitives.css](apps/web/src/styles/primitives.css)、[ui-styles.ts](apps/web/src/components/ui/ui-styles.ts)、`apps/web/src/components/ui/`、`apps/web/src/components/composite/` | `pnpm run check`            |
| 桌面端窗口底色与标题栏色（双色板）       | [apps/desktop/src/main/theme.ts](apps/desktop/src/main/theme.ts)                                                                                                                   | `pnpm run test:desktop`     |
| 四组主题 WCAG 2.1 AA 对比度矩阵          | [settings-navigation.test.tsx](apps/web/test/browser/settings-navigation.test.tsx)                                                                                                 | `pnpm run test:web:browser` |
| 样式、零 `@apply` 与原生 `<dialog>` 门禁 | [scripts/checks/web-styles.mjs](scripts/checks/web-styles.mjs)                                                                                                                     | `pnpm run test:boundaries`  |
