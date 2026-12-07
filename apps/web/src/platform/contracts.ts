import type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  NativeBridge,
  ProjectSelection,
  WindowMaterial,
} from '@ashore/native-bridge'

export type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  ProjectSelection,
  WindowMaterial,
}

type ProjectBridge = Pick<
  NativeBridge,
  'pickProjectDirectory' | 'confirmProject' | 'discardProjectSelection' | 'getProjectDirectory'
>

export const defaultAppVersion =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.0.0'

export interface Platform extends Omit<
  NativeBridge,
  'platform' | 'windowMaterial' | 'desktopMenu' | keyof ProjectBridge
> {
  kind: 'desktop' | 'web'
  appVersion: string
  desktopPlatform?: DesktopPlatform
  windowMaterial?: WindowMaterial
  projects?: ProjectBridge
  desktopMenu?: DesktopMenuBridge
}
