import { describe, expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import type { EndpointInstanceView } from '@/api'
import {
  patchEndpointModels,
  updateModelDefinition,
  validateModelId,
} from '@/features/models/connection-form'
import {
  readSettingsLocation,
  settingsAddChatGPTHref,
  settingsRepairHref,
} from '@/features/settings/routes'

describe('settings routes', () => {
  test('parses primary routes, legacy aliases, repair targets, and add presets', () => {
    expect(readSettingsLocation('#/')).toBeNull()
    expect(readSettingsLocation('')).toBeNull()
    expect(readSettingsLocation('#/settings')).toEqual({
      hash: '#/settings',
      section: 'models',
      repairTarget: undefined,
      addPreset: undefined,
    })
    expect(readSettingsLocation('#/settings/general')?.section).toBe('general')
    expect(readSettingsLocation('#/settings/shortcuts')?.section).toBe('shortcuts')
    // Legacy route aliases remain backward-compatible.
    expect(readSettingsLocation('#/settings/appearance')?.section).toBe('general')
    expect(readSettingsLocation('#/settings/accounts')?.section).toBe('models')
    expect(readSettingsLocation('#/settings/models')?.section).toBe('models')

    const repairHref = settingsRepairHref({ instanceId: 'gw-1', modelId: 'gpt-5' })
    expect(repairHref).toBe('#/settings?instance=gw-1&model=gpt-5')
    expect(readSettingsLocation(repairHref)).toEqual({
      hash: repairHref,
      section: 'models',
      repairTarget: { instanceId: 'gw-1', modelId: 'gpt-5' },
      addPreset: undefined,
    })
    expect(readSettingsLocation(settingsAddChatGPTHref)).toEqual({
      hash: '#/settings?add=chatgpt',
      section: 'models',
      repairTarget: undefined,
      addPreset: 'chatgpt',
    })
    expect(readSettingsLocation('#/settings/mcp')).toEqual({
      hash: '#/settings/mcp',
      section: 'mcp',
      repairTarget: undefined,
      addPreset: undefined,
    })
    expect(readSettingsLocation('#/settings/mcp?add=1')).toEqual({
      hash: '#/settings/mcp?add=1',
      section: 'mcp',
      repairTarget: undefined,
      addPreset: undefined,
      addMcp: true,
    })
    expect(readSettingsLocation('#/settings/mcp?server=srv-1')).toEqual({
      hash: '#/settings/mcp?server=srv-1',
      section: 'mcp',
      repairTarget: undefined,
      addPreset: undefined,
      mcpServerId: 'srv-1',
    })
  })
})

describe('endpoint model patching and validation', () => {
  const endpoint: EndpointInstanceView = {
    id: 'gw-1',
    kind: 'endpoint',
    revision: 2,
    vendor: 'custom',
    name: 'Gateway',
    protocol: 'openai-chat',
    baseUrl: 'https://gateway.example/v1',
    authentication: 'api-key',
    compatibility: { thinkingFormat: 'qwen', supportsReasoningEffort: false },
    models: [
      {
        id: 'm1',
        name: 'Model One',
        contextWindow: 65_536,
        maxOutputTokens: 8_192,
        supportsImages: true,
      },
    ],
    hasCredential: true,
    hasHeaders: true,
  }

  test('validates manual model IDs against empty, control characters, duplicates, and list cap', () => {
    expect(validateModelId('   ', [])).toBe('请输入模型 ID')
    expect(validateModelId('bad\u0007id', [])).toBe('模型 ID 不能包含控制字符')
    expect(validateModelId('m1', endpoint.models)).toBe('该模型 ID 已存在')
    expect(
      validateModelId(
        'm201',
        Array.from({ length: 200 }, (_, index) => ({ id: `m-${index}` })),
      ),
    ).toBe('单个来源最多包含 200 个模型')
    expect(validateModelId(' deepseek-r1 ', endpoint.models)).toBeNull()
  })

  test('patchEndpointModels omits secret fields while preserving endpoint metadata', () => {
    const payload = patchEndpointModels(endpoint, (models) => [
      ...models.map((item) => updateModelDefinition(item, { supportsThinking: true })),
    ])
    expect(payload).not.toHaveProperty('apiKey')
    expect(payload).not.toHaveProperty('headers')
    expect(payload.name).toBe('Gateway')
    expect(payload.compatibility).toEqual({
      thinkingFormat: 'qwen',
      supportsReasoningEffort: false,
    })
    expect(payload.models).toEqual([
      {
        id: 'm1',
        name: 'Model One',
        contextWindow: 65_536,
        maxOutputTokens: 8_192,
        supportsImages: true,
        thinkingLevels: ['off', 'minimal', 'low', 'medium', 'high'],
      },
    ])

    const nonChatPayload = patchEndpointModels(
      { ...endpoint, protocol: 'anthropic-messages' },
      (models) => models.map((item) => updateModelDefinition(item, {})),
    )
    expect(nonChatPayload.compatibility).toEqual({})
  })

  test('updateModelDefinition toggles vision/thinking and clamps maxOutputTokens to contextWindow', () => {
    const updated = updateModelDefinition(
      {
        id: 'r1',
        name: 'R1',
        contextWindow: 65_536,
        maxOutputTokens: 16_384,
        supportsImages: true,
        thinkingLevels: ['off', 'medium', 'high'],
      },
      { supportsImages: false, supportsThinking: false, contextWindow: 8_192 },
    )
    expect(updated).toEqual({
      id: 'r1',
      name: 'R1',
      contextWindow: 8_192,
      maxOutputTokens: 8_192,
      supportsImages: false,
    })
  })
})
