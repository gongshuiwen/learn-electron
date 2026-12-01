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

export interface Platform extends Omit<
  NativeBridge,
  'platform' | 'windowMaterial' | 'desktopMenu' | keyof ProjectBridge
> {
  kind: 'desktop' | 'web'
  desktopPlatform?: DesktopPlatform
  windowMaterial?: WindowMaterial
  projects?: ProjectBridge
  desktopMenu?: DesktopMenuBridge
}
