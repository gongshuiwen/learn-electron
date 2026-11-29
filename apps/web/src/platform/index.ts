import type { Platform } from './contracts'
import { webPlatform } from './web'

export type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  Platform,
  WindowMaterial,
} from './contracts'

const native = window.electronAPI
export const platform: Platform = native
  ? {
      kind: 'desktop',
      apiBaseUrl: native.apiBaseUrl,
      desktopPlatform: native.platform,
      windowMaterial: native.windowMaterial,
      createProject: () => native.createProject(),
      getTheme: () => native.getTheme(),
      setTheme: (value) => native.setTheme(value),
      openExternalUrl: (url) => native.openExternalUrl(url),
      copyText: (text) => native.copyText(text),
      desktopMenu: {
        getState: () => native.getDesktopMenuState(),
        runAction: (action) => native.runDesktopMenuAction(action),
        setLaunchAtLogin: (enabled) => native.setLaunchAtLogin(enabled),
        setWakeShortcut: (enabled) => native.setWakeShortcut(enabled),
      },
    }
  : webPlatform
