import type { AgentEngine } from '@ashore/agent-runtime'

/** Read-only engine lookup port consumed by ChatService and RunExecutor. */
export interface EngineResolver {
  readonly defaultId: string
  defaultEngine(): AgentEngine
  get(id: string): AgentEngine | undefined
}

/** Composition-root registry managing one default engine and optional additional engines. */
export class EngineRegistry implements EngineResolver {
  private readonly engines = new Map<string, AgentEngine>()
  readonly defaultId: string

  constructor(defaultId: string, defaultEngine: AgentEngine) {
    if (!defaultId.trim()) throw new Error('默认引擎标识不能为空')
    this.defaultId = defaultId
    this.engines.set(defaultId, defaultEngine)
  }

  register(id: string, engine: AgentEngine): this {
    if (!id.trim()) throw new Error('引擎标识不能为空')
    if (this.engines.has(id)) throw new Error(`引擎标识已注册: ${id}`)
    this.engines.set(id, engine)
    return this
  }

  defaultEngine(): AgentEngine {
    return this.engines.get(this.defaultId)!
  }

  get(id: string): AgentEngine | undefined {
    return this.engines.get(id)
  }

  /** Concurrently close all registered engines without short-circuiting on a single failure. */
  async closeAll(): Promise<void> {
    const entries = [...this.engines.values()].reverse()
    const results = await Promise.allSettled(entries.map((engine) => engine.close()))
    const rejected = results.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    )
    if (rejected) throw rejected.reason
  }
}

export function asEngineResolver(
  engineOrResolver: AgentEngine | EngineResolver,
  fallbackId = 'default',
): EngineResolver {
  return typeof (engineOrResolver as EngineResolver).defaultEngine === 'function'
    ? (engineOrResolver as EngineResolver)
    : new EngineRegistry(fallbackId, engineOrResolver as AgentEngine)
}
