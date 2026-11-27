import {
  ModelError,
  type ModelDefinition,
  type Protocol,
  type RequestCredentials,
} from '../contracts/index.ts'
import { openAIChat, openAIResponses } from './openai.ts'
import { anthropic } from './anthropic.ts'
import { google } from './google.ts'

/** Static implementations; connection configuration never loads executable plugins. */
export const protocolAdapters = {
  'openai-chat': openAIChat,
  'openai-responses': openAIResponses,
  'anthropic-messages': anthropic,
  'google-generative': google,
}

export async function discoverEndpointModels(
  { protocol, baseUrl }: { protocol: Protocol; baseUrl: string },
  credentials: RequestCredentials,
  signal: AbortSignal,
): Promise<ModelDefinition[]> {
  try {
    return await protocolAdapters[protocol].discover(baseUrl, credentials, signal)
  } catch (error) {
    throw error instanceof ModelError ? error : new ModelError('provider_failed', { cause: error })
  }
}
