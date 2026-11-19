import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type { NativeBridge, ThemeSource } from '@learn-electron/native-bridge'

const api: NativeBridge = {
  apiBaseUrl: 'app://desktop',
  createReadOnlyAgent: () =>
    ipcRenderer.invoke(IPC_CHANNELS.createReadOnlyAgent) as Promise<string | null>,
  getTheme: () => ipcRenderer.invoke(IPC_CHANNELS.getTheme) as Promise<ThemeSource>,
  setTheme: (source) => ipcRenderer.invoke(IPC_CHANNELS.setTheme, source) as Promise<ThemeSource>,
  openExternalUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.openExternalUrl, url) as Promise<void>,
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.copyText, text) as Promise<void>,
}

contextBridge.exposeInMainWorld('electronAPI', api)
