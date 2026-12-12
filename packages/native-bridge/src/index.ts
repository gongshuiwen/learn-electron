export type ThemeSource = 'system' | 'light' | 'dark'
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'

export interface WindowThemeSurface {
  readonly background: string
  readonly symbolFocused: string
  readonly symbolBlurred: string
}

export interface WindowThemeChrome {
  readonly mode: ThemeSource
  readonly light: WindowThemeSurface
  readonly dark: WindowThemeSurface
}

export const DEFAULT_WINDOW_THEME_CHROME: WindowThemeChrome = {
  mode: 'system',
  light: {
    background: '#ffffff',
    symbolFocused: '#0a0a0a',
    symbolBlurred: '#4d4d4d',
  },
  dark: {
    background: '#121212',
    symbolFocused: '#fafafa',
    symbolBlurred: '#a7a7a7',
  },
}

export const DESKTOP_MENU_ACTIONS = [
  'about',
  'check-for-updates',
  'open-logs',
  'open-config',
  'reload',
  'toggle-dev-tools',
  'zoom-in',
  'zoom-out',
  'reset-zoom',
  'toggle-fullscreen',
  'toggle-always-on-top',
  'reset-window-layout',
  'toggle-launch-at-login',
  'toggle-wake-shortcut',
  'open-homepage',
  'report-issue',
  'quit',
] as const

export type DesktopMenuAction = (typeof DESKTOP_MENU_ACTIONS)[number]

export interface DesktopMenuState {
  readonly version: string
  readonly zoomPercent: number
  readonly fullScreen: boolean
  readonly alwaysOnTop: boolean
  readonly launchAtLogin: {
    readonly available: boolean
    readonly enabled: boolean
  }
  readonly wakeShortcut: {
    readonly available: boolean
    readonly enabled: boolean
    readonly accelerator: string
  }
}

export interface DesktopMenuBridge {
  getState: () => Promise<DesktopMenuState>
  runAction: (action: DesktopMenuAction) => Promise<DesktopMenuState>
  setDevWindowSize?: (width: number, height: number) => Promise<void>
  onStateChange: (listener: (state: DesktopMenuState) => void) => () => void
}

const HEX_COLOR_RE = /^#([0-9a-f]{6})$/i

export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = HEX_COLOR_RE.exec(value.trim())
  return match ? `#${match[1]!.toLowerCase()}` : null
}

export function isThemeSource(value: unknown): value is ThemeSource {
  return value === 'system' || value === 'light' || value === 'dark'
}

function parseWindowThemeSurface(value: unknown): WindowThemeSurface | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const background = normalizeHexColor(record.background)
  const symbolFocused = normalizeHexColor(record.symbolFocused)
  const symbolBlurred = normalizeHexColor(record.symbolBlurred)
  if (!background || !symbolFocused || !symbolBlurred) return null
  return { background, symbolFocused, symbolBlurred }
}

export function parseWindowThemeChrome(value: unknown): WindowThemeChrome | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (!isThemeSource(record.mode)) return null
  const light = parseWindowThemeSurface(record.light)
  const dark = parseWindowThemeSurface(record.dark)
  if (!light || !dark) return null
  return { mode: record.mode, light, dark }
}

export function isDesktopMenuAction(value: unknown): value is DesktopMenuAction {
  return typeof value === 'string' && (DESKTOP_MENU_ACTIONS as readonly string[]).includes(value)
}

interface ProjectSummary {
  id: string
  name: string
  workspaceName: string
}

export interface ProjectSelection {
  selectionId: string
  directory: string
  workspaceName: string
  existingProject?: ProjectSummary
}

export interface ProjectRegistration {
  project: ProjectSummary
  created: boolean
}

/** Native capabilities used by the shared UI; no Electron runtime types. */
export interface NativeBridge {
  readonly apiBaseUrl: string
  readonly platform: DesktopPlatform
  readonly desktopMenu: DesktopMenuBridge
  pickProjectDirectory: () => Promise<ProjectSelection | null>
  confirmProject: (selectionId: string, name: string) => Promise<ProjectRegistration>
  discardProjectSelection: (selectionId: string) => Promise<void>
  getProjectDirectory: (id: string) => Promise<string>
  syncWindowTheme: (chrome: WindowThemeChrome) => Promise<void>
  openExternalUrl: (url: string) => Promise<void>
  copyText: (text: string) => Promise<void>
}
