/** Model execution contracts and metadata shared by the runtime and its callers. */
export type Protocol =
  | 'openai-chat'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-generative'

export interface ModelDefinition {
  id: string
  name: string
  contextWindow: number
  maxOutputTokens: number
  supportsImages?: boolean
}

export interface Compatibility {
  maxTokensField?: 'max_tokens' | 'max_completion_tokens'
  supportsDeveloperRole?: boolean
  supportsUsageInStreaming?: boolean
  supportsStore?: boolean
}

interface TargetBase {
  instanceId: string
  revision: number
  provider: string
  model: ModelDefinition
}

export type ModelTarget = TargetBase &
  (
    | { kind: 'chatgpt' }
    | {
        kind: 'endpoint'
        protocol: Protocol
        baseUrl: string
        authentication: 'api-key' | 'none'
        compatibility: Compatibility
      }
  )

export interface RequestCredentials {
  apiKey?: string
  headers: Record<string, string>
}

export interface CredentialResolver {
  credentials(target: ModelTarget, signal: AbortSignal): Promise<RequestCredentials>
  failed(target: ModelTarget, code: ModelErrorCode): Promise<void>
}

export type ModelErrorCode =
  | 'auth_required'
  | 'permission_missing'
  | 'quota_exceeded'
  | 'model_unavailable'
  | 'provider_failed'
  | 'connection_changed'
const messages: Record<ModelErrorCode, string> = {
  auth_required: '模型凭据不可用，请更新 API Key 或重新登录 ChatGPT。',
  permission_missing: '尚未获得使用 ChatGPT 计划的权限，请重新授权。',
  quota_exceeded: '已达到模型用量限制，请检查额度或管理用量。',
  model_unavailable: '当前模型不可用，请检查模型 ID 或重新选择模型。',
  provider_failed: '模型请求失败，请检查连接配置、凭据、额度与网络。',
  connection_changed: '会话模型绑定或实例配置已改变，请检查该实例或新建会话。',
}
export class ModelError extends Error {
  readonly code: ModelErrorCode
  constructor(code: ModelErrorCode, options?: ErrorOptions) {
    super(messages[code], options)
    this.code = code
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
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

function positiveInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 10_000_000)
    throw new Error(`${label}无效`)
  return value
}

type ModelInput = Pick<ModelDefinition, 'id'> & Partial<Omit<ModelDefinition, 'id'>>

export function normalizeModelDefinition(value: ModelInput): ModelDefinition {
  const id = value.id.trim()
  const contextWindow = value.contextWindow ?? 32768
  const maxOutputTokens = value.maxOutputTokens ?? Math.min(4096, contextWindow)
  if (maxOutputTokens > contextWindow) throw new Error('最大输出长度不能超过上下文长度')
  return {
    id,
    name: value.name === undefined ? id : value.name.trim(),
    contextWindow,
    maxOutputTokens,
    ...(value.supportsImages === undefined ? {} : { supportsImages: value.supportsImages }),
  }
}

export function parseModelDefinition(value: unknown): ModelDefinition {
  if (!isObject(value)) throw new Error('模型配置无效')
  if (value.supportsImages !== undefined && typeof value.supportsImages !== 'boolean')
    throw new Error('模型图片能力无效')
  return normalizeModelDefinition({
    id: text(value.id, '模型 ID', 200),
    ...(value.name === undefined ? {} : { name: text(value.name, '模型名称', 200) }),
    ...(value.contextWindow === undefined
      ? {}
      : { contextWindow: positiveInteger(value.contextWindow, '上下文长度') }),
    ...(value.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: positiveInteger(value.maxOutputTokens, '最大输出长度') }),
    ...(value.supportsImages === undefined ? {} : { supportsImages: value.supportsImages }),
  })
}
