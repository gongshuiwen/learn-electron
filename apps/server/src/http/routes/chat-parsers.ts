import { isUtf8 } from 'node:buffer'
import type { StartConversationRunInput, StartRunInput } from '../../chat/index.ts'
import {
  ATTACHMENT_LIMITS,
  parseSchema,
  type CommitRunSteersRequest,
  type CreateConversationRequest,
  type CreateRunSteerRequest,
  type RegenerateRunRequest,
  type StartRunRequest,
  type UpdateConversationRequest,
  type UpdateProjectRequest,
  type UpdateRunSteerRequest,
} from '../../contracts/index.ts'
import { normalizeModelRef } from './model-parsers.ts'

export function parseCreateConversation(value: unknown): CreateConversationRequest {
  const { selection, projectId, executionMode, mcpServerIds, agentId, sessionOptions } =
    parseSchema('CreateConversationRequest', value, '会话参数无效')
  return {
    ...(selection === undefined ? {} : { selection: normalizeModelRef(selection) }),
    ...(projectId === undefined ? {} : { projectId }),
    ...(executionMode === undefined ? {} : { executionMode }),
    ...(mcpServerIds === undefined ? {} : { mcpServerIds: [...new Set(mcpServerIds)] }),
    ...(agentId === undefined ? {} : { agentId }),
    ...(sessionOptions === undefined ? {} : { sessionOptions }),
  }
}

function runFields({
  requestId,
  expectedTarget,
  thinkingLevel,
}: RegenerateRunRequest): RegenerateRunRequest {
  return {
    requestId,
    ...(expectedTarget ? { expectedTarget: normalizeModelRef(expectedTarget) } : {}),
    ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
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
    ...(body.executionMode !== undefined ? { executionMode: body.executionMode } : {}),
    ...(body.mcpServerIds !== undefined ? { mcpServerIds: [...new Set(body.mcpServerIds)] } : {}),
    ...(body.agentId ? { agentId: body.agentId } : {}),
    ...(body.sessionOptions !== undefined ? { sessionOptions: body.sessionOptions } : {}),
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
  return {
    ...runFields(body),
    message,
    ...(body.expectedExecutionMode !== undefined
      ? { expectedExecutionMode: body.expectedExecutionMode }
      : {}),
    ...(body.expectedMcpServerIds !== undefined
      ? { expectedMcpServerIds: [...new Set(body.expectedMcpServerIds)] }
      : {}),
    ...(body.supersedeRunId ? { supersedeRunId: body.supersedeRunId } : {}),
    ...(attachments ? { attachments } : {}),
  }
}

export function parseRegenerateRun(value: unknown): RegenerateRunRequest {
  return runFields(parseSchema('RegenerateRunRequest', value, '重新生成参数无效'))
}

export function parseUpdateConversation(value: unknown): UpdateConversationRequest {
  const { title, pinned, executionMode, mcpServerIds } = parseSchema(
    'UpdateConversationRequest',
    value,
    '会话更新参数无效',
  )
  return {
    ...(title === undefined ? {} : { title: title.trim() }),
    ...(pinned === undefined ? {} : { pinned }),
    ...(executionMode === undefined ? {} : { executionMode }),
    ...(mcpServerIds === undefined ? {} : { mcpServerIds: [...new Set(mcpServerIds)] }),
  }
}

export function parseUpdateProject(value: unknown): UpdateProjectRequest {
  const body = parseSchema('UpdateProjectRequest', value, '项目更新参数无效')
  return {
    ...body,
    ...(body.name !== undefined ? { name: body.name.trim() } : {}),
    ...(body.mcpServerIds !== undefined ? { mcpServerIds: [...new Set(body.mcpServerIds)] } : {}),
  }
}

export function parseMovePinnedConversation(value: unknown) {
  return parseSchema('MovePinnedConversationRequest', value, '置顶排序参数无效')
}

export function parseApproval(value: unknown) {
  return parseSchema('ApprovalRequest', value, '审批参数无效')
}

export function parseCreateRunSteer(value: unknown): CreateRunSteerRequest {
  const body = parseSchema('CreateRunSteerRequest', value, '插话参数无效')
  return { ...body, text: body.text.trim() }
}

export function parseUpdateRunSteer(value: unknown): UpdateRunSteerRequest {
  const body = parseSchema('UpdateRunSteerRequest', value, '插话更新参数无效')
  return { text: body.text.trim() }
}

export function parseCommitRunSteers(value: unknown): CommitRunSteersRequest {
  return parseSchema('CommitRunSteersRequest', value, '插话切入参数无效')
}

export function parseSetConversationOption(value: unknown) {
  return parseSchema('SetConversationOptionRequest', value, '会话配置参数无效')
}
