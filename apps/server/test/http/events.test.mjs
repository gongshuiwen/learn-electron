import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { ChatService, Store } from '../../src/chat/index.ts'
import { createHttpServer } from '../../src/http/index.ts'
import {
  TOKEN,
  activityEvents,
  client,
  create,
  engine,
  events,
  fixture,
  settled,
  start,
} from '../helpers/server.mjs'

test('real HTTP/SSE streams snapshot, ordered deltas, final message and terminal run', async (t) => {
  const { request } = await fixture(t)
  const conversation = await create(request)
  const run = await start(request, conversation.id)
  const received = []
  const response = await request(`/runs/${run.id}/events`)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('x-accel-buffering'), 'no')
  for await (const event of events(response)) received.push(event)
  assert.equal(received[0].type, 'snapshot')
  assert.ok(received.some((event) => event.type === 'message.delta'))
  assert.equal(received.at(-1).type, 'run.updated')
  assert.equal(received.at(-1).run.status, 'completed')
  assert.equal(received.at(-2).type, 'message.completed')
  assert.equal(received.at(-1).sequence, received.at(-2).sequence + 1)
  for (let index = 1; index < received.length; index++)
    assert.ok(received[index].sequence > received[index - 1].sequence)
  const final = received.find((event) => event.type === 'message.completed')
  assert.equal(final.message.content, 'hello world')
  const snapshot = await (await request(`/conversations/${conversation.id}`)).json()
  assert.equal(snapshot.messages.length, 2)
  assert.equal(snapshot.messages[1].status, 'complete')
  assert.equal(snapshot.messages[1].content, 'hello world')
  const replay = []
  for await (const event of events(await request(`/runs/${run.id}/events`))) replay.push(event)
  assert.equal(replay.length, 1)
  assert.equal(replay[0].snapshot.run.status, 'completed')
})

test('an old run stream preserves the current conversation snapshot and then closes', async (t) => {
  const fake = engine({ interval: 5 })
  const originalRun = fake.run
  let calls = 0
  let release
  const pending = new Promise((done) => {
    release = done
  })
  fake.run = async (input) => {
    if (calls++ === 0) return originalRun(input)
    input.onDelta('new output')
    await pending
    input.signal.throwIfAborted()
    return { text: 'new output complete' }
  }
  const { request } = await fixture(t, { engine: fake })
  const conversation = await create(request)
  const old = await start(request, conversation.id)
  await settled(request, conversation.id)
  const current = await start(request, conversation.id, 'request-current')
  try {
    const snapshot = await (await request(`/conversations/${conversation.id}`)).json()
    assert.equal(snapshot.run.id, current.id)
    assert.equal(snapshot.run.status, 'running')
    const received = []
    for await (const event of events(await request(`/runs/${old.id}/events`))) received.push(event)
    assert.equal(received.length, 1)
    assert.equal(received[0].type, 'snapshot')
    assert.equal(received[0].runId, old.id)
    assert.equal(received[0].sequence, snapshot.sequence)
    assert.deepEqual(received[0].snapshot, snapshot)
  } finally {
    release()
  }
  assert.equal((await settled(request, conversation.id)).run.status, 'completed')
})

test(
  'disconnecting during asynchronous SSE preparation releases the subscription without cancelling generation',
  { timeout: 10_000 },
  async (t) => {
    const { request, engine: fake } = await fixture(t, { engine: engine({ interval: 10_000 }) })
    const conversation = await create(request)
    const run = await start(request, conversation.id)
    const info = await fake.meta()
    const preparing = Promise.withResolvers()
    const resume = Promise.withResolvers()
    const disconnected = Promise.withResolvers()
    const unsubscribed = Promise.withResolvers()
    fake.meta = () => {
      preparing.resolve()
      return resume.promise
    }
    const emit = ServerResponse.prototype.emit
    t.mock.method(ServerResponse.prototype, 'emit', function (event, ...args) {
      const result = emit.call(this, event, ...args)
      if (event === 'close') disconnected.resolve()
      return result
    })
    const subscribe = ChatService.prototype.subscribe
    t.mock.method(ChatService.prototype, 'subscribe', async function (...args) {
      const result = await subscribe.apply(this, args)
      return {
        ...result,
        unsubscribe() {
          result.unsubscribe()
          unsubscribed.resolve()
        },
      }
    })
    const controller = new AbortController()
    const response = request(`/runs/${run.id}/events`, { signal: controller.signal }).catch(
      (error) => error,
    )
    await preparing.promise
    controller.abort()
    await response
    await disconnected.promise
    resume.resolve(info)
    await unsubscribed.promise
    fake.meta = () => Promise.resolve(info)
    assert.equal(
      (await (await request(`/conversations/${conversation.id}`)).json()).run.status,
      'running',
    )
  },
)

test('disconnecting an SSE consumer does not cancel work; reconnect returns a coherent snapshot', async (t) => {
  const { request } = await fixture(t, { engine: engine({ interval: 70 }) })
  const conversation = await create(request)
  const run = await start(request, conversation.id)
  const response = await request(`/runs/${run.id}/events`)
  const reader = response.body.getReader()
  await reader.read()
  await reader.cancel()
  const snapshot = await settled(request, conversation.id)
  assert.equal(snapshot.run.status, 'completed')
  assert.equal(snapshot.messages[1].content, 'hello world')
  const reconnected = []
  for await (const event of events(await request(`/runs/${run.id}/events`))) reconnected.push(event)
  assert.equal(reconnected[0].snapshot.sequence, snapshot.sequence)
})

test('HTTP/SSE streams thinking deltas in sequence and persists thinking on snapshots', async (t) => {
  const fake = engine({ interval: 5 })
  fake.run = async (input) => {
    await delay(25, undefined, { signal: input.signal })
    input.onThinkingDelta?.('step 1 ')
    await delay(10, undefined, { signal: input.signal })
    input.onThinkingDelta?.('step 2')
    await delay(10, undefined, { signal: input.signal })
    input.onDelta('final reply')
    return { text: 'final reply', thinking: 'step 1 step 2' }
  }
  const { request } = await fixture(t, { engine: fake })
  const conversation = await create(request)
  const run = await start(request, conversation.id)
  const received = []
  for await (const event of events(await request(`/runs/${run.id}/events`))) received.push(event)
  const thinkingEvents = received.filter((event) => event.type === 'message.thinking_delta')
  assert.equal(thinkingEvents.map((event) => event.delta).join(''), 'step 1 step 2')
  const completed = received.find((event) => event.type === 'message.completed')
  assert.equal(completed.message.thinking, 'step 1 step 2')
  assert.equal(completed.message.content, 'final reply')
  const snapshot = await (await request(`/conversations/${conversation.id}`)).json()
  assert.equal(snapshot.messages[1].thinking, 'step 1 step 2')
})

test('HTTP/SSE streams structured thinking entries and process notes in causal order', async (t) => {
  const fake = engine({ interval: 5 })
  fake.run = async (input) => {
    await delay(20, undefined, { signal: input.signal })
    const startedAt = new Date().toISOString()
    input.onThinkingDelta?.('分析上下文', { entryId: 't-1', startedAt })
    input.onProcessNote?.({
      id: 'n-1',
      text: '正在准备最终答复。',
    })
    input.onDelta('结构化完成')
    return { text: '结构化完成', thinking: '分析上下文' }
  }
  const { request } = await fixture(t, { engine: fake })
  const conversation = await create(request)
  const run = await start(request, conversation.id)
  const received = []
  for await (const event of events(await request(`/runs/${run.id}/events`))) received.push(event)

  assert.ok(
    received.some(
      (event) =>
        event.type === 'message.thinking_delta' &&
        event.entryId === 't-1' &&
        typeof event.startedAt === 'string',
    ),
  )
  assert.ok(
    received.some(
      (event) =>
        event.type === 'message.process_note' &&
        event.entry.id === 'n-1' &&
        event.entry.text === '正在准备最终答复。',
    ),
  )
  const snapshot = await (await request(`/conversations/${conversation.id}`)).json()
  assert.deepEqual(
    snapshot.messages[1].process.map((entry) => entry.kind),
    ['thinking', 'note'],
  )
  assert.equal(typeof snapshot.messages[1].process[0].durationMs, 'number')
})

test('GET /conversations/events streams initial activity snapshot and transitions without delta chatter', async (t) => {
  const enterApproval = Promise.withResolvers()
  const approvalReady = Promise.withResolvers()
  const fake = engine({ interval: 5 })
  fake.meta = () =>
    Promise.resolve({
      engine: 'mock',
      model: { provider: 'test', id: 'deterministic' },
      capabilities: { tools: true, editFiles: true },
    })
  fake.run = async (input) => {
    input.onDelta('chunk-1 ')
    input.onDelta('chunk-2 ')
    await enterApproval.promise
    input.agent.onToolEvent({
      type: 'started',
      callId: 'call-1',
      tool: 'edit_file',
      path: 'src/app.ts',
    })
    const decisionPromise = input.agent.requestApproval(
      {
        callId: 'call-1',
        tool: 'edit_file',
        path: 'src/app.ts',
        preview: {
          diff: '--- src/app.ts\n+++ src/app.ts\n@@ -1 +1 @@\n-old\n+new\n',
        },
      },
      input.signal,
    )
    approvalReady.resolve()
    const decision = await decisionPromise
    input.signal.throwIfAborted()
    assert.equal(decision, true)
    input.agent.onToolEvent({
      type: 'finished',
      callId: 'call-1',
      tool: 'edit_file',
      path: 'src/app.ts',
      status: 'completed',
      summary: '已写入',
    })
    input.onDelta('done')
    return { text: 'chunk-1 chunk-2 done' }
  }

  const dataDir = await mkdtemp(join(tmpdir(), 'ashore-activity-data-'))
  const workspaceDir = await mkdtemp(join(tmpdir(), 'ashore-activity-ws-'))
  const store = new Store(join(dataDir, 'app.sqlite'))
  const chat = new ChatService(store, fake, undefined, dataDir)
  const http = createHttpServer({
    token: TOKEN,
    allowedOrigins: [],
    isClosing: () => false,
    chat,
    models: undefined,
    chatgpt: undefined,
  })
  const url = await http.listen({ port: 0, host: '127.0.0.1' })
  t.after(async () => {
    await http.close()
    await chat.close()
    store.close()
    await rm(dataDir, { recursive: true, force: true })
    await rm(workspaceDir, { recursive: true, force: true })
  })
  const request = client(url)
  const { project } = await chat.createProject(workspaceDir)
  const createRes = await request('/conversations', {
    method: 'POST',
    body: { projectId: project.id, executionMode: 'read_only' },
  })
  assert.equal(createRes.status, 201)
  const activeConversation = await createRes.json()
  const idleConversation = await create(request)
  const run = await start(request, activeConversation.id, 'req-activity-1')

  const controller = new AbortController()
  const streamResponse = await request('/conversations/events', { signal: controller.signal })
  assert.equal(streamResponse.headers.get('cache-control'), 'no-store')
  assert.equal(streamResponse.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(streamResponse.headers.get('x-accel-buffering'), 'no')

  const received = []
  const readerDone = (async () => {
    try {
      for await (const event of activityEvents(streamResponse)) {
        received.push(event)
      }
    } catch {
      // Aborted when test finishes.
    }
  })()

  const waitForCount = async (predicate) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (predicate()) return
      await delay(10)
    }
    throw new Error(`Timed out waiting for activity event. Received: ${JSON.stringify(received)}`)
  }

  try {
    await waitForCount(() => received.length >= 1)
    assert.equal(received[0].type, 'activity.snapshot')
    assert.equal(received[0].items.length, 1)
    assert.equal(received[0].items[0].conversationId, activeConversation.id)
    assert.equal(received[0].items[0].activity.status, 'running')
    assert.equal(received[0].items[0].activity.runId, run.id)

    const listedRunning = await (await request('/conversations')).json()
    assert.equal(
      listedRunning.find((item) => item.id === activeConversation.id)?.activity?.status,
      'running',
    )
    assert.equal(listedRunning.find((item) => item.id === idleConversation.id)?.activity, undefined)

    enterApproval.resolve()
    await approvalReady.promise
    await waitForCount(() =>
      received.some(
        (event) =>
          event.type === 'activity.updated' &&
          event.conversationId === activeConversation.id &&
          event.activity?.status === 'waiting_approval',
      ),
    )

    const approvalEvent = received.find(
      (event) => event.type === 'activity.updated' && event.activity?.status === 'waiting_approval',
    )
    assert.equal(approvalEvent.activity.tool, 'edit_file')
    assert.equal(approvalEvent.activity.summary, 'app.ts')

    // Metadata updates (pin/rename) must preserve overlaid live waiting_approval activity.
    const pinned = await (
      await request(`/conversations/${activeConversation.id}`, {
        method: 'PATCH',
        body: { pinned: true },
      })
    ).json()
    assert.equal(pinned.activity?.status, 'waiting_approval')
    assert.equal(pinned.activity?.tool, 'edit_file')

    const waitingSnapshot = await (await request(`/conversations/${activeConversation.id}`)).json()
    const approvalId = waitingSnapshot.messages
      .at(-1)
      .toolSteps.find((step) => step.status === 'waiting_approval').approval.id
    const approveRes = await request(`/runs/${run.id}/approval`, {
      method: 'POST',
      body: { approvalId, decision: 'approve' },
    })
    assert.equal(approveRes.status, 204)

    await waitForCount(() =>
      received.some(
        (event) =>
          event.type === 'activity.updated' &&
          event.conversationId === activeConversation.id &&
          event.activity?.status === 'completed',
      ),
    )
    await settled(request, activeConversation.id)

    const listedDone = await (await request('/conversations')).json()
    assert.equal(
      listedDone.find((item) => item.id === activeConversation.id)?.activity?.status,
      'completed',
    )

    // Ensure no duplicate delta chatter flooded the global stream.
    const updates = received.filter(
      (event) =>
        event.type === 'activity.updated' && event.conversationId === activeConversation.id,
    )
    assert.ok(updates.length <= 5, `Expected deduplicated transitions only, got ${updates.length}`)
  } finally {
    enterApproval.resolve()
    controller.abort()
    await readerDone
  }
})

test('cancelled runs omit Conversation.activity while failed runs persist failed activity', async (t) => {
  const hold = Promise.withResolvers()
  let attempt = 0
  const fake = engine({ interval: 5 })
  fake.run = async (input) => {
    attempt++
    if (attempt === 1) {
      await hold.promise.catch(() => {})
      input.signal.throwIfAborted()
      return { text: 'never' }
    }
    throw new Error('simulated failure')
  }

  const { request } = await fixture(t, { engine: fake })
  const cancelledConv = await create(request)
  const failedConv = await create(request)

  const cancelTarget = await start(request, cancelledConv.id, 'req-cancel-1')
  const cancelRes = await request(`/runs/${cancelTarget.id}/cancel`, { method: 'POST' })
  assert.equal(cancelRes.status, 200)
  hold.resolve()
  await settled(request, cancelledConv.id)

  await start(request, failedConv.id, 'req-fail-1')
  await settled(request, failedConv.id)

  const list = await (await request('/conversations')).json()
  assert.equal(list.find((item) => item.id === cancelledConv.id)?.activity, undefined)
  assert.equal(list.find((item) => item.id === failedConv.id)?.activity?.status, 'failed')
})
