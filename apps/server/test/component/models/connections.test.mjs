import assert from 'node:assert/strict'
import test from 'node:test'
import { parseModelDefinition } from '@learn-electron/agent-runtime'
import {
  parseConnectionConfig,
  parseCredentialHeaders,
  parseModelRef,
} from '../../../src/models/connections.ts'

const connection = {
  name: 'Custom gateway',
  protocol: 'openai-chat',
  baseUrl: 'https://example.com/proxy/v1/',
  authentication: 'api-key',
  models: [{ id: 'vendor/new-model' }],
}

test('a model reference identifies a concrete provider instance and model', () => {
  assert.deepEqual(parseModelRef({ instanceId: 'primary', modelId: 'vendor/model' }), {
    instanceId: 'primary',
    modelId: 'vendor/model',
  })
  for (const invalid of [
    null,
    { instanceId: 'primary' },
    { modelId: 'x' },
    { instanceId: '../secret', modelId: 'x' },
    { instanceId: 'primary', modelId: '' },
    { instanceId: 'primary', modelId: 3 },
    { instanceId: 'primary', modelId: 'm'.repeat(201) },
    { kind: 'route', routeId: 'daily' },
  ])
    assert.throws(() => parseModelRef(invalid))
})

test('connection configuration accepts arbitrary model IDs and keeps application defaults independent of an SDK catalog', () => {
  const value = parseConnectionConfig(connection)
  assert.equal(value.baseUrl, 'https://example.com/proxy/v1')
  assert.deepEqual(value.models[0], {
    id: 'vendor/new-model',
    name: 'vendor/new-model',
    contextWindow: 32768,
    maxOutputTokens: 4096,
  })
  assert.equal(
    parseConnectionConfig({
      ...connection,
      baseUrl: 'http://127.0.0.1:11434/v1',
      authentication: 'none',
    }).authentication,
    'none',
  )
  assert.deepEqual(parseModelDefinition({ id: 'tiny', contextWindow: 2048 }), {
    id: 'tiny',
    name: 'tiny',
    contextWindow: 2048,
    maxOutputTokens: 2048,
  })
  assert.deepEqual(
    parseModelDefinition({ id: 'reasoner', thinkingLevels: ['high', 'low', 'high'] }),
    {
      id: 'reasoner',
      name: 'reasoner',
      contextWindow: 32768,
      maxOutputTokens: 4096,
      thinkingLevels: ['low', 'high'],
    },
  )
  assert.equal(
    parseModelDefinition({ id: 'plain', thinkingLevels: ['off'] }).thinkingLevels,
    undefined,
  )
  assert.deepEqual(
    parseConnectionConfig({
      ...connection,
      compatibility: { thinkingFormat: 'deepseek', supportsReasoningEffort: false },
    }).compatibility,
    { thinkingFormat: 'deepseek', supportsReasoningEffort: false },
  )
})

test('connection validation rejects ambiguous endpoints, unsupported protocols and inconsistent model limits', () => {
  for (const baseUrl of [
    'file:///data',
    'https://key@example.com/v1',
    'https://example.com?api_key=secret',
    'https://example.com/#fragment',
  ])
    assert.throws(() => parseConnectionConfig({ ...connection, baseUrl }))
  for (const patch of [
    { protocol: 'sdk-private-api' },
    { models: [{ id: 'x', contextWindow: 1024, maxOutputTokens: 2048 }] },
    { models: [{ id: 'x' }, { id: 'x' }] },
    { models: [{ id: '../allowed-id', contextWindow: NaN }] },
    { models: [{ id: 'bad-thinking', thinkingLevels: ['ultra'] }] },
    { compatibility: { execute: 'command' } },
    { compatibility: { thinkingFormat: 'unknown' } },
    { compatibility: { supportsReasoningEffort: 'no' } },
    { protocol: 'openai-responses', compatibility: { supportsStore: false } },
    { protocol: 'google-generative', authentication: 'none' },
  ])
    assert.throws(() => parseConnectionConfig({ ...connection, ...patch }))
})

test('stored credential header decoding enforces structure and rejects forbidden headers', () => {
  const valid = { 'X-Custom': '!literal ${VALUE}' }
  assert.deepEqual(parseCredentialHeaders(valid), valid)
  assert.deepEqual(parseCredentialHeaders({}), {})
  const tooMany = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`X-H-${i}`, 'v']))
  for (const invalid of [
    null,
    [],
    { 'Invalid Name': 'v' },
    { hOsT: 'example.invalid' },
    { 'CoNtEnT-LeNgTh': '10' },
    { 'X-Test': 'bad\r\nvalue' },
    { 'X-Test': 1 },
    JSON.parse('{"__proto__":"v"}'),
    tooMany,
  ])
    assert.throws(() => parseCredentialHeaders(invalid))
})
