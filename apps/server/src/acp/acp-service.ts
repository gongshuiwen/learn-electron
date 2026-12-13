import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  AcpRuntimeError,
  createAcpManager,
  type AcpAgentCapabilities,
  type AcpConfigOption,
  type AcpManager,
  type AcpProfileResolver,
  type AcpProfileRuntimeConfig,
  type AgentEngine,
} from '@ashore/agent-runtime'
import type { AcpAgentsState, AcpAgentView, SaveAcpAgentRequest } from '../contracts/index.ts'
import { ProtectedFile } from '../infra/index.ts'
import {
  connectionConfigChanged,
  decodeSavedAcpState,
  parseSaveAcpAgentInput,
  resolveSavedAcpProfile,
  toAcpAgentView,
  toCachedCapabilities,
  type CachedAcpCapabilities,
  type ParsedAcpAgentInput,
  type SavedAcpProfile,
  type SavedAcpState,
} from './config.ts'
import { AcpServiceError } from './errors.ts'

export interface AcpServiceOptions {
  dataDir: string
  allowAcp: boolean
  isBusy: (profileId: string) => boolean
  onProfileRemoved?: (profileId: string) => void
}

export class AcpService implements AcpProfileResolver {
  private readonly changing = new Set<string>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly shutdown = new AbortController()
  private tail: Promise<unknown> = Promise.resolve()
  private closed = false
  private closePromise: Promise<void> | undefined

  private constructor(
    private state: SavedAcpState,
    private readonly file: ProtectedFile<SavedAcpState>,
    private readonly manager: AcpManager,
    private readonly options: AcpServiceOptions,
  ) {}

  static async create(options: AcpServiceOptions): Promise<AcpService> {
    const file = new ProtectedFile<SavedAcpState>(
      join(options.dataDir, 'acp'),
      'profiles.json',
      decodeSavedAcpState,
      'ACP 代理配置',
    )
    const state = await file.load(() => ({ version: 1, profiles: [] }))
    const holder: { service?: AcpService } = {}
    const manager = await createAcpManager({
      onProfileConfigOptions: (profileId, configOptions) => {
        holder.service?.persistConfigOptions(profileId, configOptions)
      },
    })
    holder.service = new AcpService(state, file, manager, options)
    return holder.service
  }

  private guard<T>(operation: () => Promise<T>, profileId?: string): Promise<T> {
    if (this.closed) return Promise.reject(new AcpServiceError('shutting_down', '服务正在停止'))
    if (profileId && (this.changing.has(profileId) || this.options.isBusy(profileId))) {
      return Promise.reject(
        new AcpServiceError(
          'acp_profile_busy',
          '该 ACP 代理正在被活动任务使用或更新中，请稍后再试',
        ),
      )
    }
    if (profileId) this.changing.add(profileId)
    const result = Promise.resolve()
      .then(() => {
        if (this.closed) throw new AcpServiceError('shutting_down', '服务正在停止')
        return operation()
      })
      .finally(() => {
        if (profileId) this.changing.delete(profileId)
      })
    this.pending.add(result)
    void result.then(
      () => this.pending.delete(result),
      () => this.pending.delete(result),
    )
    return result
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(() => {
      if (this.closed) throw new AcpServiceError('shutting_down', '服务正在停止')
      return operation()
    })
    this.tail = result.catch(() => undefined)
    return result
  }

  private async commit(next: SavedAcpState): Promise<void> {
    await this.file.save(next)
    this.state = next
  }

  private findProfile(id: string): SavedAcpProfile {
    const profile = this.state.profiles.find((item) => item.id === id)
    if (!profile) throw new AcpServiceError('acp_profile_not_found', 'ACP 代理配置不存在')
    return profile
  }

  private assertEnabled(): void {
    if (!this.options.allowAcp) {
      throw new AcpServiceError('acp_disabled', '当前运行模式未启用本地 ACP 代理')
    }
  }

  private viewOf(saved: SavedAcpProfile): AcpAgentView {
    return toAcpAgentView(saved, this.manager.snapshot(saved.id), this.options.allowAcp)
  }

  private updateCachedCapabilities(
    profileId: string,
    compute: (current: SavedAcpProfile) => CachedAcpCapabilities,
  ): Promise<void> {
    if (this.closed) return Promise.resolve()
    return this.enqueue(async () => {
      const index = this.state.profiles.findIndex((item) => item.id === profileId)
      if (index < 0) return
      const current = this.state.profiles[index]!
      const next = compute(current)
      if (JSON.stringify(current.cachedCapabilities) === JSON.stringify(next)) return
      const profiles = [...this.state.profiles]
      profiles[index] = { ...current, cachedCapabilities: next }
      await this.commit({ ...this.state, profiles })
    })
  }

  private wrapRuntimeError(error: unknown, fallbackMessage: string): never {
    if (this.closed) throw new AcpServiceError('shutting_down', '服务正在停止')
    if (error instanceof AcpRuntimeError && error.code === 'acp_auth_required') {
      throw new AcpServiceError('acp_auth_required', error.message, { cause: error })
    }
    throw new AcpServiceError(
      'acp_connection_failed',
      error instanceof Error ? error.message : fallbackMessage,
      { cause: error },
    )
  }

  private persistCapabilities(
    profileId: string,
    capabilities: AcpAgentCapabilities,
  ): Promise<void> {
    return this.updateCachedCapabilities(profileId, (current) =>
      toCachedCapabilities(capabilities, current.cachedCapabilities?.configOptions),
    )
  }

  private persistConfigOptions(profileId: string, configOptions: AcpConfigOption[]): void {
    if (!configOptions.length) return
    void this.updateCachedCapabilities(profileId, (current) => {
      const runtimeCaps = this.manager.snapshot(profileId)?.capabilities
      const base =
        current.cachedCapabilities ??
        (runtimeCaps
          ? toCachedCapabilities(runtimeCaps)
          : { loadSession: false, supportsImages: false })
      return { ...base, configOptions }
    }).catch(() => undefined)
  }

  cachedConfigOptions(profileId: string): AcpConfigOption[] | undefined {
    const saved = this.state.profiles.find((item) => item.id === profileId)
    if (!saved) return undefined
    const runtime = this.manager.snapshot(profileId)?.capabilities?.configOptions
    const source = runtime?.length ? runtime : saved.cachedCapabilities?.configOptions
    return source?.map((option) => ({ ...option, options: [...option.options] }))
  }

  cachedCapabilities(profileId: string) {
    const saved = this.state.profiles.find((item) => item.id === profileId)
    if (!saved) return undefined
    const runtime = this.manager.snapshot(profileId)?.capabilities
    if (runtime) {
      return {
        supportsImages: runtime.supportsImages,
        supportsLoadSession: runtime.loadSession,
        supportsMcpHttp: Boolean(runtime.mcpCapabilities?.http),
      }
    }
    if (!saved.cachedCapabilities) return undefined
    return {
      supportsImages: saved.cachedCapabilities.supportsImages,
      supportsLoadSession: saved.cachedCapabilities.loadSession,
      supportsMcpHttp: Boolean(saved.cachedCapabilities.supportsMcpHttp),
    }
  }

  isEnabled(): boolean {
    return this.options.allowAcp
  }

  createEngine(): AgentEngine {
    return this.manager.createEngine(this)
  }

  resolveProfile(profileId: string): AcpProfileRuntimeConfig | undefined {
    const saved = this.state.profiles.find((item) => item.id === profileId)
    if (!saved) return undefined
    return {
      id: saved.id,
      name: saved.name,
      preset: saved.preset,
      enabled: saved.enabled,
      command: saved.command,
      args: [...saved.args],
      ...(Object.keys(saved.env).length ? { env: { ...saved.env } } : {}),
      timeoutMs: saved.timeoutMs,
    }
  }

  profileSummary(profileId: string) {
    const saved = this.state.profiles.find((item) => item.id === profileId)
    return saved
      ? { id: saved.id, name: saved.name, preset: saved.preset, enabled: saved.enabled }
      : undefined
  }

  assertProfileUsable(profileId: string) {
    if (this.closed) throw new AcpServiceError('shutting_down', '服务正在停止')
    this.assertEnabled()
    const saved = this.findProfile(profileId)
    if (!saved.enabled) {
      throw new AcpServiceError('invalid_request', '所选 ACP 代理已停用，请先启用后再发起会话')
    }
    return { id: saved.id, name: saved.name, preset: saved.preset, enabled: saved.enabled }
  }

  status(): AcpAgentsState {
    return {
      enabled: this.options.allowAcp,
      profiles: this.state.profiles.map((saved) => this.viewOf(saved)),
    }
  }

  async save(input: SaveAcpAgentRequest, id?: string): Promise<AcpAgentsState> {
    this.assertEnabled()
    let parsed: ParsedAcpAgentInput
    try {
      parsed = parseSaveAcpAgentInput(input)
    } catch (error) {
      throw new AcpServiceError(
        'invalid_request',
        error instanceof Error ? error.message : 'ACP 代理配置无效',
      )
    }
    return this.guard(
      () =>
        this.enqueue(async () => {
          const existing = id !== undefined ? this.findProfile(id) : undefined
          const normalized = resolveSavedAcpProfile(parsed, existing)
          const changed = existing ? connectionConfigChanged(existing, normalized) : false
          const saved: SavedAcpProfile = existing
            ? {
                ...normalized,
                id: existing.id,
                ...(changed || !existing.cachedCapabilities
                  ? {}
                  : { cachedCapabilities: existing.cachedCapabilities }),
              }
            : { ...normalized, id: randomUUID() }
          const profiles = existing
            ? this.state.profiles.map((item) => (item.id === existing.id ? saved : item))
            : [...this.state.profiles, saved]
          await this.commit({ ...this.state, profiles })
          if (changed) await this.manager.disconnectProfile(saved.id)
          return this.status()
        }),
      id,
    )
  }

  async remove(id: string): Promise<AcpAgentsState> {
    this.assertEnabled()
    return this.guard(
      () =>
        this.enqueue(async () => {
          this.findProfile(id)
          const profiles = this.state.profiles.filter((item) => item.id !== id)
          await this.commit({ ...this.state, profiles })
          this.options.onProfileRemoved?.(id)
          await this.manager.disconnectProfile(id)
          return this.status()
        }),
      id,
    )
  }

  test(id: string): Promise<AcpAgentView> {
    return this.guard(async () => {
      this.assertEnabled()
      const saved = this.findProfile(id)
      const probeCwd = join(this.options.dataDir, 'acp', 'probe-cwd')
      await mkdir(probeCwd, { recursive: true, mode: 0o700 })
      let capabilities: AcpAgentCapabilities
      try {
        capabilities = await this.manager.testProfile(saved, probeCwd, this.shutdown.signal)
      } catch (error) {
        this.wrapRuntimeError(error, 'ACP 代理连接探测失败')
      }
      await this.persistCapabilities(id, capabilities)
      return this.viewOf(this.findProfile(id))
    }, id)
  }

  close(): Promise<void> {
    this.closePromise ??= (async () => {
      this.closed = true
      this.shutdown.abort()
      try {
        await Promise.allSettled([...this.pending])
        await this.tail.catch(() => undefined)
      } finally {
        await this.manager.close()
      }
    })()
    return this.closePromise
  }
}
