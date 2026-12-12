---
name: ui-layout-stability
description: >-
  在设计和修改 apps/web 前端页面、组件、样式或交互状态时保障 UI 一致性与元素位置稳定，
  防止因内容变动、异步状态切换或交互反馈引发界面跳变与视觉割裂。
metadata:
  version: "1.0.0"
---

# UI Layout Stability

## 适用边界

- 适用于 `apps/web/src` 下的页面、组件、样式与交互状态新增及修改。
- 日常迭代与局部改动优先遵循本规范保持界面一致与位置稳定；仅当用户明确要求全新视觉探索或整体改版时，才结合 `frontend-design` 做风格突破，且仍须守住布局稳定性约束。

## 修改前审查

- 先查阅设计语言总纲 [DESIGN.md](../../../DESIGN.md)、同模块既有组件，以及样式基线 [theme.css](../../../apps/web/src/styles/theme.css)、[global.css](../../../apps/web/src/styles/global.css)、[primitives.css](../../../apps/web/src/styles/primitives.css) 和组件目录 `apps/web/src/components/ui/`（纯净 `shadcn/ui` 原语）、`apps/web/src/components/composite/`（项目复合组件），确认可复用的 Token、原语与交互模式。
- 识别本次改动中的所有动态因素（可变长文本、实时数字、loading/empty/error 切换、流式内容增长、hover/active/selected、徽章与行内操作显隐、滚动条显隐），先确定固定锚点与预留槽位，再编写实现。

## 一致性约束

- **Token 单一来源与样式门禁**：标准 `shadcn/ui` 颜色变量与少量 Ashore 作用域扩展统一在 `theme.css` 对称声明（含基础主题与 `data-contrast` 对比度覆写对称、OKLab 单一混色空间）；`global.css` 清零默认调色板（`--color-*: initial`）、以单旋钮 `--radius` 派生圆角阶梯、经 `@theme inline` 同名桥接语义颜色令牌并集中声明字体、字号、顶栏高度与浮层层级刻度（`--z-*`），样式入口配套 `tw-animate-css` 与 `shadcn/tailwind.css`，由 `pnpm run check:web-styles` 门禁守护；常规布局与状态变体统一通过 TSX Tailwind 语义工具类与组件原语表达，仅复杂原生特性写入薄逃生舱 CSS；禁止在样式表中使用 `@apply`、局部硬编码色值、裸调色板色阶、`color-mix(in srgb, ...)`、未使用的自定义死令牌（27 个标准 `shadcn/ui` 令牌豁免死变量误报）、突破单主题 80 令牌预算上限、在 `@theme inline` 中创建同名外平行颜色别名、未声明 `--z-*`、基础层反向依赖、跨模块引用其他模块的私有 CSS 类名（跨模块仅允许引用 `styles` 基础原语）、在 `@layer` 外声明顶层裸规则、在 `.tsx` 中直接使用原生 `<dialog>`，以及超过 1000 行的单样式文件。
- **配色与语义边界**：遵循 [DESIGN.md](../../../DESIGN.md) 的 3 种子色 OKLab 单源派生体系、标准 `shadcn/ui` 中性表面与交互角色（`background / sidebar / card / popover / muted / secondary / accent`、`foreground / muted-foreground`、`border / input / ring`）、6 语义色（`primary / info / success / important / warning / destructive`）与单档语义浅底（统一 `*-soft` 与 `*-border`）；实心主钮与开关轨使用 `--primary`（配 `--primary-foreground`），链接/前景文字/激活图标/聚焦框/运行状态统一使用 `--primary-text`；长正文元素保持中性灰，不新增单组件平行别名 Token。
- **原语与组件复用**：纯净 `shadcn/ui` 基础原语统一放在 `apps/web/src/components/ui/`（`Alert`、`AlertDialog`、`Badge`、`Button`、`Checkbox`、`Collapsible`、`Combobox`、`ContextMenu`、`Dialog`、`DropdownMenu`、`Empty`、`Field`、`Input`、`InputGroup`、`Item`、`Kbd`、`Label`、`Popover`、`RadioGroup`、`Select`、`Separator`、`Sheet`、`Skeleton`、`Spinner`、`Switch`、`Tabs`、`Textarea`、`Toggle`、`ToggleGroup`、`Tooltip`）；项目专属复合组件与扩展形态统一放在 `apps/web/src/components/composite/`（`BusyLabel`、`CopyButton`、`useCopyFeedback`、`PasswordInput`、`SearchField`、`SegmentedControl`、`RadioCardGroup`、`ComposerTrigger`、`StatusDot`、`StatusBadge`、`InlineStatus`、`InlineBanner`、`EmptyState`、`SplitDialog`、`CommandPalette`、`PaneHeader`、`PaneBody`、`PaneFooter`、`SettingRow`、`FormField`、`CollectionHeader` 等），所有外部调用统一经 [components/index.ts](../../../apps/web/src/components/index.ts) 导出，不另起平行样式、原生 `<dialog>` 或手写定位浮层。
- **新增与维护 UI 原语规范**：新增基础组件遵循 [components.json](../../../components.json)（`base-nova` / `@base-ui/react`，禁止混入 Radix 依赖）并满足生产严格 CSP（`style-src 'self'`，无运行时 `<style>` 注入）；`apps/web/src/components/ui/` 作为浅定制基座层，**非必要不修改官方 `shadcn/ui` 源码**，仅允许三类全站级必要改动：① 宿主壳与浮层栈硬边界（`--chrome-top` 窗口栏避让、接入 [modal-stack.ts](../../../apps/web/src/components/modal-stack.ts) 的 `useOverlayOpenChange` 防跨层 `Escape` 穿透、确定性 `z-(--z-*)` 分层）；② 全站 WCAG AA 安全色与触控底线（如 `primary-text`、`destructive-text`、`pointer-coarse` 行高）；③ 上游模板真实 bug 修复；禁止向 `components/ui/` 塞入业务私有变体或结构枚举，业务形态统一放 `components/composite/` 或通过调用方 `className` 组合；`components/ui/` 内允许随组件同文件导出 `cva` 变体（`.oxlintrc.json` 已对 `components/ui/**` 放行 `react/only-export-components`），项目级非组件工具样式仍放 `components/composite/*.ts`；[components/index.ts](../../../apps/web/src/components/index.ts) 只按需导出有外部调用的接口，不提前暴露零调用子组件或预留 Props。
- **同类结构同构**：同类页面、面板、列表项、表单与弹窗保持一致的骨架层级、按钮顺序、对齐方式、信息密度，以及空态/加载态/错误态容器结构。
- **克制局部改动**：在现有页面增改功能时沿用周边区域的视觉语言与间距节奏，不顺带重做无关样式。

## 布局稳定性约束（防跳变）

- **固定锚点与预留槽位**：顶栏、主操作按钮、输入区、侧栏开关、列表行操作区等核心控件在内容变动或状态切换时坐标保持稳定；loading 指示、徽章、校验提示、清除按钮与行内悬停操作优先通过固定尺寸/`min-height`、`visibility` 或 `opacity` + `pointer-events` 切换保留占位，不靠条件增删节点顶动兄弟元素。
- **交互态不扰动盒模型**：`:hover`、`:active`、`:focus-visible`、`[aria-selected='true']` 等状态禁止修改 `border-width`、`padding`、`margin`、`font-size` 或引起字宽变化的 `font-weight`；状态反馈仅改颜色、背景、边框色、`outline`/`box-shadow` 或不占文档流的伪元素指示条（如 `::before`）；确需字重强调时须预先锁定宽度或用等效占位消除抖动。
- **可变长文本与控件隔离**：标题、文件名、模型名、路径、状态文案等可变长内容须置于 `min-w-0 flex-1` 容器内，并明确单行截断（`truncate`）或限行折行策略；相邻图标、标签与操作按钮加 `shrink-0`，防止被长文本挤压位移或推出视口。
- **动态数字等宽**：计数、耗时、进度、流式统计等实时更新数字统一使用 `font-variant-numeric: tabular-nums`，避免数字宽度波动导致水平微抖。
- **异步、媒体与滚动稳定**：异步区块在 `loading / empty / error / loaded` 间切换时保持容器外框几何稳定（固定高度、`min-height` 或等尺寸占位）；图标、图片与媒体声明明确尺寸或 `aspect-ratio`；独立滚动面板遵循 `min-h-0 flex-1 overflow-y-auto`，在滚动条显隐会引起列宽抖动的区域使用 `scrollbar-gutter: stable`；流式内容增长遵循既有滚动锚定机制，不打断用户阅读位置。
- **浮层脱离文档流**：下拉菜单、Popover、Tooltip、右键菜单、抽屉与弹窗必须经 `components/ui/` 的 Base UI Portal 单一浮层栈脱离文档流（遵循 `--z-*` 分层与 `--chrome-top` 安全区，禁止使用原生 `<dialog>` 或插入普通文档流顶动主内容）。
- **合成层动效**：过渡优先作用于 `transform`、`opacity` 与颜色属性，避免用动画驱动 `width`/`height`/`margin`/`top` 等引发连续重排的几何属性，并尊重 `prefers-reduced-motion`。

## 核验与自检

- 交付前逐项核对：
  1. **极端文案**：空文案、超长中英文及无空格长串、多行折行下，相邻操作按钮与布局锚点是否发生位移或水平溢出？
  2. **全状态切换**：`default / hover / focus / active / disabled / loading / error` 切换前后，元素自身与兄弟节点的尺寸与坐标是否保持不变？
  3. **滚动与视口变化**：列表从无滚动条变为有滚动条、侧栏展开/收起、窄屏与常规宽度下，主锚点是否发生跳变？
  4. **视觉一致与门禁**：是否复用既有 Token 与原语，浅/深模式、标准/增强对比度及不同 3 种子色预设下均无风格割裂或对比度回退，且 `pnpm run check:web-styles` 零报错？
- 对高回归风险的布局稳定契约（如状态切换不移位、长文本不挤出操作栏、容器无意外水平溢出），按 [测试基线维护](../test-baseline-maintenance/SKILL.md) 评估在 `apps/web/test/browser/` 中补充轻量几何断言（如对比状态前后的 `getBoundingClientRect()` 坐标及 `scrollWidth <= clientWidth`）。
