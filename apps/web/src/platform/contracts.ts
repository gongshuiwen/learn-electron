import type { NativeBridge } from '@learn-electron/native-bridge'

export interface Platform extends NativeBridge {
  kind: 'desktop' | 'web'
}
