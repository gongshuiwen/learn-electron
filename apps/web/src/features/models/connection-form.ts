import {
  CredentialHeaders,
  httpConstraints,
  type EndpointInstanceView,
  type ModelDefinitionInput,
  type Protocol,
  type SaveProviderRequest,
} from '@/api'
import { defaultReasoningLevels } from './thinking'

export type ProviderFormDraft = {
  vendor: string
  name: string
  protocol: Protocol
  baseUrl: string
  authentication: SaveProviderRequest['authentication']
  apiKey: string
  clearKey: boolean
  headers: string
  initialModelId: string
  contextWindow: number
  maxOutputTokens: number
  compatibility: NonNullable<EndpointInstanceView['compatibility']>
}

export type ProviderFieldErrors = Partial<
  Record<'name' | 'baseUrl' | 'headers' | 'initialModelId', string>
>

export const providerFieldIds: Record<keyof ProviderFieldErrors, string> = {
  name: 'setting-connection-name',
  baseUrl: 'setting-base-url',
  headers: 'setting-headers',
  initialModelId: 'setting-initial-model-id',
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function validateModelId(raw: string, existing: readonly { id: string }[]): string | null {
  const id = raw.trim()
  if (!id) return '请输入模型 ID'
  if (id.length > httpConstraints.ModelRef.modelId['x-utf16-maxLength']) return '模型 ID 过长'
  if (hasControlCharacter(id)) return '模型 ID 不能包含控制字符'
  if (existing.some((item) => item.id === id)) return '该模型 ID 已存在'
  if (existing.length >= 200) return '单个来源最多包含 200 个模型'
  return null
}

export function initialProviderFormDraft(
  connection: EndpointInstanceView | null,
): ProviderFormDraft {
  return {
    vendor: connection?.vendor ?? 'custom',
    name: connection?.name ?? '',
    protocol: connection?.protocol ?? 'openai-chat',
    baseUrl: connection?.baseUrl ?? '',
    authentication: connection?.authentication ?? 'api-key',
    apiKey: '',
    clearKey: false,
    headers: '',
    initialModelId: '',
    contextWindow: connection?.models[0]?.contextWindow ?? 32768,
    maxOutputTokens: connection?.models[0]?.maxOutputTokens ?? 4096,
    compatibility: connection?.compatibility ?? {},
  }
}

export function validateProviderForm(draft: ProviderFormDraft):
  | { ok: true; parsedHeaders?: Record<string, string> | undefined }
  | {
      ok: false
      errors: ProviderFieldErrors
      firstField: keyof ProviderFieldErrors
    } {
  const errors: ProviderFieldErrors = {}
  if (!draft.name.trim()) errors.name = '请输入实例名称'
  if (!draft.baseUrl.trim()) errors.baseUrl = '请输入 API 地址'
  else {
    try {
      const parsed = new URL(draft.baseUrl.trim())
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
        errors.baseUrl = 'API 地址必须使用 http 或 https 协议'
    } catch {
      errors.baseUrl = '请输入有效的 HTTP(S) 地址'
    }
  }
  if (draft.initialModelId.trim()) {
    const modelError = validateModelId(draft.initialModelId, [])
    if (modelError) errors.initialModelId = modelError
  }
  let parsedHeaders: Record<string, string> | undefined
  if (draft.headers.trim()) {
    try {
      const result = CredentialHeaders.safeParse(JSON.parse(draft.headers) as unknown)
      if (!result.success) errors.headers = '自定义请求头名称或内容无效'
      else parsedHeaders = result.data
    } catch {
      errors.headers = '自定义请求头必须是有效的 JSON 对象'
    }
  }

  const firstField = Object.keys(errors)[0] as keyof ProviderFieldErrors | undefined
  if (firstField) return { ok: false, errors, firstField }
  return { ok: true, parsedHeaders }
}

function toModelInput(model: ModelDefinitionInput): ModelDefinitionInput {
  const contextWindow = model.contextWindow ?? 32768
  const maxOutputTokens = Math.min(model.maxOutputTokens ?? 4096, contextWindow)
  return {
    id: model.id,
    name: model.name ?? model.id,
    contextWindow,
    maxOutputTokens,
    ...(model.supportsImages !== undefined ? { supportsImages: model.supportsImages } : {}),
    ...(model.thinkingLevels?.length ? { thinkingLevels: [...model.thinkingLevels] } : {}),
  }
}

export function buildSaveProviderRequest({
  draft,
  initial,
  connection,
  parsedHeaders,
}: {
  draft: ProviderFormDraft
  initial: ProviderFormDraft
  connection: EndpointInstanceView | null
  parsedHeaders?: Record<string, string> | undefined
}): SaveProviderRequest {
  const limitsChanged =
    draft.contextWindow !== initial.contextWindow ||
    draft.maxOutputTokens !== initial.maxOutputTokens

  const models: ModelDefinitionInput[] = connection
    ? connection.models.map((model) =>
        limitsChanged
          ? {
              ...toModelInput(model),
              contextWindow: draft.contextWindow,
              maxOutputTokens: Math.min(draft.maxOutputTokens, draft.contextWindow),
            }
          : toModelInput(model),
      )
    : draft.initialModelId.trim()
      ? [
          {
            id: draft.initialModelId.trim(),
            name: draft.initialModelId.trim(),
            contextWindow: draft.contextWindow,
            maxOutputTokens: Math.min(draft.maxOutputTokens, draft.contextWindow),
          },
        ]
      : []

  return {
    name: draft.name.trim(),
    vendor: draft.vendor,
    protocol: draft.protocol,
    baseUrl: draft.baseUrl.trim(),
    authentication: draft.authentication,
    models,
    compatibility: draft.protocol === 'openai-chat' ? draft.compatibility : {},
    ...(draft.clearKey ? { apiKey: null } : draft.apiKey ? { apiKey: draft.apiKey } : {}),
    ...(parsedHeaders ? { headers: parsedHeaders } : {}),
  }
}

/** 基于已有端点构造仅更新模型目录的请求体，省略凭据字段以保留服务端已保存密钥与请求头 */
export function patchEndpointModels(
  connection: EndpointInstanceView,
  transform: (models: readonly ModelDefinitionInput[]) => ModelDefinitionInput[],
): SaveProviderRequest {
  return {
    name: connection.name,
    vendor: connection.vendor,
    protocol: connection.protocol,
    baseUrl: connection.baseUrl,
    authentication: connection.authentication,
    models: transform(connection.models),
    compatibility: connection.protocol === 'openai-chat' ? connection.compatibility : {},
  }
}

export function updateModelDefinition(
  model: ModelDefinitionInput,
  patch: {
    supportsImages?: boolean
    supportsThinking?: boolean
    contextWindow?: number
    maxOutputTokens?: number
  },
): ModelDefinitionInput {
  const contextWindow = patch.contextWindow ?? model.contextWindow ?? 32768
  const maxOutputTokens = Math.min(
    patch.maxOutputTokens ?? model.maxOutputTokens ?? 4096,
    contextWindow,
  )
  const supportsImages =
    patch.supportsImages !== undefined ? patch.supportsImages : model.supportsImages
  const thinkingLevels =
    patch.supportsThinking === undefined
      ? model.thinkingLevels?.length
        ? [...model.thinkingLevels]
        : undefined
      : patch.supportsThinking
        ? model.thinkingLevels?.length
          ? [...model.thinkingLevels]
          : [...defaultReasoningLevels]
        : undefined

  return {
    id: model.id,
    name: model.name ?? model.id,
    contextWindow,
    maxOutputTokens,
    ...(supportsImages !== undefined ? { supportsImages } : {}),
    ...(thinkingLevels ? { thinkingLevels } : {}),
  }
}
