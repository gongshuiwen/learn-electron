import { dirname } from 'node:path'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import log from 'electron-log/main'
import type { DesktopMenuAction, DesktopMenuState } from '@ashore/native-bridge'
import {
  canConfigureLaunchAtLogin,
  isLaunchAtLoginEnabled,
  isWakeShortcutEnabled,
  setLaunchAtLogin,
  setWakeShortcut,
  syncLaunchAtLogin,
  WAKE_SHORTCUT,
} from './integration'
import { checkForAppUpdates } from './updater'
import { applyTitleBarOverlay } from './theme'
import { resetWindowLayout } from './window-state'

const HOMEPAGE_URL = 'https://github.com/gongshuiwen/ashore'
const ISSUES_URL = 'https://github.com/gongshuiwen/ashore/issues'
const MIN_ZOOM_LEVEL = -3
const MAX_ZOOM_LEVEL = 3
const ZOOM_STEP = 0.5

function syncNativeCheckbox(id: string, checked: boolean): void {
  const item = Menu.getApplicationMenu()?.getMenuItemById(id)
  if (item) item.checked = checked
}

function stepZoom(window: BrowserWindow, delta: number): void {
  const current = window.webContents.getZoomLevel()
  const next = Math.max(MIN_ZOOM_LEVEL, Math.min(MAX_ZOOM_LEVEL, current + delta))
  window.webContents.setZoomLevel(next)
}

export function registerContextMenu(window: BrowserWindow): void {
  window.webContents.on('context-menu', (_event, params) => {
    if (!params.frame || (!params.isEditable && !params.selectionText)) return
    const { editFlags } = params
    const items: MenuItemConstructorOptions[] = params.isEditable
      ? [
          { role: 'undo', label: '撤销', enabled: editFlags.canUndo },
          { role: 'redo', label: '重做', enabled: editFlags.canRedo },
          { type: 'separator' },
          { role: 'cut', label: '剪切', enabled: editFlags.canCut },
          { role: 'copy', label: '复制', enabled: editFlags.canCopy },
          { role: 'paste', label: '粘贴', enabled: editFlags.canPaste },
          { type: 'separator' },
          { role: 'selectAll', label: '全选', enabled: editFlags.canSelectAll },
        ]
      : [{ role: 'copy', label: '复制', enabled: editFlags.canCopy }]
    Menu.buildFromTemplate(items).popup({
      window,
      frame: params.frame,
      sourceType: params.menuSourceType,
    })
  })
}

async function openDirectory(path: string, label: string): Promise<void> {
  try {
    const error = await shell.openPath(path)
    if (error) throw new Error(error)
  } catch (error) {
    log.error(`Unable to open directory (${path}):`, error)
    dialog.showErrorBox(`无法打开${label}`, `请检查${label}是否存在以及访问权限。`)
  }
}

async function openHelpPage(url: string): Promise<void> {
  try {
    await shell.openExternal(url)
  } catch (error) {
    log.error('Unable to open help page:', error)
    dialog.showErrorBox('无法打开网页', '请检查默认浏览器设置后重试。')
  }
}

const openLogsDirectory = (): Promise<void> =>
  openDirectory(dirname(log.transports.file.getFile().path), '日志目录')
const openConfigDirectory = (): Promise<void> => openDirectory(app.getPath('userData'), '配置目录')
const openHomepage = (): Promise<void> => openHelpPage(HOMEPAGE_URL)
const openReportIssue = (): Promise<void> => openHelpPage(ISSUES_URL)

function toggleLaunchAtLogin(): void {
  if (!canConfigureLaunchAtLogin()) return
  const next = !isLaunchAtLoginEnabled()
  const actual = setLaunchAtLogin(next) ? next : isLaunchAtLoginEnabled()
  syncNativeCheckbox('launch-at-login', actual)
}

function toggleWakeShortcut(): void {
  if (process.platform !== 'win32') return
  setWakeShortcut(!isWakeShortcutEnabled())
  syncNativeCheckbox('wake-shortcut', isWakeShortcutEnabled())
}

export function getDesktopMenuState(window: BrowserWindow): DesktopMenuState {
  applyTitleBarOverlay(window, { onlyIfResized: true })
  const launchAvailable = canConfigureLaunchAtLogin()
  const launchEnabled = isLaunchAtLoginEnabled()
  if (launchAvailable) syncNativeCheckbox('launch-at-login', launchEnabled)
  const wakeAvailable = process.platform === 'win32'
  const wakeEnabled = isWakeShortcutEnabled()
  if (wakeAvailable) syncNativeCheckbox('wake-shortcut', wakeEnabled)
  const alwaysOnTop = window.isAlwaysOnTop()
  syncNativeCheckbox('always-on-top', alwaysOnTop)
  return {
    version: app.getVersion(),
    zoomPercent: Math.round(window.webContents.getZoomFactor() * 100),
    fullScreen: window.isFullScreen(),
    alwaysOnTop,
    launchAtLogin: {
      available: launchAvailable,
      enabled: launchEnabled,
    },
    wakeShortcut: {
      available: wakeAvailable,
      enabled: wakeEnabled,
      accelerator: WAKE_SHORTCUT,
    },
  }
}

export async function runDesktopMenuAction(
  window: BrowserWindow,
  action: DesktopMenuAction,
): Promise<DesktopMenuState> {
  const fallback = getDesktopMenuState(window)
  switch (action) {
    case 'about':
      app.showAboutPanel()
      break
    case 'check-for-updates':
      void checkForAppUpdates(true)
      break
    case 'open-logs':
      await openLogsDirectory()
      break
    case 'open-config':
      await openConfigDirectory()
      break
    case 'reload':
      window.webContents.reload()
      return fallback
    case 'toggle-dev-tools':
      window.webContents.toggleDevTools()
      break
    case 'zoom-in':
      stepZoom(window, ZOOM_STEP)
      break
    case 'zoom-out':
      stepZoom(window, -ZOOM_STEP)
      break
    case 'reset-zoom':
      window.webContents.setZoomLevel(0)
      break
    case 'toggle-fullscreen':
      window.setFullScreen(!window.isFullScreen())
      break
    case 'toggle-always-on-top':
      window.setAlwaysOnTop(!window.isAlwaysOnTop())
      syncNativeCheckbox('always-on-top', window.isAlwaysOnTop())
      break
    case 'reset-window-layout':
      resetWindowLayout(window)
      break
    case 'toggle-launch-at-login':
      toggleLaunchAtLogin()
      break
    case 'toggle-wake-shortcut':
      toggleWakeShortcut()
      break
    case 'open-homepage':
      await openHomepage()
      break
    case 'report-issue':
      await openReportIssue()
      break
    case 'quit':
      app.quit()
      return fallback
  }
  return window.isDestroyed() ? fallback : getDesktopMenuState(window)
}

export function createApplicationMenu(): void {
  app.setAboutPanelOptions({
    applicationName: 'Ashore',
    applicationVersion: app.getVersion(),
    website: HOMEPAGE_URL,
  })
  const launchAtLogin: MenuItemConstructorOptions = {
    id: 'launch-at-login',
    label: '开机启动',
    type: 'checkbox',
    visible: process.platform === 'win32',
    enabled: canConfigureLaunchAtLogin(),
    checked: isLaunchAtLoginEnabled(),
    click: (item) => {
      if (!setLaunchAtLogin(item.checked)) item.checked = !item.checked
    },
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: process.platform === 'darwin' ? app.getName() : '应用',
        submenu: [
          { role: 'about', label: '关于' },
          { type: 'separator' },
          launchAtLogin,
          {
            id: 'wake-shortcut',
            label: `全局快捷键唤起窗口（${WAKE_SHORTCUT}）`,
            type: 'checkbox',
            visible: process.platform === 'win32',
            enabled: process.platform === 'win32',
            click: (item) => {
              if (!setWakeShortcut(item.checked)) item.checked = false
            },
          },
          {
            id: 'check-for-updates',
            label: '检查更新…',
            click: () => {
              void checkForAppUpdates(true)
            },
          },
          {
            id: 'open-logs',
            label: '打开日志目录',
            click: () => {
              void openLogsDirectory()
            },
          },
          {
            id: 'open-config',
            label: '打开配置目录',
            click: () => {
              void openConfigDirectory()
            },
          },
          { type: 'separator' },
          { role: 'quit', label: '退出' },
        ],
      },
      { role: 'editMenu', label: '编辑' },
      {
        label: '视图',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          {
            id: 'always-on-top',
            label: '窗口置顶',
            type: 'checkbox',
            checked: false,
            click: (item, window) => {
              if (!window) return
              window.setAlwaysOnTop(item.checked)
              item.checked = window.isAlwaysOnTop()
            },
          },
          {
            id: 'reset-window-layout',
            label: '恢复默认窗口布局',
            click: (_item, window) => {
              if (window) resetWindowLayout(window)
            },
          },
        ],
      },
      {
        role: 'help',
        label: '帮助',
        submenu: [
          {
            id: 'project-homepage',
            label: '项目主页',
            click: () => {
              void openHomepage()
            },
          },
          {
            id: 'report-issue',
            label: '问题反馈',
            click: () => {
              void openReportIssue()
            },
          },
        ],
      },
    ]),
  )
  const loginItem = Menu.getApplicationMenu()?.getMenuItemById('launch-at-login')
  if (loginItem?.enabled) {
    syncLaunchAtLogin((enabled) => {
      loginItem.checked = enabled
    })
  }
}
