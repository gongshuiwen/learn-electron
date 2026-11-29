import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { isChatGPTUrl } from '@learn-electron/chatgpt-auth/links'
import { isDesktopMenuAction } from '@learn-electron/native-bridge'
import { IPC_CHANNELS } from '../shared/ipc'
import { isRendererURL } from '../shared/protocol'
import {
  getDesktopMenuState,
  runDesktopMenuAction,
  updateLaunchAtLogin,
  updateWakeShortcut,
} from './menu'
import { getTheme, setTheme } from './theme'

export function registerIpcHandlers(
  rendererURL: string,
  createProject: (path: string) => Promise<string>,
): void {
  function validateSender(event: IpcMainInvokeEvent): BrowserWindow {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== window.webContents.mainFrame ||
      !isRendererURL(event.senderFrame.url, rendererURL)
    ) {
      throw new Error('Unexpected IPC sender')
    }
    return window
  }

  ipcMain.handle(IPC_CHANNELS.getTheme, (event) => {
    validateSender(event)
    return getTheme()
  })
  ipcMain.handle(IPC_CHANNELS.setTheme, (event, source: unknown) => {
    validateSender(event)
    return setTheme(source)
  })
  ipcMain.handle(IPC_CHANNELS.openExternalUrl, async (event, value: unknown) => {
    validateSender(event)
    if (!isChatGPTUrl(value)) throw new Error('不允许的 ChatGPT 地址')
    await shell.openExternal(value)
  })
  ipcMain.handle(IPC_CHANNELS.copyText, (event, value: unknown) => {
    validateSender(event)
    if (typeof value !== 'string') throw new Error('剪贴板内容必须是文本')
    return clipboard.writeText(value)
  })
  ipcMain.handle(IPC_CHANNELS.createProject, async (event) => {
    const window = validateSender(event)
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: '选择项目目录',
      properties: ['openDirectory'],
    })
    const path = filePaths[0]
    if (canceled || !path || window.isDestroyed()) return null
    return createProject(path)
  })
  ipcMain.handle(IPC_CHANNELS.getDesktopMenuState, (event) => {
    const window = validateSender(event)
    return getDesktopMenuState(window)
  })
  ipcMain.handle(IPC_CHANNELS.runDesktopMenuAction, (event, action: unknown) => {
    const window = validateSender(event)
    if (!isDesktopMenuAction(action)) throw new Error('不支持的菜单操作')
    return runDesktopMenuAction(window, action)
  })
  ipcMain.handle(IPC_CHANNELS.setLaunchAtLogin, (event, enabled: unknown) => {
    validateSender(event)
    if (typeof enabled !== 'boolean') throw new Error('开机启动参数无效')
    return updateLaunchAtLogin(enabled)
  })
  ipcMain.handle(IPC_CHANNELS.setWakeShortcut, (event, enabled: unknown) => {
    validateSender(event)
    if (typeof enabled !== 'boolean') throw new Error('快捷键参数无效')
    return updateWakeShortcut(enabled)
  })
}
