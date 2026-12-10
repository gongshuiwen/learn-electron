# DESIGN.md — Ashore 设计语言与视觉总纲

本文档定义 Ashore 桌面端（Electron）与独立 Web 端共享的视觉语言、色彩语义与组件形态边界，用于指导日常 UI 迭代与代码评审。具体色值、字号、圆角、投影和动效刻度均以源码为唯一权威源，不在此重复维护数值清单。

## 1. 视觉气质与基本原则

- **3 种子色单源派生与克制中性底色（90 / 10）**：Ashore 采用 **3 种子色（`Background` / `Foreground` / `Accent`）OKLab 单源派生架构**，浅色与深色模式各自独立配置并内置 6 套预设（默认极简、矿石海松青、Antigravity、ChatGPT / Notion、Claude 暖纸、极深纯黑 OLED）及自由自定义能力，同时提供 `标准 / 增强` 两档对比度。界面约 90% 面积留给由基底与前景派生的克制中性面与留白，仅约 10% 彩度用于主操作与明确状态语义，保证长文本对话与代码阅读的视觉静谧感。
- **桌面与 Web 视觉同源**：跨平台统一使用不透明实色表面，不启用 Windows Mica 或系统透底材质；Web 端作为外观配置与色彩派生的唯一源，通过原生桥 `syncWindowTheme` 单向同步 Electron 原生窗口底色、标题栏符号色与 `nativeTheme.themeSource`，彻底消除冷启动与切换闪烁。
- **一致性优先、位置零跳变**：交互态与异步状态反馈仅通过色彩、描边或占位槽位表达，不扰动盒模型尺寸；布局稳定性细则见 [UI 布局一致性与稳定性](.agents/skills/ui-layout-stability/SKILL.md)。

## 2. 空间层次与表面模型

### 4 个不透明中性表面 + 2 档透明交互墨水

所有中性表面与边框均在 [theme.css](apps/web/src/styles/theme.css) 中由 `--seed-bg`（`--canvas`）与 `--seed-fg`（`--ink`）经 `color-mix(in oklab, ...)` 实时派生，全部表面与边框保持 100% 不透明以防弹窗、抽屉与拖入遮罩透字：

| Token           | 空间职责                                     | 浅色层次                       | 深色层次                     |
| --------------- | -------------------------------------------- | ------------------------------ | ---------------------------- |
| `--canvas`      | 主阅读画布与设置内容底色（唯一基底）         | 基底实色（默认 `#ffffff`）     | 基底实色（默认 `#121212`）   |
| `--sidebar`     | 桌面窗口栏、空间导轨、会话侧栏与设置导航面板 | 轻混前景的极轻灰底（`1.8%`）   | 与画布齐平沉底（不倒挂提亮） |
| `--surface`     | 浮起容器（主输入框、弹窗、菜单、卡片）       | 与画布同底并靠细边与微投影分离 | 向前景提亮的浮起面（`5.5%`） |
| `--subtle`      | 内嵌静音面（代码块、Callout、骨架卡、Diff）  | 复用 `--sidebar`               | 复用 `--surface`             |
| `--soft`        | 1 档透明交互底（悬停、休息态气泡/次按钮底）  | `ink 4%` 透明墨水              | `ink 7%` 透明墨水            |
| `--soft-active` | 2 档透明交互底（按压、强悬停）               | `ink 10%` 透明墨水             | `ink 13%` 透明墨水           |

- **不对称混色与增强对比度**：因人眼暗部 Weber 阈值高于亮部，浅/深色采用各自校准的 OKLab 混色比例；开启 `data-contrast="strong"` 时，仅通过对称覆写块提升辅面、弱字、2 级边框与 2 档透明墨水的混色比例，无需额外硬编码色表。
- **嵌入式卡片复用既有层级**：表格、交付文件回执卡、审阅台输出区与行内代码直接复用 `--surface` 与 `--soft`（不另起 `--card-body` / `--card-head` / `--inline-code-bg` 等平行别名）。
- **跨端窗口壳同步**：渲染层每次应用外观变更后，通过 `@ashore/native-bridge` 的 `syncWindowTheme` 将浅/深两套 `background`（`--canvas`）、`symbolFocused`（`--ink`）与 `symbolBlurred`（`--quiet`）及 `mode` 单向同步给 [apps/desktop/src/main/theme.ts](apps/desktop/src/main/theme.ts)，供冷启动与 `titleBarOverlay` 实时使用。

## 3. 语义色体系与双档底色纪律

### 6 语义色职责矩阵

全站语义色严格收敛为 6 个互斥角色，除 `action` 跟随用户强调色种子外，其余 5 个状态色独立于用户 3 种子色以防语义失真：

| 语义角色    | 色相基调                             | 唯一职责               | 典型落点                                                                 |
| ----------- | ------------------------------------ | ---------------------- | ------------------------------------------------------------------------ |
| `action`    | 随用户 `Accent` 种子（默认极简中性） | 主交互与品牌强调       | 主 CTA 按钮、发送/批准钮、开关开启、选中项、正文链接、聚焦框、运行中状态 |
| `info`      | 板岩蓝                               | 说明与常规变更         | 信息提示横幅、GFM `NOTE`、文件「修改」图标                               |
| `success`   | 草木绿                               | 成功、通过与新增       | 成功反馈、GFM `TIP`、文件「新增」图标、Diff 新增行                       |
| `important` | 克制梅紫                             | 重要与高优提示         | GFM `IMPORTANT` 与高优先级标注（对齐 GitHub Primer 行业心智）            |
| `warning`   | 琥珀金                               | 注意、待审批与风险     | 审批停靠条、GFM `WARNING`、高权限模式、需关注提示                        |
| `danger`    | 陶土红                               | 错误、删除与破坏性操作 | 错误状态、GFM `CAUTION`、文件「删除」图标、Diff 删除行、危险操作按钮     |

> 项目 6 色标（`--badge-*`）与代码块 6 色相无撞色语法高亮（`--syn-*`，`>= 30.9°` 色相间距）均独立于用户 3 种子色维护，不得在样式表中跨用途借色。

### 双档底色纪律（`subtle` vs `soft`）

- **大面积容器用 `*-subtle` + `*-border`**：用于 GFM Callout、行内提示横幅、回复状态条、输入框顶部托盘、拖拽文件遮罩等宽幅区块，基于 `--canvas` 不透明混色，克制透气且不透字；5 组状态色统一收口为单档 `*-border`，不再拆分 `*-subtle-border`。
- **小控件与高亮单元用 `*-soft` + `*-border`**：用于状态胶囊、菜单/列表当前选中行、Diff 增删行等小面积或高辨识目标；`--action-soft` / `--warning-soft` / `--danger-soft` 统一单档命名（不引入独立 `-soft-hover` / `-soft-active` 别名，微交互悬停/按压直接使用 OKLab 透明度修饰或 `brightness`）。

### `--action` / `--action-text` 双轨自动校准

为兼容任意彩色或极简黑白 `Accent` 种子，[theme.ts](apps/web/src/lib/theme.ts) 在 OKLab / OKLCH 空间实时执行三项自动护栏：

- **`--action`（配 `--action-ink`）**：仅用于实心主操作载体；`--action-ink` 在 `#ffffff` 与 `#050505` 间择优（数学保底任意 sRGB 强调色 `>= 4.51:1`），`--action-hover` 沿拉开对比度方向安全偏移。
- **`--action-text`**：用于链接、强调文字、激活图标、`:focus-visible`、聚焦边框与运行圆点；针对 `--canvas`、`--surface`、`--action-subtle` 与 `--action-soft` 四底联合二分校准 OKLCH 明度至 `>= 4.7:1`。
- **`--quiet` / `--muted` 下限护栏**：在柔前景种子（如 Notion `#37352f`）下自动微抬 `--seed-mix-quiet` / `--seed-mix-muted`，保障弱字在全载体与透明悬停叠层上稳过 AA。

### 单源 OKLab 派生与无障碍底线

- **100% 单源 OKLab 与自动防膨胀/防漂移门禁**：所有派生色均通过 `color-mix(in oklab, ...)` 生成；`:root` / `:root.dark` 与 `:root[data-contrast='strong']` / `:root.dark[data-contrast='strong']` 均须保持 100% 键名对称，由 [web-styles.mjs](scripts/checks/web-styles.mjs) 自动拦截死主题变量、单主题 80 令牌预算上限及 `color-mix(in srgb, ...)` 回潮，并由 [theme-engine.test.ts](apps/web/test/unit/theme-engine.test.ts) 锁定 `THEME_MIX_RATIOS` 与 [theme.css](apps/web/src/styles/theme.css) 混色比例零漂移。
- **WCAG 2.1 AA 底线**：6 套内置预设 × 深浅模式 × 标准/增强对比度共 24 组状态下的全部 45 对文字/语义/色标/语法组合均须满足 `>= 4.5:1`，由浏览器实测矩阵自动守护。

## 4. 排版、边框、投影与动效哲学

- **排版与 4 阶文字**：西文与数字优先 `Inter`，中文界面内嵌 `Ashore Han Sans UI`，代码与路径使用 `JetBrains Mono`；文字信息层级依次为 `--ink` → `--md-body` → `--muted` → `--quiet`，动态数字统一 `tabular-nums`。字号、字重与圆角刻度见 [global.css](apps/web/src/styles/global.css)。
- **2 级边框与 5 档投影**：边框仅使用常规 `--line` 与控件强调 `--strong-line`；悬浮阴影统一采用 `--elevation-xs` 至 `--elevation-xl`。
- **克制动效**：状态切换优先作用于颜色、`opacity` 与 `transform`，复用 [global.css](apps/web/src/styles/global.css) 的标准时长与缓动曲线，并严格尊重 `prefers-reduced-motion`。

## 5. 组件架构、形态隔离与反模式（Do / Don't）

- **统一组件层与单一 Portal 浮层栈**：
  - 基础 UI 原语收拢于 `apps/web/src/components/ui/`（基于 `shadcn/ui` `base-nova` 与 `@base-ui/react`，通过 [global.css](apps/web/src/styles/global.css) 的 `@theme inline` 语义层桥接项目令牌）；业务复用的组合控件收拢于 `apps/web/src/components/composite/`（`ComposerTrigger`、`RadioCardGroup`、`SplitDialog`）。
  - 全部弹窗、确认框、抽屉、命令面板、下拉/右键菜单、浮层面板与提示统一走 Base UI Portal 单一浮层栈与 `--z-*` 分层顺序并遵循 `--chrome-top` 安全区；禁止直接使用原生 `<dialog>`；生产构建通过 `<CSPProvider disableStyleElements>` 与纯 CSSOM 变量注入严格遵守 `style-src 'self'`。
- **长文阅读区保持中性**：Markdown 无序列表圆点、引用块竖线、行内代码、长提问展开按钮、已发与草稿附件缩略图均使用中性灰阶，防止强强调色在阅读流中泛滥。
- **符号与形态职责隔离**：
  - 主对话顶栏的项目归属统一使用微圆角字母标（`.project-badge-xs`），实心状态圆点专留给运行中或待审批反馈。
  - 停止生成按钮统一为中性描边胶囊（悬停轻染危险红）；文件变更严格三色分家（新增 `--success` / 修改 `--info` / 删除 `--danger-text`）。

| 推荐做法（Do）                                                                                 | 禁止做法（Don't）                                                                                            |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 在 [theme.css](apps/web/src/styles/theme.css) 复用 4 中性面、2 档透明墨水与 6 语义色变量       | 在功能 CSS 中硬编码颜色字面量、原生 Tailwind 调色板类或零散 `color-mix(in srgb, ...)`                        |
| 通用容器悬停用 `bg-soft`、按压用 `bg-soft-active`、选中用 `bg-action-soft`                     | 为单个组件或容器新增平行悬停别名（如 `--hover-surface`、`--action-soft-hover`）                              |
| 链接、激活图标、聚焦边框与运行圆点统一使用 `--action-text`                                     | 将实心按钮底色 `--action` 直接用作前景文字、图标或聚焦描边                                                   |
| 宽幅提示框/Callout 用 `*-subtle`，徽章/选中行/Diff 用 `*-soft`                                 | 在大面积横幅上铺满 `*-soft`，或用半透明色作全屏遮罩/抽屉底色引发透字                                         |
| 优先使用 JSX Tailwind 语义工具类与 `components/ui/`、`components/composite/`、`primitives.css` | 在 CSS 中使用 `@apply`、手写原生 `<dialog>`、自研定位浮层、跨模块引用私有 CSS 类名或在 `@layer` 外声明裸规则 |

## 6. 权威源码与自动门禁

| 维度                                       | 权威位置                                                                                                                                                                           | 自动验证入口                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 3 种子色派生引擎、6 预设与 AA 自动校准     | [apps/web/src/lib/theme.ts](apps/web/src/lib/theme.ts)                                                                                                                             | `pnpm run test:web:unit`    |
| 颜色、对比度覆写与深浅阴影 Token           | [apps/web/src/styles/theme.css](apps/web/src/styles/theme.css)                                                                                                                     | `pnpm run check:web-styles` |
| 排版、圆角、层级、动效与 `@theme` 桥接     | [apps/web/src/styles/global.css](apps/web/src/styles/global.css)                                                                                                                   | `pnpm run check:web-styles` |
| 共享原语、Base UI 组件与复合组件           | [primitives.css](apps/web/src/styles/primitives.css)、[ui-styles.ts](apps/web/src/components/ui/ui-styles.ts)、`apps/web/src/components/ui/`、`apps/web/src/components/composite/` | `pnpm run check`            |
| 桌面端窗口壳单向同步（`syncWindowTheme`）  | [apps/desktop/src/main/theme.ts](apps/desktop/src/main/theme.ts)                                                                                                                   | `pnpm run test:desktop`     |
| 24 组主题 WCAG 2.1 AA 真实浏览器对比度矩阵 | [settings-navigation.test.tsx](apps/web/test/browser/settings-navigation.test.tsx)                                                                                                 | `pnpm run test:web:browser` |
| 样式、零 `@apply` 与原生 `<dialog>` 门禁   | [scripts/checks/web-styles.mjs](scripts/checks/web-styles.mjs)                                                                                                                     | `pnpm run test:boundaries`  |
