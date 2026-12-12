---
name: electron-desktop-guardrails
description: >-
  在修改 apps/desktop、packages/native-bridge、apps/web/src/platform 或桌面窗口栏相关前端代码时，
  守住 Electron 安全边界、IPC 校验、原生桥契约与跨平台无边框窗口壳一致性。
metadata:
  version: "1.0.0"
---

# Electron Desktop Guardrails

## 适用边界

- 适用于 `apps/desktop/`、`packages/native-bridge/`、`apps/web/src/platform/`、桌面窗口栏（`apps/web/src/app/shell/`）以及 [renderer.config.ts](../../../renderer.config.ts) 中涉及桌面宿主、安全策略或打包配置的改动。
- 静态模块导入边界已由 [.oxlintrc.json](../../../.oxlintrc.json) 强制校验；本 Skill 聚焦 lint 无法覆盖的运行期安全、窗口壳契约与跨平台细节。

## 修改前审查

- 查阅相关契约与实现：[native-bridge](../../../packages/native-bridge/src/index.ts)、[preload](../../../apps/desktop/src/preload/index.ts)、[ipc.ts](../../../apps/desktop/src/main/ipc.ts)、[window.ts](../../../apps/desktop/src/main/window.ts)、[protocol.ts](../../../apps/desktop/src/main/protocol.ts) 与 [shell.css](../../../apps/web/src/app/shell/shell.css)。
- 桌面宿主仅负责窗口、原生能力、协议代理与本地后端监管，不承载聊天业务、模型会话或 Pi 逻辑。

## 安全与边界红线

- **窗口隔离与导航收口**：[window.ts](../../../apps/desktop/src/main/window.ts) 保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，保留 `setWindowOpenHandler(() => ({ action: 'deny' }))` 与 `will-navigate` 的 `isRendererURL` 校验；不放松 [renderer.config.ts](../../../renderer.config.ts) 的生产 CSP。
- **IPC 最小暴露与全量校验**：
  - `preload` 仅通过 `contextBridge.exposeInMainWorld('electronAPI', api)` 暴露受控方法，禁止暴露原始 `ipcRenderer`、任意通道名或泄露 `IpcRendererEvent`（事件订阅须返回取消函数）。
  - 每个 `ipcMain.handle` 入口必须调用 `validateSender(event)`（校验 `mainFrame` 与 `isRendererURL`）；跨 `await` 的多步交互（如目录选择）须在恢复后复核发送方与窗口存活状态，并以主进程签发的一次性 `selectionId` 绑定路径，禁止信任 renderer 直接传入的任意文件路径。
  - 所有 IPC 入参按 `unknown` 接收并做运行时校验；`openExternalUrl` 维持 `isChatGPTUrl` 白名单守卫，不扩大外链放行范围。
- **协议代理与凭据隔离**：`app://desktop` 仅放行允许的 `host` / `origin` / `initiatorOrigin`；后端访问令牌仅在主进程 [protocol.ts](../../../apps/desktop/src/main/protocol.ts) 转发 `/api/` 时注入 `Authorization` 头（且 `redirect: 'error'`），绝不暴露给 renderer；静态文件读取必须校验 `resolve` 后仍在 `rendererRoot` 内。
- **原生桥单向演进**：新增或变更原生能力时，先更新 [packages/native-bridge/src/index.ts](../../../packages/native-bridge/src/index.ts) 与 `apps/desktop/src/shared/ipc.ts`，再同步 `preload`、`main` 与 `apps/web/src/platform/`，确保独立 Web 端具备安全回退且不破坏无桌面桥场景。

## 窗口壳与跨平台契约

- **全局对称单顶栏**：Web 与桌面共用 `<header data-slot="app-topbar" className="app-topbar">`（高度由 `--topbar-height` 驱动），内部三轨结构全平台一致（最左为侧栏开关、居中为会话标题与上下文、最右为审阅台镜像开关与桌面工具）；桌面窗口态设置 `--chrome-top: var(--topbar-height)`，进入全屏（`data-window-fullscreen='true'`）后保持顶栏常驻（避免垂直跳变），仅将 `--chrome-top` 与外侧 OS 安全留白清零并隐藏置顶按钮。
- **拖拽区与安全区**：桌面非全屏窗口态顶栏设 `-webkit-app-region: drag`，其内部所有可交互元素、输入框、菜单锚点与侧栏拖拽条必须显式设置 `-webkit-app-region: no-drag`；顶层弹窗、抽屉与固定浮层（统一经 Base UI Portal 渲染）须遵循 `--chrome-top` 避让桌面窗口态顶栏。
- **多平台与窗口背景一致**：
  - macOS（`data-window-chrome='inset'`）：保留系统菜单栏与红黄绿灯（`trafficLightPosition` 随 `--topbar-height` 垂直居中），仅在顶栏左轨外侧施加 `--topbar-leading-inset` 留白，确保宽屏下中间标题组仍保持 50% 绝对居中。
  - Windows / Linux（`data-window-chrome='overlay'`）：隐藏传统菜单条，使用 `titleBarOverlay`（高度 `TITLE_BAR_OVERLAY_HEIGHT` 与 `--topbar-height` 底边线齐平，并在 `ready-to-show` / `focus` / `blur` 同步主题色与失焦态，与渲染端 `data-window-focused='false'` 柔暗联动），仅在顶栏右轨外侧施加基于 `env(titlebar-area-*)` 计算的 `--topbar-trailing-inset` 留白，不影响中间标题组居中。
  - 统一实色背景：所有桌面平台与独立 Web 端保持一致的不透明实色窗口与界面背景，不启用 Windows Mica 或其它系统透底材质；Web 端通过原生桥 `syncWindowTheme` 单向同步浅/深两套窗口壳色（`background` / `symbolFocused` / `symbolBlurred`）与 `mode`，主进程 [theme.ts](../../../apps/desktop/src/main/theme.ts) 校验缓存并据此驱动 `windowBackground()` 与 `titleBarOverlayOptions()`，与 [theme.css](../../../apps/web/src/styles/theme.css) 的 `--background` 及 [DESIGN.md](../../../DESIGN.md) 实时同源。
  - 窗口状态恢复：保留 `ready-to-show` 后重新应用 `bounds`（防分数 DPI 尺寸漂移）与 `close` 保存 `getNormalBounds()` 逻辑。

## 核验与定向测试

- 交付前对照检查：
  1. 新增或修改的 IPC 通道是否全部完成 `validateSender`、入参校验与 `preload` 类型收口？
  2. 窗口拖拽区与内部按钮是否都能正常响应、无拖拽死区或误吞点击？
  3. 常规窗口、全屏、深浅主题、非 `100%` 缩放及独立 Web 模式下是否均无布局遮挡或报错？
- 按改动范围定向执行桌面验证（并遵循 [测试基线维护](../test-baseline-maintenance/SKILL.md)）：
  - 常规安全/IPC/协议/壳测试：`pnpm run test:desktop`（涵盖 `ipc-security`、`proxy`、`native-shell`、`lifecycle`、`project-picker`、`theme`、`smoke`）
  - 快速启动冒烟：`pnpm run test:desktop:smoke`
  - 窗口尺寸/位置/DPI/状态恢复：`pnpm run test:desktop:window-state`
  - 打包/运行时/外部资源：`pnpm run test:desktop:packaged`
  - 静态门禁：`pnpm run check`
