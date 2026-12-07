import type { NativeBridge } from '@ashore/native-bridge'

declare global {
  const __APP_VERSION__: string

  interface Window {
    electronAPI?: NativeBridge
  }
}
