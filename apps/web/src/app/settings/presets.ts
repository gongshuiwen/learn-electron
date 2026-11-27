import type { ConnectionConfig } from '@/api/generated/schemas'

export type ProviderPreset = Pick<
  ConnectionConfig,
  'name' | 'protocol' | 'baseUrl' | 'authentication'
> & {
  id: string
}

/** App presets only; the wire protocol and model ID remain editable. */
export const providerPresets: readonly ProviderPreset[] = [
  {
    id: 'custom',
    name: '自定义提供商',
    protocol: 'openai-chat',
    baseUrl: '',
    authentication: 'api-key',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    authentication: 'api-key',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-chat',
    baseUrl: 'https://api.deepseek.com',
    authentication: 'api-key',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    authentication: 'api-key',
  },
  {
    id: 'google',
    name: 'Google Gemini',
    protocol: 'google-generative',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authentication: 'api-key',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    protocol: 'openai-chat',
    baseUrl: 'http://127.0.0.1:11434/v1',
    authentication: 'none',
  },
]
