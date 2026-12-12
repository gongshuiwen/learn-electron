import { join } from 'node:path'
import { BrowserWindow, dialog, screen } from 'electron'
import log from 'electron-log/main'
import { IPC_CHANNELS } from '../shared/ipc'
import { isRendererURL } from '../shared/protocol'
import { appIcon } from './assets'
import { getDesktopMenuState } from './menu'
import {
  applyTitleBarOverlay,
  titleBarOverlayOptions,
  trafficLightPosition,
  windowBackground,
} from './theme'
import {
  MIN_HEIGHT,
  MIN_WIDTH,
  readWindowState,
  reconcileWindowDisplayBounds,
  saveWindowState,
  showRestoredWindow,
} from './window-state'

export function showWindow(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

export function createWindow(rendererURL: string): BrowserWindow {
  const { maximized: wasMaximized, ...bounds } = readWindowState()
  const window = new BrowserWindow({
    ...bounds,
    minWidth: Math.min(MIN_WIDTH, bounds.width),
    minHeight: Math.min(MIN_HEIGHT, bounds.height),
    show: false,
    icon: appIcon,
    backgroundColor: windowBackground(),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: trafficLightPosition() }
      : {
          titleBarOverlay: titleBarOverlayOptions(true),
          autoHideMenuBar: true,
        }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  if (process.platform !== 'darwin') window.setMenuBarVisibility(false)

  let maximized = wasMaximized
  const notifyWindowState = (): void => {
    if (window.isDestroyed() || !isRendererURL(window.webContents.getURL(), rendererURL)) return
    window.webContents.send(IPC_CHANNELS.windowStateChanged, getDesktopMenuState(window))
  }
  window.on('maximize', () => {
    maximized = true
  })
  window.on('unmaximize', () => {
    maximized = false
  })
  window.on('enter-full-screen', notifyWindowState)
  window.on('leave-full-screen', notifyWindowState)
  window.on('always-on-top-changed', notifyWindowState)
  window.webContents.on('zoom-changed', () => {
    applyTitleBarOverlay(window)
    notifyWindowState()
  })
  window.on('focus', () => applyTitleBarOverlay(window))
  window.on('blur', () => applyTitleBarOverlay(window))
  const handleDisplayChange = (): void => {
    reconcileWindowDisplayBounds(window)
    applyTitleBarOverlay(window)
  }
  screen.on('display-metrics-changed', handleDisplayChange)
  screen.on('display-removed', handleDisplayChange)
  window.once('closed', () => {
    screen.off('display-metrics-changed', handleDisplayChange)
    screen.off('display-removed', handleDisplayChange)
  })
  window.once('ready-to-show', () => {
    showRestoredWindow(window, bounds, wasMaximized)
    // Closing during startup must not persist the uncalibrated native frame.
    window.on('close', () => {
      saveWindowState({ ...window.getNormalBounds(), maximized })
    })
    applyTitleBarOverlay(window)
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => {
    if (!isRendererURL(event.url, rendererURL)) event.preventDefault()
  })
  window.webContents.on('will-prevent-unload', (event) => {
    // Preventing this event allows the pending close or reload to continue.
    const response = dialog.showMessageBoxSync(window, {
      type: 'question',
      title: '未保存修改',
      message: '有未保存的修改，是否放弃？',
      buttons: ['取消', '放弃修改'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response === 1) event.preventDefault()
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || window.isDestroyed()) return
    log.error('Renderer process exited:', details)
    void dialog
      .showMessageBox(window, {
        type: 'error',
        title: '页面异常退出',
        message: '页面遇到问题，是否重新加载？',
        detail: '未保存的内容可能已丢失。重新加载后可继续使用应用。',
        buttons: ['重新加载', '暂不处理'],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0 && !window.isDestroyed()) window.webContents.reload()
      })
      .catch((error: unknown) => {
        log.error('Unable to recover renderer:', error)
      })
  })

  return window
}
