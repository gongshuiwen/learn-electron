import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseSaveProvider,
  parseModelRef,
  parseCreateConversation,
  parseCreateProvider,
  parseProviderTest,
} from '@learn-electron/contracts/models'

const config = {
  name: 'Gateway',
  protocol: 'openai-chat',
  baseUrl: 'https://example.com/v1',
  authentication: 'api-key',
  models: [{ id: 'custom-model' }],
}
test('connection writes distinguish retained, replaced and explicitly cleared credentials', () => {
  assert.equal('apiKey' in parseSaveProvider(config), false)
  assert.equal(parseSaveProvider({ ...config, apiKey: '!literal-key' }).apiKey, '!literal-key')
  assert.equal(parseSaveProvider({ ...config, apiKey: null }).apiKey, null)
  assert.deepEqual(parseSaveProvider({ ...config, headers: {} }).headers, {})
  assert.throws(() => parseSaveProvider({ ...config, apiKey: '' }))
})

test('the public models entry parses a concrete model reference', () => {
  assert.deepEqual(
    parseModelRef({ instanceId: 'connection-1', modelId: ' vendor/model ', extra: true }),
    {
      instanceId: 'connection-1',
      modelId: 'vendor/model',
    },
  )
  assert.throws(() => parseModelRef({ instanceId: 'connection-1', modelId: 1 }))
  assert.throws(() => parseModelRef({ modelId: 'vendor/model' }))
})

test('provider and conversation inputs use generated schemas while retaining domain normalization', () => {
  assert.deepEqual(parseCreateProvider({ kind: 'chatgpt', ignored: 'extra' }), { kind: 'chatgpt' })
  assert.equal(parseCreateProvider(config).vendor, 'custom')
  assert.deepEqual(parseCreateConversation({}), {})
  assert.deepEqual(
    parseCreateConversation({
      selection: { instanceId: 'provider', modelId: ' model ', extra: true },
    }),
    { selection: { instanceId: 'provider', modelId: 'model' } },
  )
  assert.deepEqual(parseProviderTest({ modelId: '  vendor/model  ' }), { modelId: 'vendor/model' })
  for (const [decode, invalid] of [
    [parseCreateProvider, { kind: 'endpoint' }],
    [parseCreateConversation, { selection: null }],
    [parseProviderTest, { modelId: ' ' }],
    [parseSaveProvider, { ...config, protocol: 'unknown' }],
    [parseSaveProvider, { ...config, compatibility: { unknown: true } }],
    [parseSaveProvider, { ...config, models: [{ id: 'm', contextWindow: 1, maxOutputTokens: 2 }] }],
    [parseSaveProvider, { ...config, headers: { Host: 'example.invalid' } }],
  ])
    assert.throws(() => decode(invalid))
})

test('provider writes validate credential header structure and reject HTTP framing and injection', () => {
  const headers = { 'X-Test': '!literal ${NOT_EVALUATED}' }
  assert.deepEqual(parseSaveProvider({ ...config, headers }).headers, headers)
  for (const invalid of [
    null,
    [],
    { key: 1 },
    { 'Invalid Name': 'value' },
    { Host: 'example.invalid' },
    { 'X-Test': 'injected\r\nheader' },
    JSON.parse('{"__proto__":"value"}'),
  ])
    assert.throws(() => parseSaveProvider({ ...config, headers: invalid }))
})
