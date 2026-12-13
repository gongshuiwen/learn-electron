import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  createMcpManager,
  type AcpMcpServerSpec,
  type McpCallResult,
  type McpManager,
  type McpRunToolsResolution,
  type McpToolSummary,
} from '@ashore/agent-runtime'
import type { McpServersState, McpServerView, SaveMcpServerRequest } from '../contracts/index.ts'
import { ProtectedFile } from '../infra/index.ts'
import {
  connectionConfigChanged,
  decodeSavedMcpState,
  parseSaveMcpServerInput,
  resolveSavedMcpServerConfig,
  toMcpServerView,
  type ParsedMcpServerInput,
  type SavedMcpServer,
  type SavedMcpState,
} from './config.ts'
import { McpServiceError } from './errors.ts'

export interface McpServiceOptions {
  dataDir: string
  allowStdio: boolean
  isBusy: (serverId: string) => boolean
  isForbiddenUrl?: (url: URL) => boolean
  onServerRemoved?: (serverId: string) => void
}

export class McpService {
  private readonly changing = new Set<string>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly shutdown = new AbortController()
  private tail: Promise<unknown> = Promise.resolve()
  private closed = false
  private closePromise: Promise<void> | undefined

  private constructor(
    private state: SavedMcpState,
    private readonly file: ProtectedFile<SavedMcpState>,
    private readonly manager: McpManager,
    private readonly options: McpServiceOptions,
  ) {}

  static async create(options: McpServiceOptions): Promise<McpService> {
    const file = new ProtectedFile<SavedMcpState>(
      join(options.dataDir, 'mcp'),
      'servers.json',
      decodeSavedMcpState,
      'MCP 服务器配置',
    )
    const state = await file.load(() => ({ version: 1, servers: [] }))
    const holder: { service?: McpService } = {}
    const manager = await createMcpManager({
      defaultCwd: join(options.dataDir, 'mcp', 'cwd'),
      allowStdio: options.allowStdio,
      ...(options.isForbiddenUrl ? { isForbiddenUrl: options.isForbiddenUrl } : {}),
      onToolsChanged: (serverId, tools) => {
        void holder.service?.persistCachedTools(serverId, tools).catch(() => undefined)
      },
    })
    holder.service = new McpService(state, file, manager, options)
    return holder.service
  }

  private guard<T>(operation: () => Promise<T>, serverId?: string): Promise<T> {
    if (this.closed) return Promise.reject(new McpServiceError('shutting_down', '服务正在停止'))
    if (serverId && (this.changing.has(serverId) || this.options.isBusy(serverId))) {
      return Promise.reject(
        new McpServiceError(
          'mcp_server_busy',
          '该 MCP 服务器正在被活动任务使用或更新中，请稍后再试',
        ),
      )
    }
    if (serverId) this.changing.add(serverId)
    const result = Promise.resolve()
      .then(() => {
        if (this.closed) throw new McpServiceError('shutting_down', '服务正在停止')
        return operation()
      })
      .finally(() => {
        if (serverId) this.changing.delete(serverId)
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
      if (this.closed) throw new McpServiceError('shutting_down', '服务正在停止')
      return operation()
    })
    this.tail = result.catch(() => undefined)
    return result
  }

  private async commit(next: SavedMcpState): Promise<void> {
    await this.file.save(next)
    this.state = next
  }

  private findServer(id: string): SavedMcpServer {
    const server = this.state.servers.find((item) => item.id === id)
    if (!server) throw new McpServiceError('mcp_server_not_found', 'MCP 服务器不存在')
    return server
  }

  private viewOf(saved: SavedMcpServer): McpServerView {
    return toMcpServerView(saved, this.manager.status(saved.id))
  }

  private persistCachedTools(serverId: string, tools: McpToolSummary[]): Promise<void> {
    if (this.closed) return Promise.resolve()
    return this.enqueue(async () => {
      const index = this.state.servers.findIndex((item) => item.id === serverId)
      if (index < 0) return
      const current = this.state.servers[index]!
      if (JSON.stringify(current.cachedTools) === JSON.stringify(tools)) return
      const updated: SavedMcpServer = { ...current, cachedTools: structuredClone(tools) }
      const servers = [...this.state.servers]
      servers[index] = updated
      await this.commit({ ...this.state, servers })
    })
  }

  isStdioEnabled(): boolean {
    return this.options.allowStdio
  }

  status(): McpServersState {
    return {
      enabled: true,
      stdioEnabled: this.options.allowStdio,
      servers: this.state.servers.map((saved) => this.viewOf(saved)),
    }
  }

  assertServerIdsExist(ids: readonly string[]): string[] {
    if (this.closed) throw new McpServiceError('shutting_down', '服务正在停止')
    const unique: string[] = []
    const seen = new Set<string>()
    for (const id of ids) {
      if (seen.has(id)) continue
      seen.add(id)
      this.findServer(id)
      unique.push(id)
    }
    return unique
  }

  save(input: SaveMcpServerRequest, id?: string): Promise<McpServersState> {
    let parsed: ParsedMcpServerInput
    try {
      parsed = parseSaveMcpServerInput(input)
    } catch (error) {
      return Promise.reject(
        new McpServiceError(
          'invalid_request',
          error instanceof Error ? error.message : 'MCP 服务器配置无效',
        ),
      )
    }
    if (parsed.transport.type === 'stdio' && !this.options.allowStdio) {
      return Promise.reject(
        new McpServiceError('mcp_stdio_disabled', '当前服务已禁用本地 Stdio MCP 服务器'),
      )
    }
    return this.guard(
      () =>
        this.enqueue(async () => {
          const existing = id !== undefined ? this.findServer(id) : undefined
          const normalized = resolveSavedMcpServerConfig(parsed, existing)
          const changed = existing ? connectionConfigChanged(existing, normalized) : false
          const saved: SavedMcpServer = existing
            ? {
                ...normalized,
                id: existing.id,
                revision: existing.revision + 1,
                cachedTools: changed ? [] : existing.cachedTools,
              }
            : {
                ...normalized,
                id: randomUUID(),
                revision: 1,
                cachedTools: [],
              }
          const servers = existing
            ? this.state.servers.map((item) => (item.id === existing.id ? saved : item))
            : [...this.state.servers, saved]
          await this.commit({ ...this.state, servers })
          if (changed) await this.manager.disconnectServer(saved.id)
          return this.status()
        }),
      id,
    )
  }

  remove(id: string): Promise<McpServersState> {
    return this.guard(
      () =>
        this.enqueue(async () => {
          this.findServer(id)
          const servers = this.state.servers.filter((item) => item.id !== id)
          await this.commit({ ...this.state, servers })
          await this.manager.disconnectServer(id)
          this.options.onServerRemoved?.(id)
          return this.status()
        }),
      id,
    )
  }

  private probe(id: string, mode: 'test' | 'reconnect'): Promise<McpServerView> {
    return this.guard(async () => {
      const server = this.findServer(id)
      if (server.transport.type === 'stdio' && !this.options.allowStdio) {
        throw new McpServiceError('mcp_stdio_disabled', '当前服务已禁用本地 Stdio MCP 服务器')
      }
      let tools: McpToolSummary[]
      try {
        tools =
          mode === 'test'
            ? await this.manager.testServer(server, this.shutdown.signal)
            : await this.manager.reconnectServer(server, this.shutdown.signal)
      } catch (error) {
        if (this.closed) throw new McpServiceError('shutting_down', '服务正在停止')
        const fallback = mode === 'test' ? 'MCP 服务器连接测试失败' : 'MCP 服务器重连失败'
        throw new McpServiceError(
          'mcp_connection_failed',
          error instanceof Error ? error.message : fallback,
          { cause: error },
        )
      }
      await this.persistCachedTools(id, tools)
      return this.viewOf(this.findServer(id))
    }, id)
  }

  test(id: string): Promise<McpServerView> {
    return this.probe(id, 'test')
  }

  reconnect(id: string): Promise<McpServerView> {
    return this.probe(id, 'reconnect')
  }

  async resolveForRun(
    serverIds: readonly string[],
    signal: AbortSignal,
  ): Promise<McpRunToolsResolution> {
    if (this.closed || !serverIds.length) return { tools: [], unavailable: [] }
    const configs: SavedMcpServer[] = []
    const seen = new Set<string>()
    for (const id of serverIds) {
      if (seen.has(id)) continue
      seen.add(id)
      const entry = this.state.servers.find((item) => item.id === id)
      if (entry?.enabled) configs.push(entry)
    }
    if (!configs.length) return { tools: [], unavailable: [] }
    const resolution = await this.manager.resolveToolsForRun(configs, signal)
    // Persist refreshed tool summaries in the background without blocking the active run.
    for (const config of configs) {
      const snapshot = this.manager.status(config.id)
      if (snapshot.tools) {
        void this.persistCachedTools(config.id, snapshot.tools).catch(() => undefined)
      }
    }
    return resolution
  }

  resolveAcpMcpSpecs(serverIds: readonly string[]): AcpMcpServerSpec[] {
    if (this.closed || !serverIds.length) return []
    const specs: AcpMcpServerSpec[] = []
    const seen = new Set<string>()
    for (const id of serverIds) {
      if (seen.has(id)) continue
      seen.add(id)
      const entry = this.state.servers.find((item) => item.id === id)
      if (!entry?.enabled) continue
      if (entry.transport.type === 'stdio') {
        if (!this.options.allowStdio) continue
        const env = entry.transport.env ? { ...entry.transport.env } : undefined
        specs.push({
          name: entry.name,
          transport: {
            type: 'stdio',
            command: entry.transport.command,
            args: [...entry.transport.args],
            ...(env && Object.keys(env).length ? { env } : {}),
          },
        })
        continue
      }
      let parsedUrl: URL
      try {
        parsedUrl = new URL(entry.transport.url)
      } catch {
        continue
      }
      if (this.options.isForbiddenUrl?.(parsedUrl)) continue
      const headers = entry.transport.headers ? { ...entry.transport.headers } : undefined
      specs.push({
        name: entry.name,
        transport: {
          type: 'http',
          url: entry.transport.url,
          ...(headers && Object.keys(headers).length ? { headers } : {}),
        },
      })
    }
    return specs
  }

  callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    options: { signal: AbortSignal; timeoutMs: number },
  ): Promise<McpCallResult> {
    return this.manager.callTool(serverId, toolName, args, options)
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
