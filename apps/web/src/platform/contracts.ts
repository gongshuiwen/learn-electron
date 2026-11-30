import type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  NativeBridge,
  WindowMaterial,
} from '@learn-electron/native-bridge'

export type {
  DesktopMenuAction,
  DesktopMenuBridge,
  DesktopMenuState,
  DesktopPlatform,
  WindowMaterial,
}

export interface Platform extends Omit<
  NativeBridge,
  'platform' | 'windowMaterial' | 'createProject' | 'desktopMenu'
> {
  kind: 'desktop' | 'web'
  desktopPlatform?: DesktopPlatform
  windowMaterial?: WindowMaterial
  createProject?: NativeBridge['createProject']
  desktopMenu?: DesktopMenuBridge
}
