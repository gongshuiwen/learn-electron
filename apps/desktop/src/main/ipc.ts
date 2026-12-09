import { randomUUID } from 'node:crypto'
import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { isChatGPTUrl } from '@ashore/chatgpt-auth/links'
import { isDesktopMenuAction } from '@ashore/native-bridge'
import { IPC_CHANNELS } from '../shared/ipc'
import { isRendererURL } from '../shared/protocol'
import type { Backend } from './backend'
import { getDesktopMenuState, runDesktopMenuAction } from './menu'
import { getPalette, getTheme, setPalette, setTheme } from './theme'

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

  ipcMain.handle(IPC_CHANNELS.getTheme, (event) => {
    validateSender(event)
    return getTheme()
  })
  ipcMain.handle(IPC_CHANNELS.setTheme, (event, source: unknown) => {
    validateSender(event)
    return setTheme(source)
  })
  ipcMain.handle(IPC_CHANNELS.getPalette, (event) => {
    validateSender(event)
    return getPalette()
  })
  ipcMain.handle(IPC_CHANNELS.setPalette, (event, palette: unknown) => {
    validateSender(event)
    return setPalette(palette)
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
}
