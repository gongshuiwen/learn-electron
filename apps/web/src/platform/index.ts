import { defaultAppVersion, type Platform } from './contracts'
import { webPlatform } from './web'

export type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  Platform,
  ProjectSelection,
  ThemePalette,
} from './contracts'

const native = window.electronAPI
export const platform: Platform = native
  ? {
      kind: 'desktop',
      appVersion: defaultAppVersion,
      apiBaseUrl: native.apiBaseUrl,
      desktopPlatform: native.platform,
      desktopMenu: native.desktopMenu,
      projects: {
        pickProjectDirectory: () => native.pickProjectDirectory(),
        confirmProject: (selectionId, name) => native.confirmProject(selectionId, name),
        discardProjectSelection: (selectionId) => native.discardProjectSelection(selectionId),
        getProjectDirectory: (id) => native.getProjectDirectory(id),
      },
      getTheme: () => native.getTheme(),
      setTheme: (value) => native.setTheme(value),
      getPalette: () => native.getPalette(),
      setPalette: (value) => native.setPalette(value),
      openExternalUrl: (url) => native.openExternalUrl(url),
      copyText: (text) => native.copyText(text),
    }
  : webPlatform
