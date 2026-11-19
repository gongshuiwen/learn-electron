import type { NativeBridge } from '@learn-electron/native-bridge'

export interface Platform extends Omit<NativeBridge, 'createReadOnlyAgent'> {
  kind: 'desktop' | 'web'
  createReadOnlyAgent?: NativeBridge['createReadOnlyAgent']
}
