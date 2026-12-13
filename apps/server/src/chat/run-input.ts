import type { EngineAttachment } from '@ashore/agent-runtime'
import type {
  RegenerateRunRequest,
  StartConversationRunRequest,
  StartRunRequest,
} from '../contracts/index.ts'

export type StartRunInput = Omit<StartRunRequest, 'attachments'> & {
  attachments?: EngineAttachment[]
}

export type StartConversationRunInput = StartRunInput &
  Pick<
    StartConversationRunRequest,
    'projectId' | 'executionMode' | 'mcpServerIds' | 'agentId' | 'sessionOptions' | 'draftId'
  >

export type RunSubmission = StartRunInput | (RegenerateRunRequest & { regenerateFrom: string })
