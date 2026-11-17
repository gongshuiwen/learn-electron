import {
  normalizeConnectionConfig,
  assertAllowedCredentialHeaders,
} from '@learn-electron/model-connections'
import { parseSchema } from './validation.ts'
import type {
  ConnectionConfig,
  ModelAdapterView,
  ModelRef,
  ProviderTestRequest,
  SaveProviderRequest,
  CreateConversationRequest,
  CreateChatGPTProviderRequest,
  CreateProviderRequest,
} from './generated/types.ts'

export type {
  ModelDefinition,
  ProvidersState,
  ModelStatus,
  SaveProviderRequest,
} from './generated/types.ts'

export const modelAdapters: readonly ModelAdapterView[] = [
  { id: 'openai-chat', name: 'OpenAI Chat Completions', authentication: ['api-key', 'none'] },
  { id: 'openai-responses', name: 'OpenAI Responses', authentication: ['api-key', 'none'] },
  { id: 'anthropic-messages', name: 'Anthropic Messages', authentication: ['api-key'] },
  { id: 'google-generative', name: 'Google Generative AI', authentication: ['api-key'] },
]

export function parseModelRef(value: unknown): ModelRef {
  const ref = parseSchema('ModelRef', value, '模型选择无效')
  return { instanceId: ref.instanceId, modelId: ref.modelId.trim() }
}

type NormalizedProviderRequest = ConnectionConfig & Pick<SaveProviderRequest, 'apiKey' | 'headers'>

export function parseSaveProvider(value: unknown): NormalizedProviderRequest {
  return normalizeSaveProvider(
    parseSchema('SaveProviderRequest', value, '供应商配置或凭据格式无效'),
  )
}

function normalizeSaveProvider(request: SaveProviderRequest): NormalizedProviderRequest {
  if (request.headers !== undefined) assertAllowedCredentialHeaders(request.headers)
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

export function parseCreateConversation(value: unknown): CreateConversationRequest {
  const request = parseSchema('CreateConversationRequest', value, '会话参数无效')
  return request.selection === undefined ? {} : { selection: parseModelRef(request.selection) }
}
