import {
  normalizeConnectionConfig,
  assertAllowedCredentialHeaders,
} from '@learn-electron/model-connections'
import { parseSchema } from '../contracts/index.ts'
import type {
  StartRunRequest,
  RegenerateRunRequest,
  ConnectionConfig,
  ModelRef,
  ProviderTestRequest,
  SaveProviderRequest,
  CreateConversationRequest,
  UpdateConversationRequest,
  CreateChatGPTProviderRequest,
  CreateProviderRequest,
} from '../contracts/index.ts'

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

function runFields({ requestId, expectedTarget }: RegenerateRunRequest): RegenerateRunRequest {
  return { requestId, ...(expectedTarget ? { expectedTarget: parseModelRef(expectedTarget) } : {}) }
}

export function parseStartRun(value: unknown): StartRunRequest {
  const body = parseSchema('StartRunRequest', value, '消息或 requestId 格式无效')
  return { ...runFields(body), message: body.message.trim() }
}

export function parseRegenerateRun(value: unknown): RegenerateRunRequest {
  return runFields(parseSchema('RegenerateRunRequest', value, '重新生成参数无效'))
}

export function parseUpdateConversation(value: unknown): UpdateConversationRequest {
  const { title, pinned } = parseSchema('UpdateConversationRequest', value, '会话更新参数无效')
  return {
    ...(title === undefined ? {} : { title: title.trim() }),
    ...(pinned === undefined ? {} : { pinned }),
  }
}

export function parseMovePinnedConversation(value: unknown) {
  return parseSchema('MovePinnedConversationRequest', value, '置顶排序参数无效')
}

export function parseApproval(value: unknown) {
  return parseSchema('ApprovalRequest', value, '审批参数无效')
}
