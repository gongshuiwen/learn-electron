import assert from 'node:assert/strict'
import test from 'node:test'
import { parseStartRun, parseUpdateConversation } from '../../../src/http/request-parsers.ts'

test('start requests normalize message text and retain the idempotency key', () => {
  assert.deepEqual(parseStartRun({ message: '  hello\n', requestId: 'request-0001' }), {
    message: 'hello',
    requestId: 'request-0001',
  })
  assert.equal(
    parseStartRun({ message: 'x'.repeat(32_000), requestId: 'a'.repeat(128) }).message.length,
    32_000,
  )
  assert.equal(parseStartRun({ message: 'x', requestId: 'a'.repeat(8) }).requestId.length, 8)
  const expectedTarget = { instanceId: 'provider-a', modelId: 'model-a' }
  assert.deepEqual(
    parseStartRun({
      message: 'hello',
      requestId: 'request-0001',
      expectedTarget: { ...expectedTarget, modelId: ' model-a ', extra: true },
    }).expectedTarget,
    expectedTarget,
  )
})

test('start requests reject invalid bodies, message bounds and request keys', () => {
  for (const body of [
    null,
    [],
    'hello',
    {},
    { message: '  ', requestId: 'request-0001' },
    { message: 'x'.repeat(32_001), requestId: 'request-0001' },
    { message: 'hello', requestId: 'request-0001', expectedTarget: { instanceId: 'a' } },
    ...['short', 'a'.repeat(129), 'request/0001'].map((requestId) => ({
      message: 'hello',
      requestId,
    })),
  ]) {
    assert.throws(() => parseStartRun(body), Error)
  }
})

test('conversation updates normalize known fields and require a title or pin state', () => {
  assert.deepEqual(parseUpdateConversation({ title: '  My chat  ', extra: true }), {
    title: 'My chat',
  })
  assert.equal(parseUpdateConversation({ title: 'x'.repeat(100) }).title.length, 100)
  assert.deepEqual(parseUpdateConversation({ title: '  Renamed  ', pinned: true }), {
    title: 'Renamed',
    pinned: true,
  })
  assert.deepEqual(parseUpdateConversation({ pinned: false }), { pinned: false })
  for (const body of [
    null,
    [],
    {},
    { extra: true },
    { title: 1 },
    { title: '  ', pinned: true },
    { title: 'x'.repeat(101) },
    { title: 'Valid title', pinned: 'false' },
  ]) {
    assert.throws(() => parseUpdateConversation(body), Error)
  }
})

test('generated text bounds preserve UTF-16 lengths and the existing order of trimming', () => {
  const requestId = 'request-unicode'
  assert.equal(parseStartRun({ message: '😀'.repeat(16_000), requestId }).message.length, 32_000)
  assert.throws(() => parseStartRun({ message: '😀'.repeat(16_001), requestId }))
  assert.throws(() => parseStartRun({ message: ' ' + 'x'.repeat(32_000), requestId }))
  assert.equal(parseUpdateConversation({ title: '  ' + '😀'.repeat(50) + '  ' }).title.length, 100)
  assert.throws(() => parseUpdateConversation({ title: '😀'.repeat(51) }))
})
