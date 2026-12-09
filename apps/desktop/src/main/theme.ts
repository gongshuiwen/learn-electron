import { BrowserWindow, nativeTheme } from 'electron'
import type { TitleBarOverlayOptions } from 'electron'
import Store from 'electron-store'
import { isThemePalette, isThemeSource } from '@ashore/native-bridge'
import type { ThemePalette, ThemeSource } from '@ashore/native-bridge'

interface AppSettings {
  theme: ThemeSource
  palette: ThemePalette
}

export const TITLE_BAR_OVERLAY_HEIGHT = 31

// 与 apps/web/src/styles/theme.css 的 --canvas / --ink / --quiet 保持跨端同步，防止启动、切换与缩放闪烁。
const WINDOW_CHROME_COLORS: Record<
  ThemePalette,
  Record<'light' | 'dark', { background: string; symbolFocused: string; symbolBlurred: string }>
> = {
  default: {
    light: { background: '#fafafa', symbolFocused: '#0a0a0a', symbolBlurred: '#636363' },
    dark: { background: '#121212', symbolFocused: '#fafafa', symbolBlurred: '#969696' },
  },
  brand: {
    light: { background: '#f9faf9', symbolFocused: '#1d2120', symbolBlurred: '#6a7270' },
    dark: { background: '#1c1e1e', symbolFocused: '#eef2f1', symbolBlurred: '#8a9290' },
  },
}

let store: Store<AppSettings> | undefined
let currentPalette: ThemePalette = 'default'

// First called after app.whenReady(), so initialization errors reach the startup handler.
function getSettingsStore(): Store<AppSettings> {
  store ??= new Store<AppSettings>({
    name: 'settings',
    schema: {
      theme: { type: 'string', enum: ['system', 'light', 'dark'], default: 'system' },
      palette: { type: 'string', enum: ['default', 'brand'], default: 'default' },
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
  const savedPalette = settings.get('palette')
  currentPalette = isThemePalette(savedPalette) ? savedPalette : 'default'
  nativeTheme.themeSource = settings.get('theme')
  nativeTheme.on('updated', syncAllWindows)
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

export function getPalette(): ThemePalette {
  return currentPalette
}

export function setPalette(value: unknown): ThemePalette {
  if (!isThemePalette(value)) throw new Error('Invalid palette')
  getSettingsStore().set('palette', value)
  currentPalette = value
  syncAllWindows()
  return value
}

function activeChromeColors() {
  return WINDOW_CHROME_COLORS[currentPalette][nativeTheme.shouldUseDarkColors ? 'dark' : 'light']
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
