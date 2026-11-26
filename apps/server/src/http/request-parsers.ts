import { isUtf8 } from 'node:buffer'
import { normalizeConnectionConfig, type ConnectionConfig, type ModelRef } from '../models/index.ts'
import { ATTACHMENT_LIMITS, parseSchema } from '../contracts/index.ts'
import type { StartConversationRunInput, StartRunInput } from '../chat/index.ts'
import type {
  RegenerateRunRequest,
  ProviderTestRequest,
  SaveProviderRequest,
  CreateConversationRequest,
  UpdateConversationRequest,
  CreateChatGPTProviderRequest,
  CreateProviderRequest,
  StartRunRequest,
} from '../contracts/index.ts'

export function parseModelRef(value: unknown): ModelRef {
  return normalizeModelRef(parseSchema('ModelRef', value, '模型选择无效'))
}

function normalizeModelRef({ instanceId, modelId }: ModelRef): ModelRef {
  return { instanceId, modelId: modelId.trim() }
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

export function parseCreateConversation(value: unknown): CreateConversationRequest {
  const { selection, projectId } = parseSchema('CreateConversationRequest', value, '会话参数无效')
  return {
    ...(selection === undefined ? {} : { selection: normalizeModelRef(selection) }),
    ...(projectId === undefined ? {} : { projectId }),
  }
}

function runFields({ requestId, expectedTarget }: RegenerateRunRequest): RegenerateRunRequest {
  return {
    requestId,
    ...(expectedTarget ? { expectedTarget: normalizeModelRef(expectedTarget) } : {}),
  }
}

const imageSignatures = {
  'image/png': Buffer.from('89504e470d0a1a0a', 'hex'),
  'image/jpeg': Buffer.from('ffd8ff', 'hex'),
}
export function parseStartRun(value: unknown): StartRunInput {
  return normalizeStartRun(parseSchema('StartRunRequest', value, '消息、附件或 requestId 格式无效'))
}

export function parseStartConversationRun(value: unknown): StartConversationRunInput {
  const body = parseSchema('StartConversationRunRequest', value, '首条消息或项目参数无效')
  return {
    ...normalizeStartRun(body),
    ...(body.projectId ? { projectId: body.projectId } : {}),
    ...(body.draftId ? { draftId: body.draftId } : {}),
  }
}

export function parseRequestId(value: unknown): string {
  return parseSchema('RunRequestId', value, '发送或草稿标识无效')
}

function normalizeStartRun(body: StartRunRequest): StartRunInput {
  const message = body.message.trim()
  if (!message && !body.attachments) throw new Error('请输入消息或添加附件')

  let total = 0
  const attachments = body.attachments?.map(({ name, mimeType, data }) => {
    const bytes = Buffer.from(data, 'base64')
    if (bytes.toString('base64') !== data) throw new Error('附件 Base64 格式无效')
    total += bytes.length
    if (total > ATTACHMENT_LIMITS.totalBytes)
      throw new Error(`附件总大小不能超过 ${ATTACHMENT_LIMITS.totalBytes / 1024 ** 2} MiB`)
    if (mimeType === 'text/plain') {
      if (bytes.length > ATTACHMENT_LIMITS.textBytes)
        throw new Error(`单个文本附件不能超过 ${ATTACHMENT_LIMITS.textBytes / 1024} KiB`)
      if (!isUtf8(bytes) || bytes.includes(0)) throw new Error('文本附件须为 UTF-8 文本')
    } else {
      const signature = imageSignatures[mimeType]
      if (!bytes.subarray(0, signature.length).equals(signature))
        throw new Error('图片内容与声明的格式不符')
    }
    return { name, mimeType, data: bytes }
  })
  return { ...runFields(body), message, ...(attachments ? { attachments } : {}) }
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
