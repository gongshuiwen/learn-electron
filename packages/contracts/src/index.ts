import { parseModelRef } from './models.ts'
import { parseSchema } from './validation.ts'
import type { Run, StartRunRequest } from './generated/types.ts'

export { API_VERSION, API_PREFIX } from './generated/http.ts'
export type {
  ApiError,
  Conversation,
  ConversationSnapshot,
  Message,
  Run,
  RunEvent,
  RunStatus,
  ServiceMeta,
  StartRunRequest,
} from './generated/types.ts'

export function isActiveRun(run: Run | null | undefined): boolean {
  return run?.status === 'running' || run?.status === 'cancelling'
}

export function parseStartRun(value: unknown): StartRunRequest {
  const body = parseSchema('StartRunRequest', value, '消息或 requestId 格式无效')
  return {
    message: body.message.trim(),
    requestId: body.requestId,
    ...(body.expectedTarget === undefined
      ? {}
      : { expectedTarget: parseModelRef(body.expectedTarget) }),
  }
}

export function parseTitle(value: unknown): string {
  return parseSchema('RenameConversationRequest', value, '会话标题格式无效').title.trim()
}
