import type { EngineAttachment } from '@learn-electron/agent-runtime'
import type {
  RegenerateRunRequest,
  StartConversationRunRequest,
  StartRunRequest,
} from '../contracts/index.ts'

export type StartRunInput = Omit<StartRunRequest, 'attachments'> & {
  attachments?: EngineAttachment[]
}

export type StartConversationRunInput = StartRunInput &
  Pick<StartConversationRunRequest, 'projectId' | 'draftId'>

export type RunSubmission = StartRunInput | (RegenerateRunRequest & { regenerateFrom: string })
