import {
  DEFAULT_MCP_APPROVAL_POLICY,
  DEFAULT_MCP_TIMEOUT_SECONDS,
  isMcpApprovalPolicy,
  MAX_MCP_TIMEOUT_SECONDS,
  type McpApprovalPolicy,
  type McpServerRuntimeConfig,
  type McpServerStateSnapshot,
  type McpServerTransportConfig,
  type McpToolAnnotations,
  type McpToolSummary,
} from '@ashore/agent-runtime'
import type { McpServerView } from '../contracts/index.ts'
import { hasControls, isObject, parseCustomHeaders } from '../infra/index.ts'

export interface SavedMcpServer extends McpServerRuntimeConfig {
  cachedTools: McpToolSummary[]
}

export interface SavedMcpState {
  version: 1
  servers: SavedMcpServer[]
}

export interface ParsedMcpServerInput {
  name: string
  description?: string
  enabled?: boolean
  timeoutSeconds?: number
  approvalPolicy?: McpApprovalPolicy
  disabledTools?: string[]
  transport:
    | {
        type: 'stdio'
        command: string
        args: string[]
        cwd?: string
        env?: Record<string, string>
      }
    | {
        type: 'http'
        url: string
        headers?: Record<string, string>
      }
}

const identifierPattern = /^[\w-]{1,128}$/
const envNamePattern = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const forbiddenEnvPattern = /^(?:__proto__|constructor|prototype)$/i

function parseRequiredText(value: unknown, label: string, maxLength: number): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > maxLength ||
    hasControls(value)
  ) {
    throw new Error(`${label}无效`)
  }
  return value.trim()
}

function parseOptionalText(value: unknown, label: string, maxLength: number): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length > maxLength || hasControls(value)) {
    throw new Error(`${label}无效`)
  }
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function parseMcpEnvVars(value: unknown): Record<string, string> {
  if (!isObject(value)) throw new Error('MCP 环境变量配置无效')
  const entries = Object.entries(value)
  if (entries.length > 50) throw new Error('MCP 环境变量最多 50 项')
  const env: Record<string, string> = {}
  for (const [name, envValue] of entries) {
    if (
      !envNamePattern.test(name) ||
      forbiddenEnvPattern.test(name) ||
      typeof envValue !== 'string' ||
      envValue.length > 8192 ||
      hasControls(envValue)
    ) {
      throw new Error('MCP 环境变量配置无效')
    }
    env[name] = envValue
  }
  return env
}

function normalizeHttpUrl(raw: unknown): string {
  const text = parseRequiredText(raw, 'MCP HTTP 地址', 2000)
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    throw new Error('MCP HTTP 地址格式无效')
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    throw new Error('MCP HTTP 地址必须为不含用户名、密码和片段的 http/https URL')
  }
  return parsed.toString()
}

function parseArgs(raw: unknown): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > 64) throw new Error('Stdio 启动参数无效')
  return raw.map((item) => {
    if (typeof item !== 'string' || item.length > 4096 || item.includes('\0')) {
      throw new Error('Stdio 启动参数无效')
    }
    return item
  })
}

function parseDisabledTools(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > 200) throw new Error('禁用工具列表无效')
  return [...new Set(raw.map((item) => parseRequiredText(item, '禁用工具名称', 200)))]
}

function parseTimeoutSeconds(raw: unknown): number {
  if (!Number.isInteger(raw) || Number(raw) < 1 || Number(raw) > MAX_MCP_TIMEOUT_SECONDS) {
    throw new Error(`超时时间须为 1 至 ${MAX_MCP_TIMEOUT_SECONDS} 秒的整数`)
  }
  return Number(raw)
}

function parseApprovalPolicy(raw: unknown): McpApprovalPolicy {
  if (!isMcpApprovalPolicy(raw)) throw new Error('MCP 审批策略无效')
  return raw
}

function parseToolAnnotations(raw: unknown): McpToolAnnotations | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw)) throw new Error('MCP 工具注解格式无效')
  const annotations: McpToolAnnotations = {
    ...(typeof raw.readOnlyHint === 'boolean' ? { readOnlyHint: raw.readOnlyHint } : {}),
    ...(typeof raw.destructiveHint === 'boolean' ? { destructiveHint: raw.destructiveHint } : {}),
    ...(typeof raw.idempotentHint === 'boolean' ? { idempotentHint: raw.idempotentHint } : {}),
    ...(typeof raw.openWorldHint === 'boolean' ? { openWorldHint: raw.openWorldHint } : {}),
  }
  return Object.keys(annotations).length ? annotations : undefined
}

function parseCachedTool(raw: unknown): McpToolSummary {
  if (!isObject(raw)) throw new Error('缓存工具项无效')
  const name = parseRequiredText(raw.name, '工具名称', 200)
  const title = parseOptionalText(raw.title, '工具标题', 200)
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 2000)
      : undefined
  const annotations = parseToolAnnotations(raw.annotations)
  return {
    name,
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(annotations ? { annotations } : {}),
  }
}

export function parseSaveMcpServerInput(raw: unknown): ParsedMcpServerInput {
  if (!isObject(raw)) throw new Error('MCP 服务器条目格式无效')
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
    throw new Error('MCP 服务器启用标志无效')
  }
  if (!isObject(raw.transport)) throw new Error('MCP 传输配置无效')

  let transport: ParsedMcpServerInput['transport']
  if (raw.transport.type === 'stdio') {
    const cwd = parseOptionalText(raw.transport.cwd, 'Stdio 工作目录', 1024)
    transport = {
      type: 'stdio',
      command: parseRequiredText(raw.transport.command, 'Stdio 命令', 1024),
      args: parseArgs(raw.transport.args),
      ...(cwd ? { cwd } : {}),
      ...(raw.transport.env !== undefined ? { env: parseMcpEnvVars(raw.transport.env) } : {}),
    }
  } else if (raw.transport.type === 'http') {
    transport = {
      type: 'http',
      url: normalizeHttpUrl(raw.transport.url),
      ...(raw.transport.headers !== undefined
        ? { headers: parseCustomHeaders(raw.transport.headers, 'MCP 自定义请求头') }
        : {}),
    }
  } else {
    throw new Error('不支持的 MCP 传输类型')
  }

  const description = parseOptionalText(raw.description, 'MCP 服务器说明', 500)
  return {
    name: parseRequiredText(raw.name, 'MCP 服务器名称', 100),
    ...(description ? { description } : {}),
    ...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
    ...(raw.timeoutSeconds !== undefined
      ? { timeoutSeconds: parseTimeoutSeconds(raw.timeoutSeconds) }
      : {}),
    ...(raw.approvalPolicy !== undefined
      ? { approvalPolicy: parseApprovalPolicy(raw.approvalPolicy) }
      : {}),
    ...(raw.disabledTools !== undefined
      ? { disabledTools: parseDisabledTools(raw.disabledTools) }
      : {}),
    transport,
  }
}

export function resolveSavedMcpServerConfig(
  input: ParsedMcpServerInput,
  existing?: SavedMcpServer,
): Omit<SavedMcpServer, 'id' | 'revision' | 'cachedTools'> {
  const transport: McpServerTransportConfig =
    input.transport.type === 'stdio'
      ? {
          type: 'stdio',
          command: input.transport.command,
          args: input.transport.args,
          ...(input.transport.cwd ? { cwd: input.transport.cwd } : {}),
          env:
            input.transport.env ??
            (existing?.transport.type === 'stdio' ? { ...existing.transport.env } : {}),
        }
      : {
          type: 'http',
          url: input.transport.url,
          headers:
            input.transport.headers ??
            (existing?.transport.type === 'http' ? { ...existing.transport.headers } : {}),
        }

  return {
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    enabled: input.enabled ?? existing?.enabled ?? true,
    transport,
    timeoutSeconds: input.timeoutSeconds ?? DEFAULT_MCP_TIMEOUT_SECONDS,
    approvalPolicy: input.approvalPolicy ?? existing?.approvalPolicy ?? DEFAULT_MCP_APPROVAL_POLICY,
    disabledTools: input.disabledTools ?? (existing ? [...existing.disabledTools] : []),
  }
}

function decodeSavedServer(raw: unknown): SavedMcpServer {
  if (!isObject(raw)) throw new Error('MCP 服务器条目格式无效')
  if (typeof raw.id !== 'string' || !identifierPattern.test(raw.id)) {
    throw new Error('MCP 服务器标识无效')
  }
  if (!Number.isSafeInteger(raw.revision) || Number(raw.revision) < 1) {
    throw new Error('MCP 服务器版本号无效')
  }
  if (typeof raw.enabled !== 'boolean') throw new Error('MCP 服务器启用标志无效')
  const config = resolveSavedMcpServerConfig(parseSaveMcpServerInput(raw))
  const cachedTools = Array.isArray(raw.cachedTools) ? raw.cachedTools.map(parseCachedTool) : []
  return {
    ...config,
    id: raw.id,
    revision: Number(raw.revision),
    cachedTools,
  }
}

export function decodeSavedMcpState(value: unknown): SavedMcpState {
  if (!isObject(value) || value.version !== 1 || !Array.isArray(value.servers)) {
    throw new Error('MCP 配置文件格式无效')
  }
  const servers = value.servers.map(decodeSavedServer)
  if (new Set(servers.map(({ id }) => id)).size !== servers.length) {
    throw new Error('MCP 服务器标识冲突')
  }
  return { version: 1, servers }
}

export function connectionConfigChanged(
  prev: Pick<SavedMcpServer, 'enabled' | 'timeoutSeconds' | 'transport'>,
  next: Pick<SavedMcpServer, 'enabled' | 'timeoutSeconds' | 'transport'>,
): boolean {
  return (
    prev.enabled !== next.enabled ||
    prev.timeoutSeconds !== next.timeoutSeconds ||
    JSON.stringify(prev.transport) !== JSON.stringify(next.transport)
  )
}

export function toMcpServerView(
  saved: SavedMcpServer,
  runtime: McpServerStateSnapshot,
): McpServerView {
  const status = saved.enabled ? runtime.status : 'disabled'
  const tools = runtime.tools ?? saved.cachedTools
  const transport =
    saved.transport.type === 'stdio'
      ? {
          type: 'stdio' as const,
          command: saved.transport.command,
          args: [...saved.transport.args],
          ...(saved.transport.cwd ? { cwd: saved.transport.cwd } : {}),
          hasEnv: Object.keys(saved.transport.env).length > 0,
          envKeys: Object.keys(saved.transport.env).sort(),
        }
      : {
          type: 'http' as const,
          url: saved.transport.url,
          hasHeaders: Object.keys(saved.transport.headers).length > 0,
          headerNames: Object.keys(saved.transport.headers).sort(),
        }

  return {
    id: saved.id,
    revision: saved.revision,
    name: saved.name,
    ...(saved.description ? { description: saved.description } : {}),
    enabled: saved.enabled,
    transport,
    timeoutSeconds: saved.timeoutSeconds,
    approvalPolicy: saved.approvalPolicy,
    disabledTools: [...saved.disabledTools],
    status,
    ...(saved.enabled && runtime.lastError ? { lastError: runtime.lastError } : {}),
    tools: structuredClone(tools),
  }
}
