import { BrowserWindow, nativeTheme } from 'electron'
import type { TitleBarOverlayOptions } from 'electron'
import Store from 'electron-store'
import {
  DEFAULT_WINDOW_THEME_CHROME,
  parseWindowThemeChrome,
  type WindowThemeChrome,
  type WindowThemeSurface,
} from '@ashore/native-bridge'

const TOPBAR_CSS_HEIGHT = 40
const MIN_TITLE_BAR_OVERLAY_HEIGHT = 28
const TRAFFIC_LIGHT_X = 14
const TRAFFIC_LIGHT_HEIGHT = 12

export const TITLE_BAR_OVERLAY_HEIGHT = TOPBAR_CSS_HEIGHT - 1

const appliedChromeMetric = new WeakMap<BrowserWindow, number>()

export function titleBarOverlayHeight(zoomFactor = 1): number {
  if (!Number.isFinite(zoomFactor) || zoomFactor <= 0) return TITLE_BAR_OVERLAY_HEIGHT
  return Math.max(MIN_TITLE_BAR_OVERLAY_HEIGHT, Math.round(TOPBAR_CSS_HEIGHT * zoomFactor) - 1)
}

export function trafficLightPosition(zoomFactor = 1): { x: number; y: number } {
  const effectiveZoom = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1
  const topbarDip = Math.max(
    MIN_TITLE_BAR_OVERLAY_HEIGHT + 1,
    Math.round(TOPBAR_CSS_HEIGHT * effectiveZoom),
  )
  return {
    x: TRAFFIC_LIGHT_X,
    y: Math.max(8, Math.round((topbarDip - TRAFFIC_LIGHT_HEIGHT) / 2)),
  }
}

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

export function titleBarOverlayOptions(focused = true, zoomFactor = 1): TitleBarOverlayOptions {
  const colors = activeChromeColors()
  return {
    color: '#00000000',
    symbolColor: focused ? colors.symbolFocused : colors.symbolBlurred,
    height: titleBarOverlayHeight(zoomFactor),
  }
}

export function applyTitleBarOverlay(
  window: BrowserWindow,
  options: { onlyIfResized?: boolean } = {},
): void {
  if (window.isDestroyed()) return
  const zoomFactor = window.webContents.getZoomFactor()
  if (process.platform === 'darwin') {
    const position = trafficLightPosition(zoomFactor)
    if (options.onlyIfResized && appliedChromeMetric.get(window) === position.y) return
    window.setWindowButtonPosition(position)
    appliedChromeMetric.set(window, position.y)
    return
  }
  const overlay = titleBarOverlayOptions(window.isFocused(), zoomFactor)
  const height = overlay.height ?? TITLE_BAR_OVERLAY_HEIGHT
  if (options.onlyIfResized && appliedChromeMetric.get(window) === height) return
  window.setTitleBarOverlay(overlay)
  appliedChromeMetric.set(window, height)
}
