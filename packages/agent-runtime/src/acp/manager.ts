import { resolve } from 'node:path'
import {
  AcpRuntimeError,
  isObject,
  type AcpAgentCapabilities,
  type AcpConfigOption,
  type AcpManager,
  type AcpManagerOptions,
  type AcpMcpCapabilities,
  type AcpProfileResolver,
  type AcpProfileRuntimeConfig,
  type AcpProfileStateSnapshot,
  type AgentEngine,
} from '../contracts/index.ts'
import { createAcpEngine } from './engine.ts'
import { cloneConfigOptions, parseSessionConfigOptions } from './events.ts'
import { AcpSession } from './session.ts'
import { AcpStdioTransport, JsonRpcRemoteError } from './transport.ts'

const IDLE_TTL_MS = 10 * 60_000
const CLIENT_INFO = { name: 'ashore', version: '0.1.0' } as const

export interface PooledAcpConnection {
  readonly key: string
  readonly profileId: string
  readonly capabilities: AcpAgentCapabilities
  readonly transport: AcpStdioTransport
  readonly sessions: Map<string, AcpSession>
  attachSession(
    sessionId: string,
    options?: { mcpFingerprint?: string; initialConfigOptions?: AcpConfigOption[] },
  ): AcpSession
  detachSession(sessionId: string): void
  markBusy(): () => void
  close(): Promise<void>
}

function normalizeWorkspaceKey(cwd: string): string {
  const resolved = resolve(cwd)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function classifyAcpError(error: unknown, fallbackMessage: string): AcpRuntimeError {
  if (error instanceof AcpRuntimeError) return error
  if (error instanceof JsonRpcRemoteError) {
    const lower = error.message.toLowerCase()
    if (
      error.rpcCode === -32000 ||
      /(?:auth|unauthoriz|login|api[\s_-]?key|credential|token)/i.test(lower)
    ) {
      return new AcpRuntimeError('acp_auth_required', `ACP 代理需要认证：${error.message}`, {
        cause: error,
      })
    }
    if (error.rpcCode === -32002 || /session.*not found|unknown session/i.test(lower)) {
      return new AcpRuntimeError(
        'acp_session_unavailable',
        `ACP 外部会话已不可用：${error.message}`,
        { cause: error },
      )
    }
    return new AcpRuntimeError('acp_protocol_error', `ACP 协议错误：${error.message}`, {
      cause: error,
    })
  }
  return new AcpRuntimeError(
    'acp_protocol_error',
    error instanceof Error && error.message.trim() ? error.message.trim() : fallbackMessage,
    { cause: error },
  )
}

function parseInitializeCapabilities(raw: unknown): AcpAgentCapabilities {
  if (!isObject(raw)) {
    throw new AcpRuntimeError('acp_protocol_error', 'ACP initialize 响应格式无效')
  }
  const caps = isObject(raw.agentCapabilities) ? raw.agentCapabilities : {}
  const promptCaps = isObject(caps.promptCapabilities) ? caps.promptCapabilities : {}
  const sessionCaps = isObject(caps.sessionCapabilities) ? caps.sessionCapabilities : {}
  const rawMcpCaps = isObject(caps.mcpCapabilities) ? caps.mcpCapabilities : undefined
  const mcpCapabilities: AcpMcpCapabilities = {
    stdio: rawMcpCaps?.stdio !== false,
    http: Boolean(rawMcpCaps?.http),
  }
  const agentInfo = isObject(raw.agentInfo) ? raw.agentInfo : {}
  return {
    protocolVersion: typeof raw.protocolVersion === 'number' ? raw.protocolVersion : 1,
    loadSession: Boolean(caps.loadSession),
    supportsImages: Boolean(promptCaps.image),
    ...(isObject(sessionCaps.close) ? { supportsCloseSession: true } : {}),
    mcpCapabilities,
    ...(typeof agentInfo.name === 'string' && agentInfo.name.trim()
      ? { agentName: agentInfo.name.trim() }
      : {}),
    ...(typeof agentInfo.version === 'string' && agentInfo.version.trim()
      ? { agentVersion: agentInfo.version.trim() }
      : {}),
  }
}

export class AcpConnectionPool implements AcpManager {
  private readonly connections = new Map<string, PooledAcpConnection>()
  private readonly connecting = new Map<string, Promise<PooledAcpConnection>>()
  private readonly snapshots = new Map<string, AcpProfileStateSnapshot>()
  private readonly options: AcpManagerOptions | undefined
  private closed = false

  constructor(options?: AcpManagerOptions) {
    this.options = options
  }

  createEngine(resolver: AcpProfileResolver): AgentEngine {
    return createAcpEngine(this, resolver)
  }

  snapshot(profileId: string): AcpProfileStateSnapshot | undefined {
    return this.snapshots.get(profileId)
  }

  findSession(profileId: string, cwd: string, sessionId: string): AcpSession | undefined {
    const key = `${profileId}\0${normalizeWorkspaceKey(cwd)}`
    const connection = this.connections.get(key)
    if (!connection?.transport.isAlive()) return undefined
    return connection.sessions.get(sessionId)
  }

  private recordError(profileId: string, error: unknown, fallback: string, signal?: AbortSignal) {
    const classified = classifyAcpError(error, fallback)
    if (!signal?.aborted) {
      this.snapshots.set(profileId, { status: 'error', lastError: classified.message })
    }
    return classified
  }

  async acquireConnection(
    config: AcpProfileRuntimeConfig,
    cwd: string,
    signal?: AbortSignal,
  ): Promise<PooledAcpConnection> {
    if (this.closed) throw new AcpRuntimeError('acp_process_exited', 'ACP 运行时已关闭')
    const key = `${config.id}\0${normalizeWorkspaceKey(cwd)}`
    const existing = this.connections.get(key)
    if (existing?.transport.isAlive()) return existing
    const inFlight = this.connecting.get(key)
    if (inFlight) return inFlight

    const promise = this.openConnection(key, config, cwd, signal)
      .then((connection) => {
        this.connections.set(key, connection)
        const prevOptions = this.snapshots.get(config.id)?.capabilities?.configOptions
        this.snapshots.set(config.id, {
          status: 'connected',
          capabilities: {
            ...connection.capabilities,
            ...(prevOptions?.length ? { configOptions: prevOptions } : {}),
          },
        })
        return connection
      })
      .catch((error: unknown) => {
        throw this.recordError(config.id, error, 'ACP 代理连接失败', signal)
      })
      .finally(() => {
        if (this.connecting.get(key) === promise) this.connecting.delete(key)
      })
    this.connecting.set(key, promise)
    return promise
  }

  async recycleConnection(connection: PooledAcpConnection): Promise<void> {
    if (this.connections.get(connection.key) === connection) this.connections.delete(connection.key)
    await connection.close()
  }

  async testProfile(
    config: AcpProfileRuntimeConfig,
    cwd: string,
    signal?: AbortSignal,
  ): Promise<AcpAgentCapabilities> {
    let connection: PooledAcpConnection | undefined
    try {
      connection = await this.openConnection(`probe\0${config.id}`, config, cwd, signal, true)
      let capabilities = connection.capabilities
      // Best-effort session/new probe to discover standard configOptions before first user turn.
      try {
        const created = await connection.transport.request(
          'session/new',
          { cwd, mcpServers: [] },
          { timeoutMs: config.timeoutMs, ...(signal ? { signal } : {}) },
        )
        const configOptions = parseSessionConfigOptions(created)
        if (configOptions?.length) {
          capabilities = { ...capabilities, configOptions }
        }
        if (
          capabilities.supportsCloseSession &&
          isObject(created) &&
          typeof created.sessionId === 'string' &&
          created.sessionId.trim()
        ) {
          await connection.transport
            .request(
              'session/close',
              { sessionId: created.sessionId.trim() },
              { timeoutMs: 2_000, ...(signal ? { signal } : {}) },
            )
            .catch(() => undefined)
        }
      } catch (probeError) {
        if (signal?.aborted) throw probeError
      }
      this.snapshots.set(config.id, {
        status: this.hasLiveConnection(config.id) ? 'connected' : 'idle',
        capabilities,
      })
      return capabilities
    } catch (error) {
      throw this.recordError(config.id, error, 'ACP 代理连接探测失败', signal)
    } finally {
      await connection?.close()
    }
  }

  notifyProfileConfigOptions(profileId: string, configOptions: AcpConfigOption[]): void {
    const cloned = cloneConfigOptions(configOptions)
    if (!cloned?.length) return
    const prev = this.snapshots.get(profileId)
    if (prev?.capabilities) {
      this.snapshots.set(profileId, {
        ...prev,
        capabilities: { ...prev.capabilities, configOptions: cloned },
      })
    }
    this.options?.onProfileConfigOptions?.(profileId, cloned)
  }

  async disconnectProfile(profileId: string): Promise<void> {
    const targets = [...this.connections.values()].filter((conn) => conn.profileId === profileId)
    for (const target of targets) this.connections.delete(target.key)
    await Promise.allSettled(targets.map((target) => target.close()))
    const prev = this.snapshots.get(profileId)
    if (prev?.status === 'connected') {
      this.snapshots.set(profileId, {
        ...(prev.capabilities ? { capabilities: prev.capabilities } : {}),
        status: 'idle',
      })
    }
  }

  async close(): Promise<void> {
    this.closed = true
    const all = [...this.connections.values()]
    this.connections.clear()
    await Promise.allSettled(all.map((connection) => connection.close()))
  }

  private hasLiveConnection(profileId: string): boolean {
    for (const connection of this.connections.values()) {
      if (connection.profileId === profileId && connection.transport.isAlive()) return true
    }
    return false
  }

  private async openConnection(
    key: string,
    config: AcpProfileRuntimeConfig,
    cwd: string,
    signal?: AbortSignal,
    ephemeral = false,
  ): Promise<PooledAcpConnection> {
    const sessions = new Map<string, AcpSession>()
    let activeRuns = 0
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    let capabilities: AcpAgentCapabilities | undefined

    const clearIdleTimer = () => {
      if (!idleTimer) return
      clearTimeout(idleTimer)
      idleTimer = undefined
    }

    const transport = await AcpStdioTransport.spawn(
      {
        command: config.command,
        args: config.args,
        cwd,
        ...(config.env ? { env: config.env } : {}),
        ...(signal ? { signal } : {}),
      },
      {
        onNotification: (method, params) => {
          if (method !== 'session/update' || !isObject(params)) return
          const sessionId = typeof params.sessionId === 'string' ? params.sessionId : undefined
          if (!sessionId) return
          sessions.get(sessionId)?.dispatchUpdate(params.update)
        },
        onRequest: async (method, params) => {
          if (method === 'session/request_permission') {
            const sessionId =
              isObject(params) && typeof params.sessionId === 'string'
                ? params.sessionId
                : undefined
            const session = sessionId ? sessions.get(sessionId) : undefined
            return session
              ? session.dispatchPermissionRequest(params)
              : { outcome: { outcome: 'cancelled' } }
          }
          throw new JsonRpcRemoteError(-32601, `Client does not support method: ${method}`)
        },
        onClose: () => {
          clearIdleTimer()
          if (!ephemeral && this.connections.get(key)?.transport === transport) {
            this.connections.delete(key)
          }
          if (!ephemeral && !this.hasLiveConnection(config.id)) {
            const prev = this.snapshots.get(config.id)
            if (prev?.status === 'connected') {
              this.snapshots.set(config.id, { ...prev, status: 'idle' })
            }
          }
        },
      },
    )

    try {
      const initResult = await transport.request(
        'initialize',
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
          clientInfo: CLIENT_INFO,
        },
        { timeoutMs: config.timeoutMs, ...(signal ? { signal } : {}) },
      )
      capabilities = parseInitializeCapabilities(initResult)
    } catch (error) {
      await transport.close()
      throw error
    }

    const connection: PooledAcpConnection = {
      key,
      profileId: config.id,
      capabilities,
      transport,
      sessions,
      attachSession: (sessionId, sessionOptions) => {
        const existing = sessions.get(sessionId)
        if (existing) {
          if (sessionOptions?.mcpFingerprint !== undefined) {
            existing.mcpFingerprint = sessionOptions.mcpFingerprint
          }
          if (sessionOptions?.initialConfigOptions?.length) {
            existing.updateConfigOptions(sessionOptions.initialConfigOptions)
          }
          return existing
        }
        const session = new AcpSession(sessionId, transport, {
          ...(sessionOptions?.mcpFingerprint !== undefined
            ? { mcpFingerprint: sessionOptions.mcpFingerprint }
            : {}),
          ...(sessionOptions?.initialConfigOptions?.length
            ? { initialConfigOptions: sessionOptions.initialConfigOptions }
            : {}),
          onConfigOptions: (options) => {
            if (!ephemeral) this.notifyProfileConfigOptions(config.id, options)
          },
        })
        sessions.set(sessionId, session)
        if (!ephemeral && sessionOptions?.initialConfigOptions?.length) {
          this.notifyProfileConfigOptions(config.id, sessionOptions.initialConfigOptions)
        }
        return session
      },
      detachSession: (sessionId) => {
        const existing = sessions.get(sessionId)
        if (!existing) return
        existing.dispose()
        sessions.delete(sessionId)
      },
      markBusy: () => {
        activeRuns++
        clearIdleTimer()
        let released = false
        return () => {
          if (released) return
          released = true
          activeRuns = Math.max(0, activeRuns - 1)
          if (!ephemeral && activeRuns === 0 && capabilities?.loadSession) {
            clearIdleTimer()
            idleTimer = setTimeout(() => {
              if (activeRuns === 0 && this.connections.get(key) === connection) {
                void this.recycleConnection(connection)
              }
            }, IDLE_TTL_MS)
            idleTimer.unref()
          }
        }
      },
      close: async () => {
        clearIdleTimer()
        for (const session of sessions.values()) session.dispose()
        sessions.clear()
        await transport.close()
      },
    }
    return connection
  }
}

export function createAcpManager(options?: AcpManagerOptions): AcpManager {
  return new AcpConnectionPool(options)
}
