import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseCreateConversation,
  parseRegenerateRun,
  parseStartRun,
  parseUpdateConversation,
} from '../../../src/http/routes/chat-parsers.ts'

test('conversation creation inputs normalize optional model selection and reject invalid values', () => {
  assert.deepEqual(parseCreateConversation({}), {})
  assert.deepEqual(
    parseCreateConversation({
      selection: { instanceId: 'provider', modelId: ' model ', extra: true },
    }),
    { selection: { instanceId: 'provider', modelId: 'model' } },
  )
  assert.throws(() => parseCreateConversation({ selection: null }))
})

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
      thinkingLevel: 'high',
      supersedeRunId: 'run_01',
    }),
    {
      message: 'hello',
      requestId: 'request-0001',
      expectedTarget,
      thinkingLevel: 'high',
      supersedeRunId: 'run_01',
    },
  )
  assert.deepEqual(
    parseRegenerateRun({ requestId: 'request-0002', expectedTarget, thinkingLevel: 'low' }),
    { requestId: 'request-0002', expectedTarget, thinkingLevel: 'low' },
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
    { message: 'hello', requestId: 'request-0001', thinkingLevel: 'ultra' },
    { message: 'hello', requestId: 'request-0001', supersedeRunId: 'bad/run' },
    ...['short', 'a'.repeat(129), 'request/0001'].map((requestId) => ({
      message: 'hello',
      requestId,
    })),
  ]) {
    assert.throws(() => parseStartRun(body), Error)
  }
  assert.throws(() => parseRegenerateRun({ requestId: 'request-0002', thinkingLevel: 'ultra' }))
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

test('attachment parser requires bounded, valid content and plain file names', () => {
  const file = {
    name: '说明.md',
    mimeType: 'text/plain',
    data: Buffer.from('了解\n').toString('base64'),
  }
  const body = { message: '  ', requestId: 'attachment-request', attachments: [file] }
  assert.deepEqual(parseStartRun(body), {
    message: '',
    requestId: body.requestId,
    attachments: [{ ...file, data: Buffer.from('了解\n') }],
  })
  for (const patch of [
    { name: '../file.txt' },
    { name: 'folder\\file.txt' },
    { name: 'line\nbreak.txt' },
    { mimeType: 'application/pdf' },
    { mimeType: 'image/png' },
    { data: 'YQ==\n' },
    { data: '/w==' },
    { data: 'AA==' },
    { data: Buffer.alloc(32769, 0x61).toString('base64') },
  ]) {
    assert.throws(() => parseStartRun({ ...body, attachments: [{ ...file, ...patch }] }))
  }
  assert.throws(() => parseStartRun({ ...body, attachments: Array(5).fill(file) }))
  const bytes = Buffer.alloc(2 * 1024 * 1024 + 1)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(bytes)
  const image = { name: 'large.png', mimeType: 'image/png', data: bytes.toString('base64') }
  assert.throws(
    () => parseStartRun({ ...body, attachments: [image, { ...image, name: 'second.png' }] }),
    /附件总大小/,
  )
})
