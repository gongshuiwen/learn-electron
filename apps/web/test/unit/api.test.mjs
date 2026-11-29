import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'

const bundled = await build({
  stdin: {
    contents:
      "export * from './src/features/chat/run-events.ts'; export * from './src/api/http.ts'; export * from './src/api/generated/client.ts'",
    resolveDir: fileURLToPath(new URL('../../', import.meta.url)),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  plugins: [
    {
      name: 'test-platform',
      setup(builder) {
        builder.onResolve({ filter: /^@\/platform$/ }, () => ({
          path: 'platform',
          namespace: 'test',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: "export const platform = { apiBaseUrl: '' }",
        }))
      },
    },
  ],
})
const {
  cancelRun,
  deleteConversation,
  getMeta,
  parseRunEvent,
  readRunEvents,
  listenRunEvents,
  ProtocolError,
  ApiRequestError,
} = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
)
const timestamp = '2026-01-01T00:00:00.000Z'
const conversation = {
  id: 'conversation-1',
  title: 'Large history',
  createdAt: timestamp,
  updatedAt: timestamp,
}
const run = {
  id: 'run-1',
  conversationId: conversation.id,
  status: 'running',
  createdAt: timestamp,
  updatedAt: timestamp,
}
const message = {
  id: 'message-1',
  role: 'assistant',
  content: 'Hello',
  createdAt: timestamp,
  status: 'complete',
}

test('SSE decoding preserves event variants and snapshots with a newer current run or no run', () => {
  const envelope = { apiVersion: 1, conversationId: conversation.id, runId: run.id, sequence: 3 }
  const toolSteps = [
    { tool: 'read_file', path: 'src/config.ts', status: 'completed', summary: '2 行' },
    {
      tool: 'edit_file',
      path: 'src/config.ts',
      status: 'completed',
      summary: '已写入文件',
      appliedDiff: '--- src/config.ts\n+++ src/config.ts\n@@ -2 +2 @@\n-old\n+new\n',
    },
  ]
  const events = [
    ...[run, { ...run, id: 'newer-run' }, null].map((current) => ({
      ...envelope,
      type: 'snapshot',
      snapshot: { conversation, messages: [{ ...message, toolSteps }], run: current, sequence: 3 },
    })),
    { ...envelope, type: 'message.delta', messageId: message.id, delta: 'Hello' },
    { ...envelope, type: 'message.thinking_delta', messageId: message.id, delta: 'Step 1' },
    { ...envelope, type: 'message.completed', message: { ...message, thinking: 'Step 1' } },
    {
      ...envelope,
      type: 'message.completed',
      message: { ...message, status: 'interrupted', finishReason: 'interrupted' },
    },
    { ...envelope, type: 'message.tools_updated', messageId: message.id, toolSteps },
    { ...envelope, type: 'run.updated', run: { ...run, thinkingLevel: 'high' } },
  ]
  for (const event of events) assert.deepEqual(parseRunEvent(JSON.stringify(event)), event)
})

test('SSE decoding rejects malformed envelopes, payloads and mismatched identities', () => {
  const envelope = { apiVersion: 1, conversationId: conversation.id, runId: run.id, sequence: 3 }
  const snapshot = { conversation, messages: [], run, sequence: 3 }
  const delta = { ...envelope, type: 'message.delta', messageId: 'message-1', delta: 'Hello' }
  assert.throws(() => parseRunEvent('invalid JSON'), ProtocolError)
  for (const event of [
    null,
    [],
    { ...delta, apiVersion: 2 },
    { ...delta, conversationId: null },
    { ...delta, runId: 1 },
    ...[-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '3'].map((sequence) => ({ ...delta, sequence })),
    { ...envelope, type: 'unknown' },
    { ...delta, delta: undefined },
    { ...delta, messageId: undefined },
    { ...envelope, type: 'message.thinking_delta', messageId: message.id },
    { ...envelope, type: 'run.updated', run: { ...run, thinkingLevel: 'ultra' } },
    { ...envelope, type: 'message.completed', message: { ...message, status: 'unknown' } },
    {
      ...envelope,
      type: 'message.completed',
      message: { ...message, status: 'interrupted', finishReason: 'unknown' },
    },
    {
      ...envelope,
      type: 'message.tools_updated',
      messageId: message.id,
      toolSteps: [{ tool: 'write_file', status: 'running' }],
    },
    { ...envelope, type: 'run.updated', run: { ...run, id: 'another-run' } },
    { ...envelope, type: 'run.updated', run: { ...run, conversationId: 'another-conversation' } },
    { ...envelope, type: 'run.updated', run: { ...run, status: 'unknown' } },
    ...[
      { ...snapshot, conversation: { ...conversation, id: 'another-conversation' } },
      { ...snapshot, run: { ...run, conversationId: 'another-conversation' } },
      { ...snapshot, sequence: 4 },
      { ...snapshot, messages: [{}] },
    ].map((value) => ({ ...envelope, type: 'snapshot', snapshot: value })),
  ])
    assert.throws(() => parseRunEvent(JSON.stringify(event)), ProtocolError)
})

function controlledEvents(holdCancellation = false) {
  const cancelling = Promise.withResolvers()
  const release = Promise.withResolvers()
  if (!holdCancellation) release.resolve()
  let streamController
  let closed = false
  const body = new ReadableStream({
    start(controller) {
      streamController = controller
    },
    cancel() {
      closed = true
      cancelling.resolve()
      return release.promise
    },
  })
  return {
    response: new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    send(...events) {
      streamController.enqueue(
        new TextEncoder().encode(
          events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
        ),
      )
    },
    cancelling: cancelling.promise,
    releaseCancellation: release.resolve,
    close() {
      if (!closed) {
        closed = true
        streamController.close()
      }
      release.resolve()
    },
  }
}

test('a newer active task snapshot finishes the old SSE stream', async (t) => {
  const stream = controlledEvents()
  t.mock.method(globalThis, 'fetch', async () => stream.response)
  const event = {
    apiVersion: 1,
    conversationId: conversation.id,
    runId: run.id,
    sequence: 4,
    type: 'snapshot',
    snapshot: { conversation, messages: [message], run: { ...run, id: 'run-2' }, sequence: 4 },
  }
  const received = []
  const result = readRunEvents(run.id, new AbortController().signal, (event) =>
    received.push(event),
  )
  stream.send(event)
  stream.close()
  assert.equal(await result, true)
  assert.deepEqual(received, [event])
})

test(
  'aborted SSE listeners drop late frames and terminal completion after a new listener starts',
  { timeout: 5000 },
  async (t) => {
    const old = controlledEvents(true)
    const current = controlledEvents()
    const oldSignal = new AbortController()
    const currentSignal = new AbortController()
    t.after(() => {
      oldSignal.abort()
      currentSignal.abort()
      old.close()
      current.close()
    })
    const responses = [old.response, current.response]
    // Deliberately ignore AbortSignal: bytes and reader cleanup can settle after abort.
    t.mock.method(globalThis, 'fetch', async () => responses.shift())
    const snapshot = { conversation, messages: [], run, sequence: 10 }
    const base = { apiVersion: 1, conversationId: conversation.id, runId: run.id }
    const initial = { ...base, type: 'snapshot', snapshot, sequence: 10 }
    const delta = {
      ...base,
      type: 'message.delta',
      messageId: 'assistant-1',
      delta: 'new',
      sequence: 11,
    }
    const terminal = {
      ...base,
      type: 'run.updated',
      run: { ...run, status: 'completed' },
      sequence: 12,
    }
    const oldSeen = []
    const currentSeen = []
    const reconnects = []
    const errors = []
    const oldReady = Promise.withResolvers()
    const currentReady = Promise.withResolvers()
    const currentDelta = Promise.withResolvers()
    const oldTask = listenRunEvents(run.id, oldSignal.signal, {
      onEvent(event) {
        oldSeen.push(event)
        oldReady.resolve()
      },
      onReconnect() {
        reconnects.push('old')
      },
      onError(error) {
        errors.push(error)
      },
    })
    old.send(initial)
    await oldReady.promise
    oldSignal.abort()
    const currentTask = listenRunEvents(run.id, currentSignal.signal, {
      onEvent(event) {
        currentSeen.push(event)
        currentReady.resolve()
        if (event.type === 'message.delta') currentDelta.resolve()
      },
      onReconnect() {
        reconnects.push('current')
      },
      onError(error) {
        errors.push(error)
      },
    })
    current.send(initial)
    await currentReady.promise
    old.send(delta, terminal)
    await old.cancelling
    current.send(delta)
    await currentDelta.promise
    old.releaseCancellation()
    await oldTask
    assert.deepEqual(oldSeen, [initial])
    assert.deepEqual(currentSeen, [initial, delta])
    assert.deepEqual(reconnects, [])
    assert.deepEqual(errors, [])
    current.send(terminal)
    await currentTask
    assert.deepEqual(currentSeen, [initial, delta, terminal])
    assert.deepEqual(reconnects, [])
  },
)

test(
  'aborted SSE failures cannot report errors or change a newer listener',
  { timeout: 5000 },
  async (t) => {
    const lateResponse = Promise.withResolvers()
    const current = controlledEvents()
    const oldSignal = new AbortController()
    const currentSignal = new AbortController()
    t.after(() => {
      oldSignal.abort()
      currentSignal.abort()
      current.close()
    })
    let reads = 0
    t.mock.method(globalThis, 'fetch', () =>
      ++reads === 1 ? lateResponse.promise : Promise.resolve(current.response),
    )
    const reconnects = []
    const errors = []
    const ready = Promise.withResolvers()
    const oldTask = listenRunEvents(run.id, oldSignal.signal, {
      onEvent() {
        assert.fail('aborted listener delivered an event')
      },
      onReconnect() {
        reconnects.push('old')
      },
      onError(error) {
        errors.push(error)
      },
    })
    oldSignal.abort()
    const currentTask = listenRunEvents(run.id, currentSignal.signal, {
      onEvent() {
        ready.resolve()
      },
      onReconnect() {
        reconnects.push('current')
      },
      onError(error) {
        errors.push(error)
      },
    })
    current.send({
      apiVersion: 1,
      conversationId: conversation.id,
      runId: run.id,
      sequence: 10,
      type: 'snapshot',
      snapshot: { conversation, messages: [], run, sequence: 10 },
    })
    await ready.promise
    lateResponse.resolve(
      Response.json({ error: { code: 'run_not_found', message: 'late error' } }, { status: 404 }),
    )
    await oldTask
    assert.deepEqual(reconnects, [])
    assert.deepEqual(errors, [])
    assert.equal(reads, 2)
    currentSignal.abort()
    current.close()
    await currentTask
  },
)

test('large SSE snapshots decode identically across network and UTF-8 boundaries', async (t) => {
  const snapshot = {
    conversation,
    messages: [1, 2].map((id) => ({
      id: `message-${id}`,
      role: 'assistant',
      content: '你'.repeat(600_000),
      createdAt: timestamp,
      status: 'complete',
    })),
    run,
    sequence: 10,
  }
  const base = { apiVersion: 1, conversationId: conversation.id, runId: run.id }
  const events = [
    { ...base, type: 'snapshot', snapshot, sequence: 10 },
    { ...base, type: 'run.updated', run: { ...run, status: 'completed' }, sequence: 11 },
  ]
  const bytes = new TextEncoder().encode(
    events
      .map((event) => `id: ${event.sequence}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`)
      .join(''),
  )
  const mocked = t.mock.method(globalThis, 'fetch')
  for (const size of [bytes.length, 65_536]) {
    mocked.mock.mockImplementation(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              for (let offset = 0; offset < bytes.length; offset += size)
                controller.enqueue(bytes.subarray(offset, offset + size))
              controller.close()
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
    )
    const received = []
    assert.equal(
      await readRunEvents(run.id, new AbortController().signal, (event) => received.push(event)),
      true,
    )
    assert.deepEqual(received, events)
  }
})

test('HTTP responses use the decoder and reject malformed successful bodies', async (t) => {
  const responses = [
    Response.json(run),
    Response.json({ ...run, status: 'unknown' }),
    new Response('invalid JSON'),
    new Response(null, { status: 204 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  assert.deepEqual(await cancelRun('run-1'), run)
  await assert.rejects(cancelRun('run-1'), ProtocolError)
  await assert.rejects(cancelRun('run-1'), ProtocolError)
  assert.equal(await deleteConversation('conversation-1'), undefined)
})

test('HTTP and SSE preserve structured errors and tolerate proxy error pages', async (t) => {
  const responses = [
    Response.json({ error: { code: 'shutting_down', message: '服务正在停止' } }, { status: 503 }),
    Response.json({ error: { code: 'unauthorized', message: '需要有效令牌' } }, { status: 401 }),
    new Response('<html>Bad Gateway</html>', { status: 502 }),
    Response.json({ error: { code: 42, message: 'untrusted shape' } }, { status: 502 }),
    Response.json({ error: { message: 'incomplete envelope' } }, { status: 502 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await assert.rejects(getMeta(), (error) => {
    assert.ok(error instanceof ApiRequestError)
    assert.equal(error.status, 503)
    assert.equal(error.code, 'shutting_down')
    assert.equal(error.message, '服务正在停止')
    return true
  })
  await assert.rejects(
    readRunEvents(run.id, new AbortController().signal, () => {}),
    (error) => {
      assert.ok(error instanceof ApiRequestError)
      assert.equal(error.status, 401)
      assert.equal(error.code, 'unauthorized')
      assert.equal(error.message, '需要有效令牌')
      return true
    },
  )
  await assert.rejects(getMeta(), (error) => {
    assert.ok(error instanceof ApiRequestError)
    assert.equal(error.status, 502)
    assert.equal(error.code, undefined)
    assert.ok(error.message && !error.message.includes('<html>'))
    return true
  })
  for (let i = 0; i < 2; i++)
    await assert.rejects(getMeta(), (error) => {
      assert.equal(error.code, undefined)
      assert.equal(error.message, '请求失败（502）')
      return true
    })
})
