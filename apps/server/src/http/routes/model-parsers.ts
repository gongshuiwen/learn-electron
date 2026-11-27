import {
  normalizeConnectionConfig,
  type ConnectionConfig,
  type ModelRef,
} from '../../models/index.ts'
import {
  parseSchema,
  type CreateChatGPTProviderRequest,
  type CreateProviderRequest,
  type ProviderTestRequest,
  type SaveProviderRequest,
} from '../../contracts/index.ts'

export function normalizeModelRef({ instanceId, modelId }: ModelRef): ModelRef {
  return { instanceId, modelId: modelId.trim() }
}

export function parseModelRef(value: unknown): ModelRef {
  return normalizeModelRef(parseSchema('ModelRef', value, '模型选择无效'))
}

type NormalizedProviderRequest = ConnectionConfig & Pick<SaveProviderRequest, 'apiKey' | 'headers'>

export function parseSaveProvider(value: unknown): NormalizedProviderRequest {
  return normalizeSaveProvider(
    parseSchema('SaveProviderRequest', value, '供应商配置或凭据格式无效'),
  )
}

function normalizeSaveProvider(request: SaveProviderRequest): NormalizedProviderRequest {
  return {
    ...normalizeConnectionConfig(request),
    ...(request.apiKey !== undefined ? { apiKey: request.apiKey } : {}),
    ...(request.headers !== undefined ? { headers: { ...request.headers } } : {}),
  }
}

function isChatGPTRequest(request: CreateProviderRequest): request is CreateChatGPTProviderRequest {
  return 'kind' in request && request.kind === 'chatgpt'
}

export function parseCreateProvider(
  value: unknown,
): NormalizedProviderRequest | CreateChatGPTProviderRequest {
  const request = parseSchema('CreateProviderRequest', value, '供应商配置无效')
  return isChatGPTRequest(request) ? { kind: 'chatgpt' } : normalizeSaveProvider(request)
}

export function parseProviderTest(value: unknown): ProviderTestRequest {
  const request = parseSchema('ProviderTestRequest', value, '连接测试参数无效')
  return { modelId: request.modelId.trim() }
}
