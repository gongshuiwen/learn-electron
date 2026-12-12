import { BrowserWindow, nativeTheme } from 'electron'
import type { TitleBarOverlayOptions } from 'electron'
import Store from 'electron-store'
import {
  DEFAULT_WINDOW_THEME_CHROME,
  parseWindowThemeChrome,
  type WindowThemeChrome,
  type WindowThemeSurface,
} from '@ashore/native-bridge'

export const TITLE_BAR_OVERLAY_HEIGHT = 39

const surfaceSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['background', 'symbolFocused', 'symbolBlurred'],
  properties: {
    background: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    symbolFocused: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    symbolBlurred: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
  },
} as const

let store: Store<WindowThemeChrome> | undefined
let currentChrome: WindowThemeChrome = DEFAULT_WINDOW_THEME_CHROME

// First called after app.whenReady(), so initialization errors reach the startup handler.
function getSettingsStore(): Store<WindowThemeChrome> {
  store ??= new Store<WindowThemeChrome>({
    name: 'settings',
    defaults: DEFAULT_WINDOW_THEME_CHROME,
    schema: {
      mode: { type: 'string', enum: ['system', 'light', 'dark'] },
      light: surfaceSchema,
      dark: surfaceSchema,
    },
    clearInvalidConfig: true,
  })
  return store
}

function syncAllWindows(): void {
  const background = windowBackground()
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue
    window.setBackgroundColor(background)
    applyTitleBarOverlay(window)
  }
}

export function initTheme(): void {
  const settings = getSettingsStore()
  const saved = parseWindowThemeChrome(settings.store)
  currentChrome = saved ?? DEFAULT_WINDOW_THEME_CHROME
  nativeTheme.themeSource = currentChrome.mode
  nativeTheme.on('updated', syncAllWindows)
}

export function syncWindowTheme(value: unknown): void {
  const next = parseWindowThemeChrome(value)
  if (!next) throw new Error('Invalid window theme')
  // Only apply the selection after it has been persisted successfully.
  getSettingsStore().store = next
  currentChrome = next
  nativeTheme.themeSource = next.mode
  syncAllWindows()
}

function activeChromeColors(): WindowThemeSurface {
  return nativeTheme.shouldUseDarkColors ? currentChrome.dark : currentChrome.light
}

export function windowBackground(): string {
  return activeChromeColors().background
}

export function titleBarOverlayOptions(focused = true): TitleBarOverlayOptions {
  const colors = activeChromeColors()
  return {
    color: '#00000000',
    symbolColor: focused ? colors.symbolFocused : colors.symbolBlurred,
    height: TITLE_BAR_OVERLAY_HEIGHT,
  }
}

export function applyTitleBarOverlay(window: BrowserWindow): void {
  if (process.platform === 'darwin' || window.isDestroyed()) return
  window.setTitleBarOverlay(titleBarOverlayOptions(window.isFocused()))
}
