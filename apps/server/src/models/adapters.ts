import type { ModelAdapterView } from '../contracts/index.ts'

export const modelAdapters: readonly ModelAdapterView[] = [
  { id: 'openai-chat', name: 'OpenAI Chat Completions', authentication: ['api-key', 'none'] },
  { id: 'openai-responses', name: 'OpenAI Responses', authentication: ['api-key', 'none'] },
  { id: 'anthropic-messages', name: 'Anthropic Messages', authentication: ['api-key'] },
  { id: 'google-generative', name: 'Google Generative AI', authentication: ['api-key'] },
]
