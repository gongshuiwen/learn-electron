export type ThemeSource = 'system' | 'light' | 'dark'
export type ThemePalette = 'default' | 'brand'
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'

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
  onStateChange: (listener: (state: DesktopMenuState) => void) => () => void
}

export function isThemeSource(value: unknown): value is ThemeSource {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function isThemePalette(value: unknown): value is ThemePalette {
  return value === 'default' || value === 'brand'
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
  getTheme: () => Promise<ThemeSource>
  setTheme: (source: ThemeSource) => Promise<ThemeSource>
  getPalette: () => Promise<ThemePalette>
  setPalette: (palette: ThemePalette) => Promise<ThemePalette>
  openExternalUrl: (url: string) => Promise<void>
  copyText: (text: string) => Promise<void>
}
