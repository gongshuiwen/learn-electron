import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fauxAssistantMessage, fauxProvider, fauxText, fauxThinking } from '@earendil-works/pi-ai'
import { AgentSession, ModelRuntime, SettingsManager } from '@earendil-works/pi-coding-agent'
import { createPiEngine } from '../src/index.ts'

// Only replace the provider boundary. Sessions, event delivery, persistence and
// cancellation use the real SDK, without changing the production engine API.
async function fixture(t, responses) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ashore-pi-session-'))
  const provider = fauxProvider({ tokenSize: { min: 2, max: 2 }, tokensPerSecond: 200 })
  provider.setResponses(responses)
  const createRuntime = ModelRuntime.create
  t.mock.method(ModelRuntime, 'create', async function (options) {
    const runtime = await createRuntime.call(this, options)
    const register = runtime.registerNativeProvider.bind(runtime)
    t.mock.method(runtime, 'registerNativeProvider', () => register(provider.provider))
    return runtime
  })
  t.mock.method(globalThis, 'fetch', () => assert.fail('Pi adapter tests must remain offline'))

  const sessions = new Map()
  const subscribe = AgentSession.prototype.subscribe
  const dispose = AgentSession.prototype.dispose
  t.mock.method(AgentSession.prototype, 'subscribe', function (listener) {
    const state = sessions.get(this) ?? { subscriptions: 0, unsubscriptions: 0, disposals: 0 }
    state.subscriptions++
    sessions.set(this, state)
    const unsubscribe = subscribe.call(this, listener)
    return () => {
      state.unsubscriptions++
      unsubscribe()
    }
  })
  t.mock.method(AgentSession.prototype, 'dispose', function () {
    sessions.get(this).disposals++
    return dispose.call(this)
  })
  const engines = []
  t.after(async () => {
    await Promise.all(engines.map((engine) => engine.close()))
    assert.equal(dirname(resolve(dataDir)), resolve(tmpdir()))
    await rm(dataDir, { recursive: true, force: true })
  })
  async function create() {
    const model = provider.provider.getModels()[0]
    const target = {
      instanceId: 'faux',
      revision: 1,
      kind: 'endpoint',
      provider: 'faux',
      protocol: 'openai-chat',
      baseUrl: model.baseUrl,
      authentication: 'none',
      model: {
        id: model.id,
        name: model.name,
        contextWindow: model.contextWindow,
        maxOutputTokens: model.maxTokens,
      },
      compatibility: {},
    }
    const engine = await createPiEngine({
      dataDir,
      credentials: {
        credentials: () => Promise.resolve({ headers: {} }),
        failed: () => Promise.resolve(),
      },
    })
    engines.push(engine)
    return { ...engine, run: (input) => engine.run({ ...input, target }) }
  }
  function assertReleased() {
    assert.ok(sessions.size > 0, 'a real SDK session must have been used')
    for (const state of sessions.values()) {
      assert.equal(state.unsubscriptions, state.subscriptions)
      assert.ok(state.disposals >= 1, 'a completed or closed session must be disposed')
    }
  }
  return { create, assertReleased }
}

function input(overrides = {}) {
  return {
    conversationId: randomUUID(),
    message: 'First question',
    signal: new AbortController().signal,
    onDelta() {},
    ...overrides,
  }
}

function dialogue(context) {
  return context.messages
    .filter((message) => message.role !== 'system')
    .map(({ role, content }) => ({
      role,
      text:
        typeof content === 'string'
          ? content
          : content
              .filter((block) => block.type === 'text')
              .map((block) => block.text)
              .join(''),
    }))
}

test(
  'Pi separates streamed thinking from text and restores native context after engine recreation',
  { timeout: 10_000 },
  async (t) => {
    let continuation
    const { create, assertReleased } = await fixture(t, [
      fauxAssistantMessage([fauxThinking('private reasoning'), fauxText('First answer')]),
      (context) => {
        continuation = structuredClone(context)
        return fauxAssistantMessage('Second answer')
      },
    ])
    const first = await create()
    const conversationId = randomUUID()
    const deltas = []
    const thinkingDeltas = []
    assert.deepEqual(
      await first.run(
        input({
          conversationId,
          thinkingLevel: 'high',
          onDelta: (delta) => deltas.push(delta),
          onThinkingDelta: (delta) => thinkingDeltas.push(delta),
        }),
      ),
      { text: 'First answer', thinking: 'private reasoning' },
    )
    assert.ok(deltas.length > 1)
    assert.equal(deltas.join(''), 'First answer')
    assert.equal(thinkingDeltas.join(''), 'private reasoning')
    await first.close()

    const restored = await create()
    assert.deepEqual(
      await restored.run(
        input({
          conversationId,
          message: 'Second question',
          expectExistingContext: true,
        }),
      ),
      { text: 'Second answer' },
    )
    assert.deepEqual(dialogue(continuation), [
      { role: 'user', text: 'First question' },
      { role: 'assistant', text: 'First answer' },
      { role: 'user', text: 'Second question' },
    ])
    assertReleased()
  },
)

test(
  'Pi regenerates from the original native prompt and keeps the chosen branch after reopening',
  { timeout: 10_000 },
  async (t) => {
    const contexts = []
    const { create, assertReleased } = await fixture(
      t,
      ['Earlier answer', 'Old answer', 'Replacement', 'Second answer', 'Third answer'].map(
        (text) => (context) => {
          contexts.push(dialogue(context))
          return fauxAssistantMessage(text)
        },
      ),
    )
    const conversationId = randomUUID()
    const original = await create()
    const run = (engine, options) => engine.run(input({ conversationId, ...options }))
    await run(original, { message: 'Earlier question' })
    const message = 'First question'
    const rewind = { replyId: 'first-reply', message, createdAt: new Date().toISOString() }
    // A session saved before reply markers were introduced still has its native prompt.
    await run(original, { message })
    await original.close()

    const regenerated = await create()
    assert.deepEqual(
      await run(regenerated, {
        message,
        rewind,
        turn: { replyId: rewind.replyId, runId: 'replacement-run' },
      }),
      { text: 'Replacement' },
    )
    await regenerated.close()

    const continued = await create()
    const second = {
      replyId: 'second-reply',
      message: 'Second question',
      createdAt: new Date().toISOString(),
    }
    await run(continued, {
      message: second.message,
      turn: { replyId: second.replyId, runId: 'second-run' },
      rewind: { ...rewind, unlessRunId: 'replacement-run' },
    })
    // Simulate a replacement cancelled before the native engine started.
    await run(continued, {
      message: 'Third question',
      rewind: { ...second, unlessRunId: 'pending-run' },
    })

    const earlier = { role: 'user', text: 'Earlier question' }
    const originalContext = [
      earlier,
      { role: 'assistant', text: 'Earlier answer' },
      { role: 'user', text: message },
    ]
    const nextContext = [
      ...originalContext,
      { role: 'assistant', text: 'Replacement' },
      { role: 'user', text: second.message },
    ]
    assert.deepEqual(contexts, [
      [earlier],
      originalContext,
      originalContext,
      nextContext,
      [...nextContext, { role: 'user', text: 'Third question' }],
    ])
    assertReleased()
  },
)

test(
  'Pi accepts a successful recovery after context overflow and native compaction',
  { timeout: 10_000 },
  async (t) => {
    const settings = SettingsManager.inMemory
    t.mock.method(SettingsManager, 'inMemory', function (options) {
      // Retain a short tail so a tiny offline conversation can exercise real compaction.
      return settings.call(this, {
        ...options,
        compaction: { ...options.compaction, keepRecentTokens: 1 },
      })
    })
    const { create, assertReleased } = await fixture(t, [
      fauxAssistantMessage('First answer'),
      fauxAssistantMessage('', {
        stopReason: 'error',
        errorMessage: 'prompt is too long: 220000 tokens > 200000 maximum',
      }),
      fauxAssistantMessage('History summary'),
      fauxAssistantMessage('Turn prefix summary'),
      fauxAssistantMessage('Recovered answer'),
    ])
    const compactions = []
    const subscribe = AgentSession.prototype.subscribe
    t.mock.method(AgentSession.prototype, 'subscribe', function (listener) {
      return subscribe.call(this, (event) => {
        if (event.type === 'compaction_end') compactions.push(event)
        listener(event)
      })
    })
    const engine = await create()
    const conversationId = randomUUID()
    await engine.run(input({ conversationId }))
    const deltas = []
    assert.deepEqual(
      await engine.run(
        input({
          conversationId,
          message: 'Second question',
          expectExistingContext: true,
          onDelta: (delta) => deltas.push(delta),
        }),
      ),
      { text: 'Recovered answer' },
    )
    assert.equal(deltas.join(''), 'Recovered answer')
    assert.equal(compactions.length, 1)
    assert.equal(compactions[0].reason, 'overflow')
    assert.equal(compactions[0].aborted, false)
    assert.equal(compactions[0].willRetry, true)
    assert.ok(compactions[0].result)
    assertReleased()
  },
)

test(
  'Pi cancellation reaches the provider and releases the session',
  { timeout: 10_000 },
  async (t) => {
    let providerSignal
    const { create, assertReleased } = await fixture(t, [
      (_context, options) => {
        providerSignal = options.signal
        return fauxAssistantMessage('A response that must stop after the first chunk')
      },
      fauxAssistantMessage('A later request succeeds'),
    ])
    const engine = await create()
    const controller = new AbortController()
    const conversationId = randomUUID()
    const deltas = []
    await assert.rejects(
      engine.run(
        input({
          conversationId,
          signal: controller.signal,
          onDelta(delta) {
            deltas.push(delta)
            controller.abort()
          },
        }),
      ),
      { name: 'AbortError' },
    )
    assert.equal(providerSignal.aborted, true)
    assert.ok(deltas.length > 0)
    assert.ok(deltas.join('').length < 'A response that must stop after the first chunk'.length)
    await engine.deleteConversation(conversationId)
    assert.deepEqual(await engine.run(input()), { text: 'A later request succeeds' })
    assertReleased()
  },
)

for (const stopReason of ['error', 'aborted']) {
  test(
    `Pi rejects provider ${stopReason} events and releases the session`,
    { timeout: 10_000 },
    async (t) => {
      const { create, assertReleased } = await fixture(t, [
        fauxAssistantMessage('Partial output', {
          stopReason,
          errorMessage: 'private-provider-secret',
        }),
      ])
      const engine = await create()
      const deltas = []
      await assert.rejects(
        engine.run(input({ onDelta: (delta) => deltas.push(delta) })),
        (error) => {
          assert.match(error.message, /模型请求失败/)
          assert.ok(!error.message.includes('private-provider-secret'))
          return true
        },
      )
      assert.equal(deltas.join(''), 'Partial output')
      assertReleased()
    },
  )
}

test('Pi closes active work and refuses subsequent runs', { timeout: 10_000 }, async (t) => {
  const started = Promise.withResolvers()
  const { create, assertReleased } = await fixture(t, [
    (_context, options) => {
      started.resolve(options.signal)
      return new Promise((resolve) => {
        options.signal.addEventListener(
          'abort',
          () => resolve(fauxAssistantMessage('', { stopReason: 'aborted' })),
          { once: true },
        )
      })
    },
  ])
  const engine = await create()
  const rejected = assert.rejects(engine.run(input()), /模型请求失败/)
  const signal = await started.promise
  await engine.close()
  await rejected
  assert.equal(signal.aborted, true)
  await assert.rejects(engine.run(input()), /模型服务已关闭/)
  assertReleased()
})

test(
  'Pi workspace runs adapt exposed tools and system prompt to session execution mode',
  { timeout: 10_000 },
  async (t) => {
    const inspectContext = (context) => {
      const systemMessages = context.messages.filter((message) => message.role === 'system')
      const promptParts = systemMessages.flatMap(({ content, sections }) => [
        typeof content === 'string'
          ? content
          : content
              .filter((block) => block.type === 'text')
              .map((block) => block.text)
              .join(''),
        ...Object.values(sections ?? {}).filter((value) => typeof value === 'string'),
      ])
      const activeTools = new Map()
      for (const message of systemMessages) {
        for (const tool of message.toolsAdded ?? []) activeTools.set(tool.name, tool)
        for (const removed of message.toolsRemoved ?? []) activeTools.delete(removed.name)
      }
      return {
        systemPrompt: promptParts.join('\n'),
        tools: [...activeTools.keys()].sort(),
        toolSchemas: activeTools,
      }
    }
    const observed = []
    const { create, assertReleased } = await fixture(t, [
      (context) => {
        observed.push(inspectContext(context))
        return fauxAssistantMessage('Read-only reply')
      },
      (context) => {
        observed.push(inspectContext(context))
        return fauxAssistantMessage('Auto-edit reply')
      },
      (context) => {
        observed.push(inspectContext(context))
        return fauxAssistantMessage('Full-auto reply')
      },
    ])
    const engine = await create()
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'ashore-pi-workspace-'))
    t.after(async () => {
      assert.equal(dirname(resolve(workspaceRoot)), resolve(tmpdir()))
      await rm(workspaceRoot, { recursive: true, force: true })
    })
    const conversationId = randomUUID()
    const runWithMode = (executionMode) =>
      engine.run(
        input({
          conversationId,
          agent: {
            workspaceRoot,
            executionMode,
            onToolEvent() {},
            requestApproval: () => Promise.resolve(false),
          },
        }),
      )

    await runWithMode('read_only')
    await runWithMode('auto_edit')
    await runWithMode('full_auto')

    const readOnlyTools = ['find_files', 'list_files', 'read_file', 'search_text']
    assert.deepEqual(observed[0].tools, readOnlyTools)
    assert.match(observed[0].systemPrompt, /read-only mode/)

    if (process.platform === 'win32') {
      const fullTools = [
        'create_file',
        'delete_file',
        'edit_file',
        'find_files',
        'list_files',
        'read_file',
        'run_command',
        'search_text',
      ]
      assert.deepEqual(observed[1].tools, fullTools)
      assert.equal(
        observed[1].toolSchemas.get('run_command')?.parameters?.properties?.timeoutSeconds?.maximum,
        600,
      )
      assert.match(observed[1].systemPrompt, /file creation and edits apply automatically/)
      assert.deepEqual(observed[2].tools, fullTools)
      assert.match(observed[2].systemPrompt, /without per-step approval/)
    } else {
      assert.deepEqual(observed[1].tools, readOnlyTools)
      assert.deepEqual(observed[2].tools, readOnlyTools)
    }
    assertReleased()
  },
)

test(
  'Pi emits segmented thinking durations, Agent narration notes, and read-only tool input metadata',
  { timeout: 10_000 },
  async (t) => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'ashore-pi-process-'))
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(workspaceRoot, 'notes.txt'), 'line one\nfind-me-token\nline three\n')
    t.after(async () => {
      assert.equal(dirname(resolve(workspaceRoot)), resolve(tmpdir()))
      await rm(workspaceRoot, { recursive: true, force: true })
    })
    const { create, assertReleased } = await fixture(t, [
      fauxAssistantMessage(
        [
          fauxThinking('第一轮思考：先搜索关键字'),
          fauxText('先搜索工作区里的关键字定位文件。'),
          {
            type: 'toolCall',
            id: 'call-search-1',
            name: 'search_text',
            arguments: { query: 'find-me-token', include: '*.txt' },
          },
        ],
        { stopReason: 'toolUse' },
      ),
      fauxAssistantMessage([
        fauxThinking('第二轮思考：已定位到 notes.txt 第 2 行'),
        fauxText('已在 notes.txt 第 2 行找到目标内容。'),
      ]),
    ])
    const engine = await create()
    const trace = []
    const toolEvents = []
    let activityCount = 0
    const result = await engine.run(
      input({
        thinkingLevel: 'high',
        onActivity: () => {
          activityCount++
        },
        onThinkingDelta: (_delta, meta) => {
          assert.equal(typeof meta?.startedAt, 'string')
          if (meta && !trace.includes(`thinking-start:${meta.entryId}`))
            trace.push(`thinking-start:${meta.entryId}`)
        },
        onProcessNote: (note) => {
          trace.push(`note:${note.text}`)
        },
        agent: {
          workspaceRoot,
          executionMode: 'read_only',
          onToolEvent: (event) => {
            toolEvents.push(event)
            trace.push(`tool-${event.type}:${event.tool}`)
          },
        },
      }),
    )
    assert.equal(result.text, '已在 notes.txt 第 2 行找到目标内容。')
    assert.equal(
      result.thinking,
      '第一轮思考：先搜索关键字\n\n第二轮思考：已定位到 notes.txt 第 2 行',
    )
    assert.deepEqual(trace, [
      'thinking-start:t-1',
      'note:先搜索工作区里的关键字定位文件。',
      'tool-started:search_text',
      'tool-finished:search_text',
      'thinking-start:t-2',
    ])
    assert.deepEqual(toolEvents[0].input, { query: 'find-me-token', include: '*.txt' })
    assert.deepEqual(toolEvents[1].input, { query: 'find-me-token', include: '*.txt' })
    assert.ok(activityCount > 0)
    assertReleased()
  },
)
