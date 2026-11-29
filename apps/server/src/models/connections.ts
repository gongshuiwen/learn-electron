import {
  normalizeModelDefinition,
  parseModelDefinition,
  THINKING_FORMATS,
  type Compatibility,
  type ModelDefinition,
  type ModelTarget,
  type Protocol,
  type ThinkingFormat,
} from '@learn-electron/agent-runtime'
import type { ConnectionConfigInput } from '../contracts/index.ts'
import { isObject } from '../infra/index.ts'
import { modelAdapters } from './adapters.ts'

export interface ConnectionConfig {
  vendor: string
  name: string
  protocol: Protocol
  baseUrl: string
  authentication: 'api-key' | 'none'
  models: ModelDefinition[]
  compatibility: Compatibility
}

export interface ModelRef {
  instanceId: string
  modelId: string
}

const supportedProtocols: ReadonlySet<string> = new Set(modelAdapters.map(({ id }) => id))
const headerNamePattern = /^[!#$%&'*+.^_`|~A-Za-z0-9-]+$/
const forbiddenHeaderPattern =
  /^(?:host|content-length|connection|transfer-encoding|proxy-authorization|__proto__|constructor|prototype)$/i
const thinkingFormats: ReadonlySet<string> = new Set(THINKING_FORMATS)
const compatibilityKeys = new Set([
  'maxTokensField',
  'supportsDeveloperRole',
  'supportsReasoningEffort',
  'supportsUsageInStreaming',
  'supportsStore',
  'thinkingFormat',
])

function isProtocol(value: unknown): value is Protocol {
  return typeof value === 'string' && supportedProtocols.has(value)
}

export function parseIdentifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w-]{1,128}$/.test(value)) throw new Error('连接标识无效')
  return value
}

export function parseModelRef(value: unknown): ModelRef {
  if (!isObject(value)) throw new Error('模型选择无效')
  return {
    instanceId: parseIdentifier(value.instanceId),
    modelId: text(value.modelId, '模型 ID', 200),
  }
}

export function modelRef(target: ModelTarget): ModelRef {
  return { instanceId: target.instanceId, modelId: target.model.id }
}

function text(value: unknown, label: string, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || hasControls(value))
    throw new Error(`${label}无效`)
  return value.trim()
}

function hasControls(value: string): boolean {
  return [...value].some(
    (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
  )
}

export function parseApiKey(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 8192 || hasControls(value))
    throw new Error('API Key 无效；清除密钥请使用 null')
  return value
}

export function parseCompatibility(value: unknown): Compatibility {
  if (!isObject(value)) throw new Error('协议兼容配置无效')
  for (const key of Object.keys(value)) {
    if (!compatibilityKeys.has(key)) throw new Error('协议兼容配置无效')
  }
  const result: Compatibility = {}
  if (value.maxTokensField !== undefined) {
    if (value.maxTokensField !== 'max_tokens' && value.maxTokensField !== 'max_completion_tokens')
      throw new Error('协议兼容配置无效')
    result.maxTokensField = value.maxTokensField
  }
  if (value.thinkingFormat !== undefined) {
    if (typeof value.thinkingFormat !== 'string' || !thinkingFormats.has(value.thinkingFormat))
      throw new Error('协议兼容配置无效')
    result.thinkingFormat = value.thinkingFormat as ThinkingFormat
  }
  for (const key of [
    'supportsDeveloperRole',
    'supportsReasoningEffort',
    'supportsUsageInStreaming',
    'supportsStore',
  ] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== 'boolean') throw new Error('协议兼容配置无效')
      result[key] = value[key]
    }
  }
  return result
}

export function parseCredentialHeaders(value: unknown): Record<string, string> {
  if (!isObject(value)) throw new Error('自定义请求头无效')
  const entries = Object.entries(value)
  if (entries.length > 20) throw new Error('自定义请求头无效')
  const headers: Record<string, string> = {}
  for (const [name, headerValue] of entries) {
    if (
      !headerNamePattern.test(name) ||
      forbiddenHeaderPattern.test(name) ||
      typeof headerValue !== 'string' ||
      headerValue.length > 8192 ||
      hasControls(headerValue)
    )
      throw new Error('自定义请求头无效')
    headers[name] = headerValue
  }
  return headers
}

/** Decode the stored format before applying the domain rules shared with HTTP writes. */
export function parseConnectionConfig(value: unknown): ConnectionConfig {
  if (!isObject(value)) throw new Error('连接配置必须是 JSON 对象')
  const { protocol, authentication, models, compatibility } = value
  if (!isProtocol(protocol)) throw new Error('不支持的模型协议')
  if (authentication !== 'api-key' && authentication !== 'none') throw new Error('认证方式无效')
  if (!Array.isArray(models) || models.length > 200)
    throw new Error('模型列表无效，最多 200 个模型')
  return normalizeConnectionConfig({
    vendor: value.vendor === undefined ? 'custom' : text(value.vendor, '供应商标识', 100),
    name: text(value.name, '连接名称', 100),
    protocol,
    baseUrl: text(value.baseUrl, 'API 地址', 2000),
    authentication,
    models: models.map(parseModelDefinition),
    compatibility: compatibility === undefined ? {} : parseCompatibility(compatibility),
  })
}

/** Structural checks belong to the caller's boundary; these rules apply to every transport. */
export function normalizeConnectionConfig(value: ConnectionConfigInput): ConnectionConfig {
  const { protocol, authentication } = value
  const url = new URL(value.baseUrl.trim())
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('API 地址须为无凭据、查询参数和片段的 HTTP(S) 地址')
  if (authentication === 'none' && protocol !== 'openai-chat' && protocol !== 'openai-responses')
    throw new Error('无需认证仅适用于 OpenAI 兼容协议')
  const compatibility = value.compatibility ?? {}
  if (protocol !== 'openai-chat' && Object.keys(compatibility).length)
    throw new Error('兼容选项仅适用于 Chat Completions 协议')
  const models = value.models.map(normalizeModelDefinition)
  if (new Set(models.map(({ id }) => id)).size !== models.length)
    throw new Error('模型 ID 不能重复')
  return {
    vendor: value.vendor === undefined ? 'custom' : value.vendor.trim(),
    name: value.name.trim(),
    protocol,
    baseUrl: url.href.replace(/\/+$/, ''),
    authentication,
    models,
    compatibility,
  }
}
