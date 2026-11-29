import {
  CredentialHeaders,
  type EndpointInstanceView,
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
  modelIds: string
  imageModelIds: string
  thinkingModelIds: string
  contextWindow: number
  maxOutputTokens: number
  compatibility: NonNullable<EndpointInstanceView['compatibility']>
}

export type ProviderFieldErrors = Partial<
  Record<'name' | 'baseUrl' | 'headers' | 'imageModelIds' | 'thinkingModelIds', string>
>

export const providerFieldIds: Record<keyof ProviderFieldErrors, string> = {
  name: 'setting-connection-name',
  baseUrl: 'setting-base-url',
  headers: 'setting-headers',
  imageModelIds: 'setting-image-models',
  thinkingModelIds: 'setting-thinking-models',
}

export function parseModelIds(value: string): string[] {
  return value
    .split('\n')
    .map((id) => id.trim())
    .filter(Boolean)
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
    modelIds: connection?.models.map(({ id }) => id).join('\n') ?? '',
    imageModelIds:
      connection?.models
        .filter(({ supportsImages }) => supportsImages)
        .map(({ id }) => id)
        .join('\n') ?? '',
    thinkingModelIds:
      connection?.models
        .filter(({ thinkingLevels }) => Boolean(thinkingLevels?.length))
        .map(({ id }) => id)
        .join('\n') ?? '',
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
  const ids = parseModelIds(draft.modelIds)
  const imageIds = new Set(parseModelIds(draft.imageModelIds))
  if ([...imageIds].some((id) => !ids.includes(id)))
    errors.imageModelIds = '支持图片的模型 ID 必须出现在模型列表中。'
  const thinkingIds = new Set(parseModelIds(draft.thinkingModelIds))
  if ([...thinkingIds].some((id) => !ids.includes(id)))
    errors.thinkingModelIds = '支持思考的模型 ID 必须出现在模型列表中。'

  const firstField = Object.keys(errors)[0] as keyof ProviderFieldErrors | undefined
  if (firstField) return { ok: false, errors, firstField }
  return { ok: true, parsedHeaders }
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
  const ids = parseModelIds(draft.modelIds)
  const imageIds = new Set(parseModelIds(draft.imageModelIds))
  const thinkingIds = new Set(parseModelIds(draft.thinkingModelIds))
  const limitsChanged =
    draft.contextWindow !== initial.contextWindow ||
    draft.maxOutputTokens !== initial.maxOutputTokens

  return {
    name: draft.name.trim(),
    vendor: draft.vendor,
    protocol: draft.protocol,
    baseUrl: draft.baseUrl.trim(),
    authentication: draft.authentication,
    models: ids.map((id) => {
      const existing = connection?.models.find((model) => model.id === id)
      const { thinkingLevels: existingThinkingLevels, ...base } =
        existing && !limitsChanged
          ? existing
          : {
              id,
              name: existing?.name ?? id,
              contextWindow: draft.contextWindow,
              maxOutputTokens: draft.maxOutputTokens,
              ...(existing?.thinkingLevels ? { thinkingLevels: existing.thinkingLevels } : {}),
            }
      const supportsImages = imageIds.has(id)
      const thinkingLevels = thinkingIds.has(id)
        ? existingThinkingLevels?.length
          ? [...existingThinkingLevels]
          : [...defaultReasoningLevels]
        : undefined
      return {
        ...base,
        ...(supportsImages || existing?.supportsImages !== undefined ? { supportsImages } : {}),
        ...(thinkingLevels ? { thinkingLevels } : {}),
      }
    }),
    compatibility: draft.protocol === 'openai-chat' ? draft.compatibility : {},
    ...(draft.clearKey ? { apiKey: null } : draft.apiKey ? { apiKey: draft.apiKey } : {}),
    ...(parsedHeaders ? { headers: parsedHeaders } : {}),
  }
}
