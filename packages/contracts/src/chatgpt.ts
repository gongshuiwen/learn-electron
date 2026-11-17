import { parseSchema } from './validation.ts'
import type { ChatGPTModel } from './generated/types.ts'

export type { ChatGPTLogin, LogoutResult } from './generated/types.ts'

export function parseChatGPTModels(value: unknown): ChatGPTModel[] {
  return parseSchema('ChatGPTModels', value, '模型目录格式无效')
}
