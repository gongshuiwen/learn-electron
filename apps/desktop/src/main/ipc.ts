import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { isChatGPTUrl } from '@ashore/chatgpt-auth/links'
import { isDesktopMenuAction } from '@ashore/native-bridge'
import { IPC_CHANNELS } from '../shared/ipc'
import { isRendererURL } from '../shared/protocol'
import type { Backend } from './backend'
import { getDesktopMenuState, runDesktopMenuAction } from './menu'
import { syncWindowTheme } from './theme'
import { MIN_HEIGHT, MIN_WIDTH, resizeWindowToSize } from './window-state'

const MAX_DEV_WINDOW_WIDTH = 3840
const MAX_DEV_WINDOW_HEIGHT = 2160

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

export function registerIpcHandlers(
  rendererURL: string,
  getBackend: () => Backend | undefined,
): void {
  const selections = new WeakMap<
    BrowserWindow,
    { id: string; directory: string; frame: IpcMainInvokeEvent['senderFrame'] }
  >()

  function requireBackend(): Backend {
    const backend = getBackend()
    if (!backend) throw new Error('桌面后端暂不可用')
    return backend
  }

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

  ipcMain.handle(IPC_CHANNELS.syncWindowTheme, (event, chrome: unknown) => {
    validateSender(event)
    syncWindowTheme(chrome)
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
  ipcMain.handle(IPC_CHANNELS.pickProjectDirectory, async (event) => {
    const window = validateSender(event)
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: '选择项目目录',
      properties: ['openDirectory'],
    })
    const path = filePaths[0]
    if (canceled || !path || window.isDestroyed()) return null
    validateSender(event)
    const preview = await requireBackend().inspectProject(path)
    if (window.isDestroyed()) return null
    validateSender(event)
    const selectionId = randomUUID()
    selections.set(window, {
      id: selectionId,
      directory: preview.directory,
      frame: event.senderFrame,
    })
    return { ...preview, selectionId }
  })
  ipcMain.handle(
    IPC_CHANNELS.confirmProject,
    async (event, selectionId: unknown, name: unknown) => {
      const window = validateSender(event)
      const selected = selections.get(window)
      if (!selected || selected.id !== selectionId || selected.frame !== event.senderFrame)
        throw new Error('请重新选择项目目录')
      if (typeof name !== 'string') throw new Error('项目名称格式无效')
      const result = await requireBackend().createProject(selected.directory, name)
      if (selections.get(window) === selected) selections.delete(window)
      return result
    },
  )
  ipcMain.handle(IPC_CHANNELS.discardProjectSelection, (event, selectionId: unknown) => {
    const window = validateSender(event)
    const selected = selections.get(window)
    if (selected && selected.id === selectionId && selected.frame === event.senderFrame)
      selections.delete(window)
  })
  ipcMain.handle(IPC_CHANNELS.getProjectDirectory, (event, id: unknown) => {
    validateSender(event)
    if (typeof id !== 'string' || !id) throw new Error('项目 ID 无效')
    return requireBackend().projectDirectory(id)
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
  ipcMain.handle(IPC_CHANNELS.setDevWindowSize, (event, width: unknown, height: unknown) => {
    const window = validateSender(event)
    if (app.isPackaged) throw new Error('仅开发模式可用')
    if (
      !isIntegerInRange(width, MIN_WIDTH, MAX_DEV_WINDOW_WIDTH) ||
      !isIntegerInRange(height, MIN_HEIGHT, MAX_DEV_WINDOW_HEIGHT)
    ) {
      throw new Error('窗口尺寸无效')
    }
    resizeWindowToSize(window, width, height)
  })
}
