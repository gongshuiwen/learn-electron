import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  type DesktopMenuState,
  type DesktopPlatform,
  type NativeBridge,
  type ThemePalette,
  type ThemeSource,
} from '@ashore/native-bridge'
import { IPC_CHANNELS } from '../shared/ipc'
import { DESKTOP_ORIGIN } from '../shared/protocol'

const platform: DesktopPlatform =
  process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux'

const api: NativeBridge = {
  apiBaseUrl: DESKTOP_ORIGIN,
  platform,
  desktopMenu: {
    getState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.getDesktopMenuState) as Promise<DesktopMenuState>,
    runAction: (action) =>
      ipcRenderer.invoke(IPC_CHANNELS.runDesktopMenuAction, action) as Promise<DesktopMenuState>,
    onStateChange: (listener) => {
      const handler = (_event: IpcRendererEvent, state: unknown) => {
        if (state && typeof state === 'object') listener(state as DesktopMenuState)
      }
      ipcRenderer.on(IPC_CHANNELS.windowStateChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.windowStateChanged, handler)
      }
    },
  },
  pickProjectDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.pickProjectDirectory),
  confirmProject: (selectionId, name) =>
    ipcRenderer.invoke(IPC_CHANNELS.confirmProject, selectionId, name),
  discardProjectSelection: (selectionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.discardProjectSelection, selectionId),
  getProjectDirectory: (id) => ipcRenderer.invoke(IPC_CHANNELS.getProjectDirectory, id),
  getTheme: () => ipcRenderer.invoke(IPC_CHANNELS.getTheme) as Promise<ThemeSource>,
  setTheme: (source) => ipcRenderer.invoke(IPC_CHANNELS.setTheme, source) as Promise<ThemeSource>,
  getPalette: () => ipcRenderer.invoke(IPC_CHANNELS.getPalette) as Promise<ThemePalette>,
  setPalette: (palette) =>
    ipcRenderer.invoke(IPC_CHANNELS.setPalette, palette) as Promise<ThemePalette>,
  openExternalUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.openExternalUrl, url) as Promise<void>,
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.copyText, text) as Promise<void>,
}

contextBridge.exposeInMainWorld('electronAPI', api)
