import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeTheme, Tray } from 'electron'
import log from 'electron-log/main'
import { trayIcon } from './assets'
import { showWindow } from './window'

export const WAKE_SHORTCUT = 'Ctrl+Alt+E'

let wakeShortcutEnabled = false

export function isWakeShortcutEnabled(): boolean {
  return wakeShortcutEnabled
}

export function createTray(window: BrowserWindow): void {
  if (process.platform !== 'win32') return
  const currentTrayIcon = (): string =>
    trayIcon(nativeTheme.shouldUseDarkColorsForSystemIntegratedUI)
  let activeIcon = currentTrayIcon()
  const tray = new Tray(activeIcon)
  const syncTrayIcon = (): void => {
    if (tray.isDestroyed()) return
    const next = currentTrayIcon()
    if (next === activeIcon) return
    activeIcon = next
    tray.setImage(next)
  }
  nativeTheme.on('updated', syncTrayIcon)
  const show = (): void => showWindow(window)
  tray.setToolTip(app.getName())
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示窗口', click: show },
      { label: '隐藏窗口', click: () => window.hide() },
      { type: 'separator' },
      {
        label: '退出应用',
        click: () => {
          show()
          app.quit()
        },
      },
    ]),
  )
  tray.on('click', show)
  // This listener retains the tray until its window is actually closed.
  window.once('closed', () => {
    nativeTheme.off('updated', syncTrayIcon)
    tray.destroy()
  })
}

export function canConfigureLaunchAtLogin(): boolean {
  return process.platform === 'win32' && app.isPackaged
}

export function isLaunchAtLoginEnabled(): boolean {
  return canConfigureLaunchAtLogin() && app.getLoginItemSettings().executableWillLaunchAtLogin
}

export function setLaunchAtLogin(enabled: boolean): boolean {
  try {
    app.setLoginItemSettings({ openAtLogin: enabled })
    if (app.getLoginItemSettings().executableWillLaunchAtLogin !== enabled) {
      throw new Error('Login item setting did not take effect')
    }
    return true
  } catch (error) {
    log.error('Unable to change launch at login:', error)
    dialog.showErrorBox('无法修改开机启动', '请检查 Windows 启动应用设置后重试。')
    return false
  }
}

export function syncLaunchAtLogin(onChange: (enabled: boolean) => void): void {
  app.on('browser-window-focus', () => {
    onChange(app.getLoginItemSettings().executableWillLaunchAtLogin)
  })
}

export function setWakeShortcut(enabled: boolean): boolean {
  if (!enabled) {
    globalShortcut.unregister(WAKE_SHORTCUT)
    wakeShortcutEnabled = false
    return true
  }
  try {
    const registered = globalShortcut.register(WAKE_SHORTCUT, () => {
      const window = BrowserWindow.getAllWindows()[0]
      if (window) showWindow(window)
    })
    if (!registered) throw new Error('Wake shortcut registration failed')
    wakeShortcutEnabled = true
    return true
  } catch (error) {
    wakeShortcutEnabled = false
    log.error('Unable to register wake shortcut:', error)
    dialog.showErrorBox('无法启用全局快捷键', `${WAKE_SHORTCUT} 可能已被其他程序占用。`)
    return false
  }
}

export function registerWakeShortcutCleanup(): void {
  if (process.platform === 'win32') {
    app.once('will-quit', () => {
      globalShortcut.unregister(WAKE_SHORTCUT)
      wakeShortcutEnabled = false
    })
  }
}
