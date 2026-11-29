import type {
  DesktopMenuAction,
  DesktopMenuState,
  DesktopPlatform,
  NativeBridge,
  WindowMaterial,
} from '@learn-electron/native-bridge'

export type { DesktopMenuAction, DesktopMenuState, DesktopPlatform, WindowMaterial }

export interface DesktopMenuBridge {
  getState: () => Promise<DesktopMenuState>
  runAction: (action: DesktopMenuAction) => Promise<void>
  setLaunchAtLogin: (enabled: boolean) => Promise<boolean>
  setWakeShortcut: (enabled: boolean) => Promise<boolean>
}

export interface Platform extends Omit<
  NativeBridge,
  | 'platform'
  | 'windowMaterial'
  | 'createProject'
  | 'getDesktopMenuState'
  | 'runDesktopMenuAction'
  | 'setLaunchAtLogin'
  | 'setWakeShortcut'
> {
  kind: 'desktop' | 'web'
  desktopPlatform?: DesktopPlatform
  windowMaterial?: WindowMaterial
  createProject?: NativeBridge['createProject']
  desktopMenu?: DesktopMenuBridge
}
