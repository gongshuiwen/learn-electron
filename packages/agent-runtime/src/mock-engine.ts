import { setTimeout as delay } from 'node:timers/promises'
import type { AgentEngine, EngineInfo } from './contracts/index.ts'

/** Explicit demo/test engine. It never silently replaces an unconfigured Pi. */
export function createMockEngine(): AgentEngine {
  let closed = false
  return {
    meta() {
      return Promise.resolve<EngineInfo>({
        engine: 'mock',
        model: { provider: 'demo', id: 'deterministic' },
        capabilities: { tools: false },
      })
    },
    async run(input) {
      if (closed) throw new Error('演示引擎已关闭')
      let steeredNote: string | undefined
      input.onSessionControl?.({
        steer(text) {
          steeredNote = text
          return Promise.resolve()
        },
      })
      const text = `演示回复：${steeredNote ? `${input.message}（已按插话调整：${steeredNote}）` : input.message}\n\n这是显式启用的模拟引擎，未调用真实模型。`
      for (const delta of text.match(/.{1,5}/gs) ?? []) {
        await delay(18, undefined, { signal: input.signal })
        input.onDelta(delta)
      }
      return { text }
    },
    close() {
      closed = true
      return Promise.resolve()
    },
  }
}
