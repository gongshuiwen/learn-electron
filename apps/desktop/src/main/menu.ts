import { dirname } from 'node:path'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import log from 'electron-log/main'
import type {
  DesktopMenuAction,
  DesktopMenuState,
  DesktopPlatform,
} from '@learn-electron/native-bridge'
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
import { resetWindowLayout } from './window-state'

const HOMEPAGE_URL = 'https://github.com/gongshuiwen/learn-electron'
const ISSUES_URL = 'https://github.com/gongshuiwen/learn-electron/issues'
const MIN_ZOOM_LEVEL = -3
const MAX_ZOOM_LEVEL = 3
const ZOOM_STEP = 0.5

const desktopPlatform: DesktopPlatform =
  process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux'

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

export function updateLaunchAtLogin(enabled: boolean): boolean {
  if (!canConfigureLaunchAtLogin()) return false
  const applied = setLaunchAtLogin(enabled)
  const actual = applied ? enabled : isLaunchAtLoginEnabled()
  syncNativeCheckbox('launch-at-login', actual)
  return actual
}

export function updateWakeShortcut(enabled: boolean): boolean {
  if (process.platform !== 'win32') return false
  setWakeShortcut(enabled)
  const actual = isWakeShortcutEnabled()
  syncNativeCheckbox('wake-shortcut', actual)
  return actual
}

export function getDesktopMenuState(window: BrowserWindow): DesktopMenuState {
  const launchAvailable = canConfigureLaunchAtLogin()
  const launchEnabled = isLaunchAtLoginEnabled()
  if (launchAvailable) syncNativeCheckbox('launch-at-login', launchEnabled)
  const wakeAvailable = process.platform === 'win32'
  const wakeEnabled = isWakeShortcutEnabled()
  if (wakeAvailable) syncNativeCheckbox('wake-shortcut', wakeEnabled)
  return {
    platform: desktopPlatform,
    version: app.getVersion(),
    zoomPercent: Math.round(window.webContents.getZoomFactor() * 100),
    fullScreen: window.isFullScreen(),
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
): Promise<void> {
  switch (action) {
    case 'about':
      app.showAboutPanel()
      return
    case 'check-for-updates':
      void checkForAppUpdates(true)
      return
    case 'open-logs':
      await openDirectory(dirname(log.transports.file.getFile().path), '日志目录')
      return
    case 'open-config':
      await openDirectory(app.getPath('userData'), '配置目录')
      return
    case 'reload':
      window.webContents.reload()
      return
    case 'force-reload':
      window.webContents.reloadIgnoringCache()
      return
    case 'toggle-dev-tools':
      window.webContents.toggleDevTools()
      return
    case 'zoom-in':
      stepZoom(window, ZOOM_STEP)
      return
    case 'zoom-out':
      stepZoom(window, -ZOOM_STEP)
      return
    case 'reset-zoom':
      window.webContents.setZoomLevel(0)
      return
    case 'toggle-fullscreen':
      window.setFullScreen(!window.isFullScreen())
      return
    case 'reset-window-layout':
      resetWindowLayout(window)
      return
    case 'open-homepage':
      await openHelpPage(HOMEPAGE_URL)
      return
    case 'report-issue':
      await openHelpPage(ISSUES_URL)
      return
    case 'quit':
      app.quit()
  }
}

export function createApplicationMenu(): void {
  app.setAboutPanelOptions({
    applicationName: 'Athena',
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
              void openDirectory(dirname(log.transports.file.getFile().path), '日志目录')
            },
          },
          {
            id: 'open-config',
            label: '打开配置目录',
            click: () => {
              void openDirectory(app.getPath('userData'), '配置目录')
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
              void openHelpPage(HOMEPAGE_URL)
            },
          },
          {
            id: 'report-issue',
            label: '问题反馈',
            click: () => {
              void openHelpPage(ISSUES_URL)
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
