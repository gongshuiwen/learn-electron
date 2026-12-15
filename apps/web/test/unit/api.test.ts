import { afterEach, expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import { cancelRun, deleteConversation, getMeta } from '@/api/generated/client'
import type { Conversation, Message, Run, RunEvent, ToolSteps } from '@/api/generated/schemas'
import { ApiRequestError, ProtocolError } from '@/api/http'
import { listenRunEvents, parseRunEvent, readRunEvents } from '@/features/chat/run-events'

afterEach(() => {
  vi.restoreAllMocks()
})

const timestamp = '2026-01-01T00:00:00.000Z'
const conversation: Conversation = {
  id: 'conversation-1',
  title: 'Large history',
  createdAt: timestamp,
  updatedAt: timestamp,
}
const run: Run = {
  id: 'run-1',
  conversationId: conversation.id,
  status: 'running',
  createdAt: timestamp,
  updatedAt: timestamp,
}
const message: Message = {
  id: 'message-1',
  role: 'assistant',
  content: 'Hello',
  createdAt: timestamp,
  status: 'complete',
}

test('SSE decoding preserves event variants and snapshots with a newer current run or no run', () => {
  const envelope = {
    apiVersion: 1 as const,
    conversationId: conversation.id,
    runId: run.id,
    sequence: 3,
  }
  const toolSteps: ToolSteps = [
    {
      tool: 'read_file',
      path: 'src/config.ts',
      input: { startLine: 1, lineCount: 120 },
      status: 'completed',
      summary: '2 行',
      durationMs: 12,
    },
    {
      tool: 'edit_file',
      path: 'src/config.ts',
      status: 'completed',
      summary: '已写入文件',
      appliedDiff: '--- src/config.ts\n+++ src/config.ts\n@@ -2 +2 @@\n-old\n+new\n',
      durationMs: 24,
    },
  ]
  const process = [
    {
      kind: 'thinking' as const,
      id: 't-1',
      text: 'Step 1',
      startedAt: timestamp,
      durationMs: 400,
    },
    { kind: 'note' as const, id: 'n-1', text: '先读取配置文件。' },
    { kind: 'tool' as const, stepIndex: 0 },
    { kind: 'tool' as const, stepIndex: 1 },
  ]
  const events: RunEvent[] = [
    ...[run, { ...run, id: 'newer-run' }, null].map((current): RunEvent => ({
      ...envelope,
      type: 'snapshot',
      snapshot: {
        conversation,
        messages: [{ ...message, toolSteps, process }],
        run: current,
        sequence: 3,
      },
    })),
    { ...envelope, type: 'message.delta', messageId: message.id, delta: 'Hello' },
    { ...envelope, type: 'message.thinking_delta', messageId: message.id, delta: 'Step 1' },
    {
      ...envelope,
      type: 'message.thinking_delta',
      messageId: message.id,
      delta: 'Step 1',
      entryId: 't-1',
      startedAt: timestamp,
    },
    {
      ...envelope,
      type: 'message.process_note_delta',
      messageId: message.id,
      entryId: 'n-draft-1',
      delta: '先读取',
      startedAt: timestamp,
    },
    {
      ...envelope,
      type: 'message.process_note_delta',
      messageId: message.id,
      entryId: 'n-draft-1',
      delta: '配置文件。',
    },
    {
      ...envelope,
      type: 'message.process_note',
      messageId: message.id,
      entry: { kind: 'note', id: 'n-1', text: '先读取配置文件。' },
    },
    {
      ...envelope,
      type: 'message.completed',
      message: { ...message, thinking: 'Step 1', process },
    },
    {
      ...envelope,
      type: 'message.completed',
      message: { ...message, status: 'interrupted', finishReason: 'interrupted' },
    },
    { ...envelope, type: 'message.tools_updated', messageId: message.id, toolSteps },
    { ...envelope, type: 'run.updated', run: { ...run, thinkingLevel: 'high' } },
  ]
  for (const event of events) expect(parseRunEvent(JSON.stringify(event))).toEqual(event)
})

test('SSE decoding rejects malformed envelopes, payloads and mismatched identities', () => {
  const envelope = { apiVersion: 1, conversationId: conversation.id, runId: run.id, sequence: 3 }
  const snapshot = { conversation, messages: [], run, sequence: 3 }
  const delta = { ...envelope, type: 'message.delta', messageId: 'message-1', delta: 'Hello' }
  expect(() => parseRunEvent('invalid JSON')).toThrow(ProtocolError)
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
    {
      ...envelope,
      type: 'message.process_note_delta',
      messageId: message.id,
      delta: 'missing entryId',
    },
    {
      ...envelope,
      type: 'message.process_note_delta',
      messageId: message.id,
      entryId: 'n-draft-1',
    },
    {
      ...envelope,
      type: 'message.process_note',
      messageId: message.id,
      entry: { kind: 'note', id: 'n-1' },
    },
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
    expect(() => parseRunEvent(JSON.stringify(event))).toThrow(ProtocolError)
})

function controlledEvents(holdCancellation = false) {
  const cancelling = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  if (!holdCancellation) release.resolve()
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined
  let closed = false
  const body = new ReadableStream<Uint8Array>({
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
    send(...events: RunEvent[]) {
      streamController?.enqueue(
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
        streamController?.close()
      }
      release.resolve()
    },
  }
}

test('a newer active task snapshot finishes the old SSE stream', async () => {
  const stream = controlledEvents()
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(stream.response)
  const event: RunEvent = {
    apiVersion: 1,
    conversationId: conversation.id,
    runId: run.id,
    sequence: 4,
    type: 'snapshot',
    snapshot: { conversation, messages: [message], run: { ...run, id: 'run-2' }, sequence: 4 },
  }
  const received: RunEvent[] = []
  const result = readRunEvents(run.id, new AbortController().signal, (item) => received.push(item))
  stream.send(event)
  stream.close()
  expect(await result).toBe(true)
  expect(received).toEqual([event])
})

test(
  'aborted SSE listeners drop late frames and terminal completion after a new listener starts',
  { timeout: 5000 },
  async () => {
    const old = controlledEvents(true)
    const current = controlledEvents()
    const oldSignal = new AbortController()
    const currentSignal = new AbortController()
    try {
      const responses = [old.response, current.response]
      // Deliberately ignore AbortSignal: bytes and reader cleanup can settle after abort.
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
        const next = responses.shift()
        if (!next) throw new Error('Unexpected fetch call')
        return Promise.resolve(next)
      })
      const snapshot = { conversation, messages: [], run, sequence: 10 }
      const base = { apiVersion: 1 as const, conversationId: conversation.id, runId: run.id }
      const initial: RunEvent = { ...base, type: 'snapshot', snapshot, sequence: 10 }
      const delta: RunEvent = {
        ...base,
        type: 'message.delta',
        messageId: 'assistant-1',
        delta: 'new',
        sequence: 11,
      }
      const terminal: RunEvent = {
        ...base,
        type: 'run.updated',
        run: { ...run, status: 'completed' },
        sequence: 12,
      }
      const oldSeen: RunEvent[] = []
      const currentSeen: RunEvent[] = []
      const reconnects: string[] = []
      const errors: Error[] = []
      const oldReady = Promise.withResolvers<void>()
      const currentReady = Promise.withResolvers<void>()
      const currentDelta = Promise.withResolvers<void>()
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
      expect(oldSeen).toEqual([initial])
      expect(currentSeen).toEqual([initial, delta])
      expect(reconnects).toEqual([])
      expect(errors).toEqual([])
      current.send(terminal)
      await currentTask
      expect(currentSeen).toEqual([initial, delta, terminal])
      expect(reconnects).toEqual([])
    } finally {
      oldSignal.abort()
      currentSignal.abort()
      old.close()
      current.close()
    }
  },
)

test(
  'aborted SSE failures cannot report errors or change a newer listener',
  { timeout: 5000 },
  async () => {
    const lateResponse = Promise.withResolvers<Response>()
    const current = controlledEvents()
    const oldSignal = new AbortController()
    const currentSignal = new AbortController()
    try {
      let reads = 0
      vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        ++reads === 1 ? lateResponse.promise : Promise.resolve(current.response),
      )
      const reconnects: string[] = []
      const errors: Error[] = []
      const ready = Promise.withResolvers<void>()
      const oldTask = listenRunEvents(run.id, oldSignal.signal, {
        onEvent() {
          throw new Error('aborted listener delivered an event')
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
      expect(reconnects).toEqual([])
      expect(errors).toEqual([])
      expect(reads).toBe(2)
      currentSignal.abort()
      current.close()
      await currentTask
    } finally {
      oldSignal.abort()
      currentSignal.abort()
      current.close()
    }
  },
)

test('large SSE snapshots decode identically across network and UTF-8 boundaries', async () => {
  const snapshot = {
    conversation,
    messages: [1, 2].map((id): Message => ({
      id: `message-${id}`,
      role: 'assistant',
      content: '你'.repeat(600_000),
      createdAt: timestamp,
      status: 'complete',
    })),
    run,
    sequence: 10,
  }
  const base = { apiVersion: 1 as const, conversationId: conversation.id, runId: run.id }
  const events: RunEvent[] = [
    { ...base, type: 'snapshot', snapshot, sequence: 10 },
    { ...base, type: 'run.updated', run: { ...run, status: 'completed' }, sequence: 11 },
  ]
  const bytes = new TextEncoder().encode(
    events
      .map((event) => `id: ${event.sequence}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`)
      .join(''),
  )
  const mocked = vi.spyOn(globalThis, 'fetch')
  for (const size of [bytes.length, 65_536]) {
    mocked.mockImplementation(() =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (let offset = 0; offset < bytes.length; offset += size)
                controller.enqueue(bytes.subarray(offset, offset + size))
              controller.close()
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      ),
    )
    const received: RunEvent[] = []
    expect(
      await readRunEvents(run.id, new AbortController().signal, (event) => received.push(event)),
    ).toBe(true)
    expect(received).toEqual(events)
  }
})

test('HTTP responses use the decoder and reject malformed successful bodies', async () => {
  const responses = [
    Response.json(run),
    Response.json({ ...run, status: 'unknown' }),
    new Response('invalid JSON'),
    new Response(null, { status: 204 }),
  ]
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch call')
    return Promise.resolve(next)
  })
  expect(await cancelRun('run-1')).toEqual(run)
  await expect(cancelRun('run-1')).rejects.toThrow(ProtocolError)
  await expect(cancelRun('run-1')).rejects.toThrow(ProtocolError)
  expect(await deleteConversation('conversation-1')).toBeUndefined()
})

test('HTTP and SSE preserve structured errors and tolerate proxy error pages', async () => {
  const responses = [
    Response.json({ error: { code: 'shutting_down', message: '服务正在停止' } }, { status: 503 }),
    Response.json({ error: { code: 'unauthorized', message: '需要有效令牌' } }, { status: 401 }),
    new Response('<html>Bad Gateway</html>', { status: 502 }),
    Response.json({ error: { code: 42, message: 'untrusted shape' } }, { status: 502 }),
    Response.json({ error: { message: 'incomplete envelope' } }, { status: 502 }),
  ]
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch call')
    return Promise.resolve(next)
  })
  const shuttingDown = await getMeta().catch((error: unknown) => error)
  expect(shuttingDown).toBeInstanceOf(ApiRequestError)
  expect((shuttingDown as ApiRequestError).status).toBe(503)
  expect((shuttingDown as ApiRequestError).code).toBe('shutting_down')
  expect((shuttingDown as ApiRequestError).message).toBe('服务正在停止')

  const unauthorized = await readRunEvents(run.id, new AbortController().signal, () => {}).catch(
    (error: unknown) => error,
  )
  expect(unauthorized).toBeInstanceOf(ApiRequestError)
  expect((unauthorized as ApiRequestError).status).toBe(401)
  expect((unauthorized as ApiRequestError).code).toBe('unauthorized')
  expect((unauthorized as ApiRequestError).message).toBe('需要有效令牌')

  const gatewayError = await getMeta().catch((error: unknown) => error)
  expect(gatewayError).toBeInstanceOf(ApiRequestError)
  expect((gatewayError as ApiRequestError).status).toBe(502)
  expect((gatewayError as ApiRequestError).code).toBeUndefined()
  expect((gatewayError as ApiRequestError).message).not.toContain('<html>')
  for (let i = 0; i < 2; i++) {
    const error = await getMeta().catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(ApiRequestError)
    expect((error as ApiRequestError).code).toBeUndefined()
    expect((error as ApiRequestError).message).toBe('请求失败（502）')
  }
})
