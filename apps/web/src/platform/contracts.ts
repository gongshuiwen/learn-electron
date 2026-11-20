import type { NativeBridge } from '@learn-electron/native-bridge'

export interface Platform extends Omit<NativeBridge, 'createProject'> {
  kind: 'desktop' | 'web'
  createProject?: NativeBridge['createProject']
}
