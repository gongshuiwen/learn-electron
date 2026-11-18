import type { NativeBridge } from '@learn-electron/native-bridge'

declare global {
  interface Window {
    electronAPI?: NativeBridge
  }
}
