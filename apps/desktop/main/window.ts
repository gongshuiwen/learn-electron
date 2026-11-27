import { join } from 'node:path'
import { BrowserWindow, dialog } from 'electron'
import log from 'electron-log/main'
import icon from '../../../build/icon.png?asset'
import windowsIcon from '../../../build/icon.ico?asset'
import { createTray, registerContextMenu } from './menu'
import { isRendererURL } from './protocol'
import { windowBackground } from './theme'
import { applyWindowBounds, readWindowState, saveWindowState } from './window-state'

export async function createWindow(rendererURL: string): Promise<void> {
  const { maximized: wasMaximized, ...bounds } = readWindowState()
  const window = new BrowserWindow({
    ...bounds,
    minWidth: Math.min(640, bounds.width),
    minHeight: Math.min(560, bounds.height),
    show: false,
    icon: process.platform === 'win32' ? windowsIcon : icon,
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  registerContextMenu(window)
  createTray(window, windowsIcon)

  let maximized = wasMaximized
  window.on('maximize', () => {
    maximized = true
  })
  window.on('unmaximize', () => {
    maximized = false
  })
  window.on('close', () => {
    saveWindowState({ ...window.getNormalBounds(), maximized })
  })
  window.once('ready-to-show', () => {
    // Reapply after native frame creation to avoid size drift at fractional DPI.
    applyWindowBounds(window, bounds)
    if (wasMaximized) window.maximize()
    window.show()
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

  await window.loadURL(rendererURL)
}
