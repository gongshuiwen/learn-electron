import { mkdir, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  McpAbortError,
  McpClient,
  McpConnectionClosedError,
  McpHttpError,
  McpSessionExpiredError,
  McpTimeoutError,
  StdioTransport,
  StreamableHttpTransport,
  toLlmContent,
  type CallToolResult,
  type McpTransport,
  type Tool,
} from '@earendil-works/pi-mcp'
import {
  DEFAULT_MCP_TIMEOUT_SECONDS,
  MAX_MCP_IMAGE_BYTES,
  MAX_MCP_TIMEOUT_SECONDS,
  MAX_MCP_TOOL_RESULT_BYTES,
  type McpCallContentBlock,
  type McpCallResult,
  type McpManager,
  type McpManagerOptions,
  type McpResolvedTool,
  type McpRunToolsResolution,
  type McpServerRuntimeConfig,
  type McpServerStatus,
  type McpToolAnnotations,
  type McpToolSummary,
  type McpUnavailableServer,
} from '../contracts/index.ts'
import { buildMcpStdioEnv } from './env.ts'

const MAX_ERROR_CHARS = 500
const MAX_TITLE_CHARS = 200
const MAX_DESCRIPTION_CHARS = 2000
const TEST_TIMEOUT_MS = 15_000
const CLIENT_INFO = { name: 'ashore', version: '1.0.0' } as const

function clampTimeoutMs(seconds: number | undefined): number {
  const value = seconds ?? DEFAULT_MCP_TIMEOUT_SECONDS
  return Math.min(MAX_MCP_TIMEOUT_SECONDS, Math.max(1, Math.round(value))) * 1000
}

function trimChars(value: string | undefined, max: number): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`
}

function decodeHeadUtf8(buffer: Buffer, maxBytes: number): string {
  return maxBytes > 0 && buffer.length
    ? new TextDecoder().decode(buffer.subarray(0, maxBytes), { stream: true })
    : ''
}

function decodeTailUtf8(buffer: Buffer, maxBytes: number): string {
  if (maxBytes <= 0 || !buffer.length) return ''
  let start = Math.max(0, buffer.length - maxBytes)
  while (start < buffer.length && (buffer[start]! & 0xc0) === 0x80) start++
  return new TextDecoder().decode(buffer.subarray(start)).replace(/^\uFFFD+/, '')
}

export function truncateUtf8Middle(
  text: string,
  maxBytes: number,
): { text: string; truncated: boolean } {
  const buffer = Buffer.from(text, 'utf8')
  if (buffer.length <= maxBytes) return { text, truncated: false }
  const marker = `\n... [已省略中间输出，总计 ${buffer.length} 字节] ...\n`
  const markerBytes = Buffer.byteLength(marker, 'utf8')
  if (maxBytes <= markerBytes + 32) {
    return { text: decodeTailUtf8(buffer, maxBytes), truncated: true }
  }
  const contentBudget = maxBytes - markerBytes
  const headBudget = Math.floor(contentBudget * 0.25)
  const tailBudget = contentBudget - headBudget
  return {
    text: decodeHeadUtf8(buffer, headBudget) + marker + decodeTailUtf8(buffer, tailBudget),
    truncated: true,
  }
}

function extractAnnotations(tool: Tool): McpToolAnnotations | undefined {
  const source = tool.annotations
  if (!source) return undefined
  const annotations: McpToolAnnotations = {
    ...(typeof source.readOnlyHint === 'boolean' ? { readOnlyHint: source.readOnlyHint } : {}),
    ...(typeof source.destructiveHint === 'boolean'
      ? { destructiveHint: source.destructiveHint }
      : {}),
    ...(typeof source.idempotentHint === 'boolean'
      ? { idempotentHint: source.idempotentHint }
      : {}),
    ...(typeof source.openWorldHint === 'boolean' ? { openWorldHint: source.openWorldHint } : {}),
  }
  return Object.keys(annotations).length ? annotations : undefined
}

function toToolSummary(tool: Tool): McpToolSummary {
  const title = trimChars(tool.title ?? tool.annotations?.title, MAX_TITLE_CHARS)
  const description = trimChars(tool.description, MAX_DESCRIPTION_CHARS)
  const annotations = extractAnnotations(tool)
  return {
    name: tool.name.slice(0, MAX_TITLE_CHARS),
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(annotations ? { annotations } : {}),
  }
}

function sanitizeErrorMessage(error: unknown, stderrTail?: string): string {
  let message: string
  if (error instanceof McpTimeoutError) message = 'MCP 请求超时'
  else if (error instanceof McpAbortError) message = 'MCP 请求已取消'
  else if (error instanceof McpHttpError) message = `MCP HTTP 请求失败（状态码 ${error.status}）`
  else if (error instanceof Error) message = error.message || 'MCP 连接失败'
  else message = 'MCP 连接失败'

  const combined = stderrTail?.trim()
    ? `${message}（${stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ')}）`
    : message
  return combined.length <= MAX_ERROR_CHARS
    ? combined
    : `${combined.slice(0, MAX_ERROR_CHARS - 1)}…`
}

function configFingerprint(config: McpServerRuntimeConfig): string {
  return JSON.stringify({
    transport: config.transport,
    timeoutSeconds: config.timeoutSeconds,
  })
}

function convertCallToolResult(result: CallToolResult): McpCallResult {
  const blocks = toLlmContent(result)
  const textParts: string[] = []
  const images: Array<{ type: 'image'; data: string; mimeType: string }> = []

  for (const block of blocks) {
    if (block.type === 'text') {
      if (block.text) textParts.push(block.text)
      continue
    }
    if (!block.mimeType.startsWith('image/')) {
      textParts.push(`[image ${block.mimeType} omitted]`)
      continue
    }
    const byteLength = Buffer.byteLength(block.data, 'base64')
    if (byteLength > MAX_MCP_IMAGE_BYTES) {
      textParts.push(`[image ${block.mimeType} omitted: exceeds ${MAX_MCP_IMAGE_BYTES} bytes]`)
      continue
    }
    images.push({ type: 'image', data: block.data, mimeType: block.mimeType })
  }

  const isError = Boolean(result.isError)
  if (isError && textParts.length === 0) {
    textParts.push('MCP 工具返回了错误')
  }
  const combinedText = textParts.join('\n')
  const { text: boundedText, truncated } = truncateUtf8Middle(
    combinedText,
    MAX_MCP_TOOL_RESULT_BYTES,
  )
  const content: McpCallContentBlock[] = [
    ...(boundedText ? [{ type: 'text' as const, text: boundedText }] : []),
    ...images,
  ]
  if (!content.length) content.push({ type: 'text', text: '' })

  return {
    content,
    textOutput: boundedText,
    outputTruncated: truncated,
    isError,
  }
}

interface ManagedServer {
  config: McpServerRuntimeConfig
  fingerprint: string
  status: McpServerStatus
  lastError?: string
  client?: McpClient
  tools: Tool[]
  connecting?: Promise<McpClient>
}

export function createMcpManager(options: McpManagerOptions): McpManager {
  const defaultCwd = resolve(options.defaultCwd)
  const entries = new Map<string, ManagedServer>()
  const expiredClients = new WeakSet<McpClient>()
  const shutdown = new AbortController()
  let closed = false

  async function buildTransport(config: McpServerRuntimeConfig): Promise<McpTransport> {
    if (config.transport.type === 'stdio') {
      if (!options.allowStdio) {
        throw new Error('当前服务已禁用本地 Stdio MCP 服务器')
      }
      let cwd: string
      if (config.transport.cwd) {
        cwd = resolve(config.transport.cwd)
        const info = await stat(cwd).catch(() => undefined)
        if (!info?.isDirectory()) throw new Error('Stdio MCP 工作目录不存在或不可访问')
      } else {
        await mkdir(defaultCwd, { recursive: true })
        cwd = defaultCwd
      }
      return new StdioTransport({
        command: config.transport.command,
        args: config.transport.args,
        cwd,
        env: buildMcpStdioEnv(config.transport.env),
        inheritEnv: false,
        stderr: 'pipe',
      })
    }

    let url: URL
    try {
      url = new URL(config.transport.url)
    } catch {
      throw new Error('MCP HTTP 地址无效')
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      throw new Error('MCP HTTP 地址仅支持不含内嵌凭据的 http/https URL')
    }
    if (options.isForbiddenUrl?.(url)) {
      throw new Error('不允许连接当前本地后端服务地址')
    }
    return new StreamableHttpTransport({
      url,
      ...(Object.keys(config.transport.headers).length
        ? { headers: { ...config.transport.headers } }
        : {}),
    })
  }

  async function connectRaw(
    config: McpServerRuntimeConfig,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<{ client: McpClient; transport: McpTransport; tools: Tool[] }> {
    const combined = AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(timeoutMs)])
    combined.throwIfAborted()
    const transport = await buildTransport(config)
    const client = new McpClient({
      ...CLIENT_INFO,
      requestTimeoutMs: timeoutMs,
    })
    let closing: Promise<void> | undefined
    const closeOnce = () => {
      closing ??= client.close().catch(() => undefined)
      return closing
    }
    const onAbort = () => {
      void closeOnce()
    }
    combined.addEventListener('abort', onAbort, { once: true })
    try {
      await client.connect(transport)
      combined.throwIfAborted()
      const tools = client.serverCapabilities?.tools
        ? await client.listTools({ signal: combined, timeoutMs })
        : []
      combined.throwIfAborted()
      return { client, transport, tools }
    } catch (error) {
      await closeOnce()
      const stderr = transport instanceof StdioTransport ? transport.stderr : undefined
      throw new Error(sanitizeErrorMessage(error, stderr), { cause: error })
    } finally {
      combined.removeEventListener('abort', onAbort)
    }
  }

  async function closeEntryClient(entry: ManagedServer, expectedClient?: McpClient): Promise<void> {
    const client = entry.client
    if (!client || (expectedClient && client !== expectedClient)) return
    delete entry.client
    await client.close().catch(() => undefined)
  }

  function ensureManaged(config: McpServerRuntimeConfig): ManagedServer {
    const fingerprint = configFingerprint(config)
    let entry = entries.get(config.id)
    if (!entry) {
      entry = {
        config,
        fingerprint,
        status: config.enabled ? 'idle' : 'disabled',
        tools: [],
      }
      entries.set(config.id, entry)
    }
    return entry
  }

  async function connectManaged(
    config: McpServerRuntimeConfig,
    signal: AbortSignal,
    connectOptions: { forceReconnect?: boolean; timeoutMs?: number } = {},
  ): Promise<ManagedServer> {
    if (closed) throw new Error('MCP 服务已关闭')
    const entry = ensureManaged(config)
    const nextFingerprint = configFingerprint(config)
    const changed = entry.fingerprint !== nextFingerprint

    if (changed || connectOptions.forceReconnect) {
      const priorAttempt = entry.connecting
      delete entry.connecting
      await closeEntryClient(entry)
      await priorAttempt?.catch(() => undefined)
      entry.config = config
      entry.fingerprint = nextFingerprint
      entry.tools = []
    } else {
      entry.config = config
      if (entry.client?.connectionState === 'connected') return entry
      if (entry.connecting) {
        await entry.connecting
        return entry
      }
    }

    const timeoutMs = connectOptions.timeoutMs ?? clampTimeoutMs(config.timeoutSeconds)
    entry.status = 'connecting'
    delete entry.lastError

    const attempt = (async () => {
      try {
        const connected = await connectRaw(config, signal, timeoutMs)
        if (closed || entries.get(config.id) !== entry || entry.fingerprint !== nextFingerprint) {
          await connected.client.close().catch(() => undefined)
          throw new Error('MCP 配置已变化或服务已关闭')
        }
        entry.client = connected.client
        entry.tools = connected.tools
        entry.status = 'connected'
        delete entry.lastError

        const stdio =
          connected.transport instanceof StdioTransport ? connected.transport : undefined
        connected.client.onNotification('notifications/tools/list_changed', () => {
          void refreshEntryTools(entry, connected.client)
        })
        connected.client.onClose(() => {
          if (entry.client !== connected.client || closed) return
          delete entry.client
          entry.status = 'disconnected'
          const stderr = stdio?.stderr.trim()
          entry.lastError = stderr
            ? sanitizeErrorMessage(new Error('连接已断开'), stderr)
            : '连接已断开'
        })
        return connected.client
      } catch (error) {
        if (!closed && entries.get(config.id) === entry) {
          entry.status = 'failed'
          entry.lastError = sanitizeErrorMessage(error)
        }
        throw error
      }
    })()

    entry.connecting = attempt
    try {
      await attempt
      return entry
    } finally {
      if (entry.connecting === attempt) delete entry.connecting
    }
  }

  async function refreshEntryTools(entry: ManagedServer, client: McpClient): Promise<void> {
    if (closed || entry.client !== client || client.connectionState !== 'connected') return
    try {
      const tools = await client.listTools({
        signal: shutdown.signal,
        timeoutMs: clampTimeoutMs(entry.config.timeoutSeconds),
      })
      if (closed || entry.client !== client) return
      entry.tools = tools
      options.onToolsChanged?.(entry.config.id, tools.map(toToolSummary))
    } catch (error) {
      if (!closed && entry.client === client) {
        entry.lastError = sanitizeErrorMessage(error)
      }
    }
  }

  return {
    status(serverId) {
      const entry = entries.get(serverId)
      if (!entry) return { status: 'idle' }
      return {
        status: entry.status,
        ...(entry.lastError ? { lastError: entry.lastError } : {}),
        ...(entry.tools.length ? { tools: entry.tools.map(toToolSummary) } : {}),
      }
    },

    async testServer(config, signal) {
      if (closed) throw new Error('MCP 服务已关闭')
      const timeoutMs = Math.min(TEST_TIMEOUT_MS, clampTimeoutMs(config.timeoutSeconds))
      if (!config.enabled) {
        const connected = await connectRaw(config, signal, timeoutMs)
        try {
          return connected.tools.map(toToolSummary)
        } finally {
          await connected.client.close().catch(() => undefined)
        }
      }
      const entry = await connectManaged(config, signal, { timeoutMs })
      return entry.tools.map(toToolSummary)
    },

    async reconnectServer(config, signal) {
      if (closed) throw new Error('MCP 服务已关闭')
      if (!config.enabled) {
        await this.disconnectServer(config.id)
        throw new Error('该 MCP 服务器已禁用，请先启用后再重连')
      }
      const timeoutMs = Math.min(TEST_TIMEOUT_MS, clampTimeoutMs(config.timeoutSeconds))
      const entry = await connectManaged(config, signal, { forceReconnect: true, timeoutMs })
      return entry.tools.map(toToolSummary)
    },

    async resolveToolsForRun(configs, signal): Promise<McpRunToolsResolution> {
      if (closed) throw new Error('MCP 服务已关闭')
      const activeConfigs = configs.filter((config) => config.enabled)
      if (!activeConfigs.length) return { tools: [], unavailable: [] }

      const tools: McpResolvedTool[] = []
      const unavailable: McpUnavailableServer[] = []

      const results = await Promise.allSettled(
        activeConfigs.map(async (config) => ({
          config,
          entry: await connectManaged(config, signal),
        })),
      )

      for (let index = 0; index < results.length; index++) {
        const result = results[index]!
        const config = activeConfigs[index]!
        if (result.status === 'rejected') {
          if (signal.aborted || shutdown.signal.aborted) throw result.reason
          unavailable.push({
            serverId: config.id,
            serverName: config.name,
            reason: sanitizeErrorMessage(result.reason),
          })
          continue
        }
        const disabled = new Set(config.disabledTools)
        const timeoutMs = clampTimeoutMs(config.timeoutSeconds)
        for (const tool of result.value.entry.tools) {
          if (disabled.has(tool.name)) continue
          const { title, description, annotations } = toToolSummary(tool)
          tools.push({
            serverId: config.id,
            serverName: config.name,
            approvalPolicy: config.approvalPolicy,
            timeoutMs,
            name: tool.name,
            ...(title ? { title } : {}),
            ...(description ? { description } : {}),
            inputSchema: { ...tool.inputSchema },
            ...(annotations ? { annotations } : {}),
          })
        }
      }
      return { tools, unavailable }
    },

    async callTool(serverId, toolName, args, { signal, timeoutMs }) {
      if (closed) throw new Error('MCP 服务已关闭')
      const entry = entries.get(serverId)
      if (!entry || !entry.config.enabled) {
        throw new Error('MCP 服务器未连接或已禁用')
      }
      const boundedTimeout = Math.min(MAX_MCP_TIMEOUT_SECONDS * 1000, Math.max(1000, timeoutMs))
      const combined = AbortSignal.any([signal, shutdown.signal])

      for (let attempt = 1; attempt <= 2; attempt++) {
        combined.throwIfAborted()
        const active =
          entry.client?.connectionState === 'connected'
            ? entry
            : await connectManaged(entry.config, combined, { timeoutMs: boundedTimeout })
        const client = active.client
        if (!client) throw new Error('MCP 服务器连接不可用')
        try {
          const result = await client.callTool(toolName, args, {
            signal: combined,
            timeoutMs: boundedTimeout,
          })
          return convertCallToolResult(result)
        } catch (error) {
          if (attempt === 1 && !combined.aborted) {
            if (error instanceof McpSessionExpiredError) {
              expiredClients.add(client)
              await closeEntryClient(active, client)
              continue
            }
            if (error instanceof McpConnectionClosedError && expiredClients.has(client)) {
              continue
            }
          }
          if (combined.aborted) throw error
          throw new Error(sanitizeErrorMessage(error), { cause: error })
        }
      }
      throw new Error('MCP 工具调用失败')
    },

    async disconnectServer(serverId) {
      const entry = entries.get(serverId)
      if (!entry) return
      entries.delete(serverId)
      const pending = entry.connecting
      delete entry.connecting
      await closeEntryClient(entry)
      await pending?.catch(() => undefined)
    },

    async close() {
      if (closed) return
      closed = true
      shutdown.abort()
      const allEntries = [...entries.values()]
      entries.clear()
      await Promise.allSettled(
        allEntries.map(async (entry) => {
          const pending = entry.connecting
          delete entry.connecting
          await closeEntryClient(entry)
          await pending?.catch(() => undefined)
        }),
      )
    },
  }
}
