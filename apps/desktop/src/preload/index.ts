import { contextBridge, ipcRenderer } from 'electron'
import type { NativeBridge, ThemeSource } from '@learn-electron/native-bridge'
import { IPC_CHANNELS } from '../shared/ipc'
import { DESKTOP_ORIGIN } from '../shared/protocol'

const api: NativeBridge = {
  apiBaseUrl: DESKTOP_ORIGIN,
  createProject: () => ipcRenderer.invoke(IPC_CHANNELS.createProject) as Promise<string | null>,
  getTheme: () => ipcRenderer.invoke(IPC_CHANNELS.getTheme) as Promise<ThemeSource>,
  setTheme: (source) => ipcRenderer.invoke(IPC_CHANNELS.setTheme, source) as Promise<ThemeSource>,
  openExternalUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.openExternalUrl, url) as Promise<void>,
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.copyText, text) as Promise<void>,
}

contextBridge.exposeInMainWorld('electronAPI', api)
