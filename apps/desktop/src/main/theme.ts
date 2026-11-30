import { BrowserWindow, nativeTheme } from 'electron'
import type { TitleBarOverlayOptions } from 'electron'
import Store from 'electron-store'
import { isThemeSource, supportsWindowsMica } from '@learn-electron/native-bridge'
import type { ThemeSource, WindowMaterial } from '@learn-electron/native-bridge'

interface AppSettings {
  theme: ThemeSource
}

export const TITLE_BAR_OVERLAY_HEIGHT = 39

const WINDOW_MATERIAL: WindowMaterial = supportsWindowsMica(
  process.platform,
  process.getSystemVersion(),
)
  ? 'mica'
  : 'none'

let store: Store<AppSettings> | undefined

export function desktopWindowMaterial(): WindowMaterial {
  return WINDOW_MATERIAL
}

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

export function windowBackground(): string {
  const rgb = nativeTheme.shouldUseDarkColors ? '1f1f1f' : 'fdfdfd'
  // Use transparent alpha on Windows 11 Mica so the system backdrop shows behind translucent regions.
  return desktopWindowMaterial() === 'mica' ? `#00${rgb}` : `#${rgb}`
}

export function titleBarOverlayOptions(focused = true): TitleBarOverlayOptions {
  const dark = nativeTheme.shouldUseDarkColors
  return {
    color: '#00000000',
    symbolColor: dark ? (focused ? '#f1f1f1' : '#8a8a8a') : focused ? '#242424' : '#707070',
    height: TITLE_BAR_OVERLAY_HEIGHT,
  }
}

export function applyTitleBarOverlay(window: BrowserWindow): void {
  if (process.platform === 'darwin' || window.isDestroyed()) return
  window.setTitleBarOverlay(titleBarOverlayOptions(window.isFocused()))
}
