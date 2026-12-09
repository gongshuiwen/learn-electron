import type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  NativeBridge,
  ProjectSelection,
  ThemePalette,
  ThemeSource,
} from '@ashore/native-bridge'

export type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  ProjectSelection,
  ThemePalette,
}

type ProjectBridge = Pick<
  NativeBridge,
  'pickProjectDirectory' | 'confirmProject' | 'discardProjectSelection' | 'getProjectDirectory'
>

export const defaultAppVersion =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.0.0'

export interface Platform extends Omit<
  NativeBridge,
  'platform' | 'desktopMenu' | keyof ProjectBridge
> {
  kind: 'desktop' | 'web'
  appVersion: string
  desktopPlatform?: DesktopPlatform
  projects?: ProjectBridge
  desktopMenu?: DesktopMenuBridge
  getInitialTheme?: () => ThemeSource
  getInitialPalette?: () => ThemePalette
}
