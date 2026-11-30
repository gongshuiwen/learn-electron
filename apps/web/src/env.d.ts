import type { NativeBridge } from '@ashore/native-bridge'

declare global {
  interface Window {
    electronAPI?: NativeBridge
  }
}
