# 构建与交付

以下命令均在仓库根目录执行；环境准备见 [README](../README.md#环境)。

## 构建命令与产物

| 命令                    | 用途与产物                                       |
| ----------------------- | ------------------------------------------------ |
| `pnpm run build:web`    | 检查和构建前端及其共享依赖，输出 `out/web`       |
| `pnpm run build:server` | 检查并构建后端、Runtime 和认证工作区             |
| `pnpm run start:server` | 从 `apps/server/out/entry/cli.js` 启动已构建后端 |
| `pnpm run build`        | 组合检查并生成桌面产物，前端输出 `out/renderer`  |

以上构建与 `pnpm run check` 均由根目录 [turbo.json](../turbo.json) 编排并按工作区缓存（本地缓存位于 `.turbo/`，产物路径保持仓库根 `out/` 与各后端工作区 `out/` 不变）。

## 后端构建

[build-node.mjs](../scripts/build/build-node.mjs) 把各工作区自己的 TypeScript 源码编译到各自的 `out/`，保留对其他包的导入。独立启动入口是 `apps/server/out/entry/cli.js`，桌面子进程入口是 `apps/server/out/entry/desktop-child.js`。开发和源码测试使用 `development` 导出条件。

运行 `pnpm run build:server` 后，可用 `pnpm --filter '@ashore/server' deploy --prod --frozen-lockfile --ignore-scripts out/server` 把后端和生产依赖复制到空的交付目录。部署到目标机器后，以 Node.js 运行该目录中的 `out/entry/cli.js`。

## 独立 Web 部署

独立生产 Web 的部署要求：

- 反向代理提供 HTTPS、静态前端与 `/api` 路由，并负责外部用户身份认证。
- 代理向本地后端转发请求时，注入 `Authorization: Bearer <APP_API_TOKEN>`，并将 `Host` 设为后端实际监听的地址与端口。
- 为后端配置明确的 `APP_ALLOWED_ORIGINS`。
- 关闭反向代理的 SSE 缓冲，使事件及时转发到客户端。

## 桌面运行时准备

根 [package.json](../package.json) 同时是 Electron 交付清单，因此保留与 desktop 一致的原生生产依赖。

`pnpm run prepare:runtime` 使用 [prepare-runtime.mjs](../scripts/build/prepare-runtime.mjs) 先核对当前 Node 版本与 [`.nvmrc`](../.nvmrc) 固定的具体版本是否完全一致；不一致时直接报错，不复制运行时，也不清理已有交付目录。通过检查后，将当前 Node 二进制及其许可证放入 `out/runtime`，再从工作区和冻结的根锁文件部署生产依赖。升级交付 Node 时需同步更新 `.nvmrc`，并按测试指南完成交付验证；CI 自动读取同一文件。桌面交付目录采用 `hoisted` 布局，部署时跳过生命周期脚本。[finalize-server.mjs](../scripts/build/finalize-server.mjs) 删除 pnpm 锁文件、构建机元数据和命令入口，并将后端清单缩减到启动所需的 ESM 声明。工作区交付内容仅包含编译后的 JavaScript。

pnpm 在执行脚本前检查依赖安装状态。依赖或锁文件与安装状态不一致时，先显式执行安装，再开始打包。

## 桌面资源打包

[打包配置](../electron-builder.yml) 将 Node 与自包含的 server 分别放入 `resources/runtime`、`resources/server`，位于 ASAR 外，供独立 Node 访问。后端 `node_modules` 使用单独的资源映射，避免被打包器的目录过滤规则跳过。

## 应用图标

- 桌面端的 `icon.svg` 是正式矢量图，512 px 的 `icon.png` 供非 Windows 窗口使用。`icon.ico` 用于 Windows 打包和窗口，包含 16、24、32、48、64、128 和 256 px 七层；`tray-black.ico` 与 `tray-white.ico` 为透明底紧构图托盘图标，各包含 16、20、24、32 和 48 px 五层，Windows 托盘按系统任务栏浅/深色自动切换。[桌面图标目录](../apps/desktop/resources/icons/)
- `favicon.ico` 用于浏览器标签页，包含 16 和 32 px 两层。`ashore-mark.ts` 提供 Web 和 Electron 共用的界面标识几何与 `viewBox`。[Web 图标目录](../apps/web/src/assets/icons/)

## Windows 打包

打包应在目标操作系统及架构上运行。

```powershell
pnpm run pack
pnpm run dist
```

`pack` 生成 `dist/win-unpacked/Ashore.exe`，`dist` 生成 NSIS 安装包。两者均不自动发布。应用 ID、名称、签名和 GitHub 更新源由 `electron-builder.yml` 配置。打包通过同一配置读取[应用图标](#应用图标)。发布前按目标发布渠道核对签名、标识及仓库地址。

桌面发布验证配套的前端、后端、Pi 与 Node 组合，具体要求见测试指南的[交付验证](testing.md#交付验证)。

## 开发构建

开发时由 [main 构建钩子](../electron.vite.config.ts) 监听后端、Runtime、连接核心和契约变化，先构建后端，再由 electron-vite 重启应用。
