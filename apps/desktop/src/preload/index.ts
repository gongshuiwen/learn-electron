import { contextBridge, ipcRenderer } from 'electron'
import {
  supportsWindowsMica,
  type DesktopMenuState,
  type DesktopPlatform,
  type NativeBridge,
  type ThemeSource,
  type WindowMaterial,
} from '@learn-electron/native-bridge'
import { IPC_CHANNELS } from '../shared/ipc'
import { DESKTOP_ORIGIN } from '../shared/protocol'

const platform: DesktopPlatform =
  process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux'
const windowMaterial: WindowMaterial = supportsWindowsMica(
  process.platform,
  process.getSystemVersion(),
)
  ? 'mica'
  : 'none'

const api: NativeBridge = {
  apiBaseUrl: DESKTOP_ORIGIN,
  platform,
  windowMaterial,
  createProject: () => ipcRenderer.invoke(IPC_CHANNELS.createProject) as Promise<string | null>,
  getTheme: () => ipcRenderer.invoke(IPC_CHANNELS.getTheme) as Promise<ThemeSource>,
  setTheme: (source) => ipcRenderer.invoke(IPC_CHANNELS.setTheme, source) as Promise<ThemeSource>,
  openExternalUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.openExternalUrl, url) as Promise<void>,
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.copyText, text) as Promise<void>,
  getDesktopMenuState: () =>
    ipcRenderer.invoke(IPC_CHANNELS.getDesktopMenuState) as Promise<DesktopMenuState>,
  runDesktopMenuAction: (action) =>
    ipcRenderer.invoke(IPC_CHANNELS.runDesktopMenuAction, action) as Promise<void>,
  setLaunchAtLogin: (enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.setLaunchAtLogin, enabled) as Promise<boolean>,
  setWakeShortcut: (enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.setWakeShortcut, enabled) as Promise<boolean>,
}

contextBridge.exposeInMainWorld('electronAPI', api)
