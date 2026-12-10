import type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  NativeBridge,
  ProjectSelection,
  WindowThemeChrome,
} from '@ashore/native-bridge'

export type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  ProjectSelection,
  WindowThemeChrome,
}

type ProjectBridge = Pick<
  NativeBridge,
  'pickProjectDirectory' | 'confirmProject' | 'discardProjectSelection' | 'getProjectDirectory'
>

export const defaultAppVersion =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.0.0'

export interface Platform extends Omit<
  NativeBridge,
  'platform' | 'desktopMenu' | 'syncWindowTheme' | keyof ProjectBridge
> {
  kind: 'desktop' | 'web'
  appVersion: string
  desktopPlatform?: DesktopPlatform
  projects?: ProjectBridge
  desktopMenu?: DesktopMenuBridge
  syncWindowTheme?: (chrome: WindowThemeChrome) => Promise<void>
}
