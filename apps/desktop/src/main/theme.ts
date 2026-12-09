import { BrowserWindow, nativeTheme } from 'electron'
import type { TitleBarOverlayOptions } from 'electron'
import Store from 'electron-store'
import { isThemeSource } from '@ashore/native-bridge'
import type { ThemeSource } from '@ashore/native-bridge'

interface AppSettings {
  theme: ThemeSource
}

export const TITLE_BAR_OVERLAY_HEIGHT = 31

let store: Store<AppSettings> | undefined

// First called after app.whenReady(), so initialization errors reach the startup handler.
function getSettingsStore(): Store<AppSettings> {
  store ??= new Store<AppSettings>({
    name: 'settings',
    schema: {
      theme: { type: 'string', enum: ['system', 'light', 'dark'], default: 'system' },
    },
    clearInvalidConfig: true,
  })
  return store
}

export function initTheme(): void {
  nativeTheme.themeSource = getSettingsStore().get('theme')
  nativeTheme.on('updated', () => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.setBackgroundColor(windowBackground())
      applyTitleBarOverlay(window)
    }
  })
}

export function getTheme(): ThemeSource {
  return nativeTheme.themeSource
}

export function setTheme(value: unknown): ThemeSource {
  if (!isThemeSource(value)) throw new Error('Invalid theme')
  // Only apply the selection after it has been saved successfully.
  getSettingsStore().set('theme', value)
  nativeTheme.themeSource = value
  return value
}

// 与 apps/web/src/styles/theme.css 的 --canvas / --ink 保持跨端同步，防止启动与缩放闪烁。
export function windowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#1c1e1e' : '#f9faf9'
}

export function titleBarOverlayOptions(focused = true): TitleBarOverlayOptions {
  const dark = nativeTheme.shouldUseDarkColors
  return {
    color: '#00000000',
    symbolColor: dark ? (focused ? '#eef2f1' : '#8a9290') : focused ? '#1d2120' : '#6a7270',
    height: TITLE_BAR_OVERLAY_HEIGHT,
  }
}

export function applyTitleBarOverlay(window: BrowserWindow): void {
  if (process.platform === 'darwin' || window.isDestroyed()) return
  window.setTitleBarOverlay(titleBarOverlayOptions(window.isFocused()))
}
