import { BrowserWindow, nativeTheme } from 'electron'
import Store from 'electron-store'
import { isThemeSource } from '@learn-electron/native-bridge'
import type { ThemeSource } from '@learn-electron/native-bridge'

interface AppSettings {
  theme: ThemeSource
}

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
  return nativeTheme.shouldUseDarkColors ? '#1f1f1f' : '#fdfdfd'
}
