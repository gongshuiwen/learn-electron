import {
  DEFAULT_ACP_TIMEOUT_MS,
  isAcpPresetKind,
  MAX_ACP_TIMEOUT_MS,
  MIN_ACP_TIMEOUT_MS,
  type AcpAgentCapabilities,
  type AcpConfigOption,
  type AcpPresetKind,
  type AcpProfileRuntimeConfig,
  type AcpProfileStateSnapshot,
} from '@ashore/agent-runtime'
import { schemaValidators, type AcpAgentView } from '../contracts/index.ts'
import { hasControls, isObject } from '../infra/index.ts'

export interface CachedAcpCapabilities {
  agentName?: string
  agentVersion?: string
  loadSession: boolean
  supportsImages: boolean
  supportsMcpHttp?: boolean
  configOptions?: AcpConfigOption[]
}

export interface SavedAcpProfile extends AcpProfileRuntimeConfig {
  env: Record<string, string>
  cachedCapabilities?: CachedAcpCapabilities
}

export interface SavedAcpState {
  version: 1
  profiles: SavedAcpProfile[]
}

export interface ParsedAcpAgentInput {
  name: string
  preset: AcpPresetKind
  enabled?: boolean
  command: string
  args: string[]
  env?: Record<string, string>
  timeoutMs?: number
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

function parseAcpEnvVars(value: unknown): Record<string, string> {
  if (!isObject(value)) throw new Error('ACP 环境变量配置无效')
  const entries = Object.entries(value)
  if (entries.length > 50) throw new Error('ACP 环境变量最多 50 项')
  const env: Record<string, string> = {}
  for (const [name, envValue] of entries) {
    if (
      !envNamePattern.test(name) ||
      forbiddenEnvPattern.test(name) ||
      typeof envValue !== 'string' ||
      envValue.length > 8192 ||
      hasControls(envValue)
    ) {
      throw new Error('ACP 环境变量配置无效')
    }
    env[name] = envValue
  }
  return env
}

function parseArgs(raw: unknown): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > 64) throw new Error('ACP 启动参数无效')
  return raw.map((item) => {
    if (typeof item !== 'string' || item.length > 4096 || item.includes('\0')) {
      throw new Error('ACP 启动参数无效')
    }
    return item
  })
}

function parseTimeoutMs(raw: unknown): number {
  if (
    !Number.isInteger(raw) ||
    Number(raw) < MIN_ACP_TIMEOUT_MS ||
    Number(raw) > MAX_ACP_TIMEOUT_MS
  ) {
    throw new Error(`超时时间须为 ${MIN_ACP_TIMEOUT_MS} 至 ${MAX_ACP_TIMEOUT_MS} 毫秒的整数`)
  }
  return Number(raw)
}

const configIdPattern = /^[A-Za-z0-9_.:-]{1,128}$/

function parseCachedConfigOptions(raw: unknown): AcpConfigOption[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const result: AcpConfigOption[] = []
  const seenIds = new Set<string>()
  for (const item of raw) {
    if (result.length >= 16 || !schemaValidators.AcpConfigOption(item)) continue
    if (
      !configIdPattern.test(item.id) ||
      forbiddenEnvPattern.test(item.id) ||
      seenIds.has(item.id) ||
      !item.options.length
    ) {
      continue
    }
    seenIds.add(item.id)
    const currentValue = item.options.some((c) => c.value === item.currentValue)
      ? item.currentValue
      : item.options[0]!.value
    result.push({
      ...item,
      currentValue,
      options: item.options.map((choice) => ({ ...choice })),
    })
  }
  return result.length ? result : undefined
}

function parseCachedCapabilities(raw: unknown): CachedAcpCapabilities | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw)) throw new Error('ACP 缓存能力格式无效')
  const agentName =
    typeof raw.agentName === 'string' && raw.agentName.trim() ? raw.agentName.trim() : undefined
  const agentVersion =
    typeof raw.agentVersion === 'string' && raw.agentVersion.trim()
      ? raw.agentVersion.trim()
      : undefined
  const configOptions = parseCachedConfigOptions(raw.configOptions)
  return {
    ...(agentName ? { agentName } : {}),
    ...(agentVersion ? { agentVersion } : {}),
    loadSession: Boolean(raw.loadSession),
    supportsImages: Boolean(raw.supportsImages),
    ...(typeof raw.supportsMcpHttp === 'boolean' ? { supportsMcpHttp: raw.supportsMcpHttp } : {}),
    ...(configOptions ? { configOptions } : {}),
  }
}

export function toCachedCapabilities(
  capabilities: AcpAgentCapabilities,
  fallbackConfigOptions?: AcpConfigOption[],
): CachedAcpCapabilities {
  const configOptions = capabilities.configOptions?.length
    ? capabilities.configOptions
    : fallbackConfigOptions
  return {
    ...(capabilities.agentName ? { agentName: capabilities.agentName } : {}),
    ...(capabilities.agentVersion ? { agentVersion: capabilities.agentVersion } : {}),
    loadSession: capabilities.loadSession,
    supportsImages: capabilities.supportsImages,
    ...(capabilities.mcpCapabilities !== undefined
      ? { supportsMcpHttp: capabilities.mcpCapabilities.http }
      : {}),
    ...(configOptions?.length ? { configOptions } : {}),
  }
}

export function parseSaveAcpAgentInput(raw: unknown): ParsedAcpAgentInput {
  if (!isObject(raw)) throw new Error('ACP 代理配置格式无效')
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
    throw new Error('ACP 代理启用标志无效')
  }
  if (!isAcpPresetKind(raw.preset)) throw new Error('ACP 代理预设类型无效')
  return {
    name: parseRequiredText(raw.name, 'ACP 代理名称', 100),
    preset: raw.preset,
    ...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
    command: parseRequiredText(raw.command, 'ACP 启动命令', 1024),
    args: parseArgs(raw.args),
    ...(raw.env !== undefined ? { env: parseAcpEnvVars(raw.env) } : {}),
    ...(raw.timeoutMs !== undefined ? { timeoutMs: parseTimeoutMs(raw.timeoutMs) } : {}),
  }
}

export function resolveSavedAcpProfile(
  input: ParsedAcpAgentInput,
  existing?: SavedAcpProfile,
): Omit<SavedAcpProfile, 'id' | 'cachedCapabilities'> {
  return {
    name: input.name,
    preset: input.preset,
    enabled: input.enabled ?? existing?.enabled ?? true,
    command: input.command,
    args: input.args,
    env: input.env ?? (existing ? { ...existing.env } : {}),
    timeoutMs: input.timeoutMs ?? existing?.timeoutMs ?? DEFAULT_ACP_TIMEOUT_MS,
  }
}

function decodeSavedProfile(raw: unknown): SavedAcpProfile {
  if (!isObject(raw)) throw new Error('ACP 代理条目格式无效')
  if (typeof raw.id !== 'string' || !identifierPattern.test(raw.id)) {
    throw new Error('ACP 代理标识无效')
  }
  if (typeof raw.enabled !== 'boolean') throw new Error('ACP 代理启用标志无效')
  const config = resolveSavedAcpProfile(parseSaveAcpAgentInput(raw))
  const cachedCapabilities = parseCachedCapabilities(raw.cachedCapabilities)
  return { ...config, id: raw.id, ...(cachedCapabilities ? { cachedCapabilities } : {}) }
}

export function decodeSavedAcpState(value: unknown): SavedAcpState {
  if (!isObject(value) || value.version !== 1 || !Array.isArray(value.profiles)) {
    throw new Error('ACP 配置文件格式无效')
  }
  const profiles = value.profiles.map(decodeSavedProfile)
  if (new Set(profiles.map(({ id }) => id)).size !== profiles.length) {
    throw new Error('ACP 代理标识冲突')
  }
  return { version: 1, profiles }
}

export function connectionConfigChanged(
  prev: Pick<SavedAcpProfile, 'enabled' | 'command' | 'args' | 'env' | 'timeoutMs'>,
  next: Pick<SavedAcpProfile, 'enabled' | 'command' | 'args' | 'env' | 'timeoutMs'>,
): boolean {
  return (
    prev.enabled !== next.enabled ||
    prev.command !== next.command ||
    prev.timeoutMs !== next.timeoutMs ||
    JSON.stringify(prev.args) !== JSON.stringify(next.args) ||
    JSON.stringify(prev.env) !== JSON.stringify(next.env)
  )
}

export function toAcpAgentView(
  saved: SavedAcpProfile,
  runtime: AcpProfileStateSnapshot | undefined,
  allowAcp: boolean,
): AcpAgentView {
  const status = !saved.enabled || !allowAcp ? 'disabled' : (runtime?.status ?? 'idle')
  const caps = runtime?.capabilities
    ? toCachedCapabilities(runtime.capabilities, saved.cachedCapabilities?.configOptions)
    : saved.cachedCapabilities
  const envKeys = Object.keys(saved.env).sort()
  return {
    id: saved.id,
    name: saved.name,
    preset: saved.preset,
    enabled: saved.enabled,
    command: saved.command,
    args: [...saved.args],
    hasEnv: envKeys.length > 0,
    envKeys,
    timeoutMs: saved.timeoutMs,
    status,
    ...(caps?.agentName ? { agentName: caps.agentName } : {}),
    ...(caps?.agentVersion ? { agentVersion: caps.agentVersion } : {}),
    ...(caps
      ? {
          supportsLoadSession: caps.loadSession,
          supportsImages: caps.supportsImages,
          ...(caps.supportsMcpHttp !== undefined ? { supportsMcpHttp: caps.supportsMcpHttp } : {}),
        }
      : {}),
    ...(caps?.configOptions?.length ? { configOptions: caps.configOptions } : {}),
    ...(saved.enabled && allowAcp && runtime?.lastError ? { lastError: runtime.lastError } : {}),
  }
}
