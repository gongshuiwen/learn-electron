import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { ChatService, EngineRegistry, Store, ChatError } from '../../../src/chat/index.ts'

async function agentService(t, run, options) {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-agent-service-'))
  const workspace = join(directory, 'project')
  const profile = join(directory, 'profile')
  const store = new Store(':memory:')
  const engine = {
    meta: async () => ({
      engine: 'pi',
      model: { provider: 'test', id: 'fixture' },
      capabilities: { tools: true, editFiles: true, runCommands: true },
    }),
    run,
  }
  const service = new ChatService(store, engine, undefined, profile, options)
  t.after(async () => {
    await service.close()
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-agent-service-'))
    await rm(directory, { recursive: true, force: true })
  })
  await Promise.all([mkdir(workspace), mkdir(profile)])
  const {
    project: { id: projectId },
  } = await service.createProject(workspace)
  const { id } = await service.createConversation({ projectId })
  return { service, store, id }
}

test('Agent cancellation interrupts pending tool steps and the call limit stops execution', async (t) => {
  const { service, id } = await agentService(t, async ({ agent, signal, message }) => {
    const step = { tool: 'list_files', path: '.' }
    if (message === 'cancel') {
      agent.onToolEvent({ type: 'started', ...step })
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    } else {
      for (let index = 0; index < 201; index++) {
        agent.onToolEvent({ type: 'started', ...step })
        signal.throwIfAborted()
        agent.onToolEvent({ type: 'finished', ...step, status: 'completed', summary: '0 项' })
      }
    }
    signal.throwIfAborted()
    return { text: 'done' }
  })

  assert.deepEqual((await service.meta()).capabilities, {
    tools: true,
    editFiles: true,
    runCommands: true,
  })

  const run = await service.startRun(id, { message: 'cancel', requestId: 'cancel-step' })
  const closed = Promise.withResolvers()
  const updates = []
  const subscription = await service.subscribe(run.id, {
    event: (event) => updates.push(event),
    close: closed.resolve,
  })
  assert.equal(subscription.snapshot.snapshot.messages.at(-1).toolSteps[0].status, 'running')
  service.cancelRun(run.id)
  await closed.promise
  assert.equal(updates.at(-2).message.toolSteps[0].status, 'interrupted')
  assert.equal(updates.at(-1).run.status, 'cancelled')

  const limited = await service.startRun(id, { message: 'limit', requestId: 'limit-tools' })
  await setImmediate()
  assert.equal(service.getRun(limited.id).errorCode, 'agent_limit_exceeded')
  const snapshot = await service.getConversation(id)
  assert.equal(snapshot.run.status, 'failed')
  assert.equal(snapshot.messages.at(-1).toolSteps.length, 200)
  assert.ok(snapshot.messages.at(-1).toolSteps.every(({ status }) => status === 'completed'))
})

test('Agent idle watchdog pauses during approval and tool execution, refreshes on progress, and aborts when stalled', async (t) => {
  const step = { tool: 'delete_file', path: 'nested/old.txt' }
  const diff = '--- nested/old.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-hello\n'
  const wait = (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })
  const { service, id } = await agentService(
    t,
    async ({ agent, signal, message, onActivity }) => {
      if (message === 'continuous-progress') {
        for (let tick = 0; tick < 10; tick++) {
          await wait(35, signal)
          signal.throwIfAborted()
          onActivity?.()
        }
        return { text: 'progressed' }
      }
      agent.onToolEvent({ type: 'started', ...step })
      const approved = await agent.requestApproval(
        { ...step, preview: { diff, truncated: true, createDirs: ['nested'] } },
        signal,
      )
      if (approved) {
        if (message === 'long-tool') {
          await wait(340, signal)
          signal.throwIfAborted()
        }
        agent.onToolEvent({
          type: 'finished',
          ...step,
          status: 'completed',
          summary: '已创建文件',
          appliedDiff: diff,
          diffTruncated: true,
          createDirs: ['nested'],
        })
      }
      if (message === 'stall-after-finish' || message === 'stall-after-reject') {
        await wait(800, signal)
        signal.throwIfAborted()
      }
      return { text: 'created' }
    },
    { agentIdleTimeoutMs: 260 },
  )

  // Waiting for approval AND running a long tool both pause the idle watchdog.
  const run = await service.startRun(id, { message: 'long-tool', requestId: 'watchdog-long-tool' })
  const closed = Promise.withResolvers()
  const { snapshot } = await service.subscribe(run.id, { event() {}, close: closed.resolve })
  const pending = snapshot.snapshot.messages.at(-1).toolSteps[0]
  assert.equal(pending.status, 'waiting_approval')
  assert.equal(pending.diffTruncated, true)
  assert.deepEqual(pending.createDirs, ['nested'])

  await new Promise((resolve) => setTimeout(resolve, 340))
  assert.equal(service.getRun(run.id).status, 'running')
  service.decideApproval(run.id, { approvalId: pending.approval.id, decision: 'approve' })
  await closed.promise
  const completed = await service.getConversation(id)
  assert.equal(completed.run.status, 'completed')
  assert.equal(completed.messages.at(-1).toolSteps[0].diffTruncated, true)
  assert.deepEqual(completed.messages.at(-1).toolSteps[0].createDirs, ['nested'])

  // Continuous model activity refreshes the idle watchdog beyond the single-window timeout.
  const progressRun = await service.startRun(id, {
    message: 'continuous-progress',
    requestId: 'watchdog-progress',
  })
  const closedProgress = Promise.withResolvers()
  await service.subscribe(progressRun.id, { event() {}, close: closedProgress.resolve })
  await closedProgress.promise
  assert.equal(service.getRun(progressRun.id).status, 'completed')

  // Stalling with no activity after a tool finishes triggers agent_limit_exceeded.
  const stalledAfterFinish = await service.startRun(id, {
    message: 'stall-after-finish',
    requestId: 'watchdog-stall-finish',
  })
  const closedFinishStall = Promise.withResolvers()
  const subFinish = await service.subscribe(stalledAfterFinish.id, {
    event() {},
    close: closedFinishStall.resolve,
  })
  service.decideApproval(stalledAfterFinish.id, {
    approvalId: subFinish.snapshot.snapshot.messages.at(-1).toolSteps[0].approval.id,
    decision: 'approve',
  })
  await closedFinishStall.promise
  assert.equal(service.getRun(stalledAfterFinish.id).status, 'failed')
  assert.equal(service.getRun(stalledAfterFinish.id).errorCode, 'agent_limit_exceeded')

  // Stalling with no activity after rejecting a tool also resumes and triggers agent_limit_exceeded.
  const stalledAfterReject = await service.startRun(id, {
    message: 'stall-after-reject',
    requestId: 'watchdog-stall-reject',
  })
  const closedRejectStall = Promise.withResolvers()
  const subReject = await service.subscribe(stalledAfterReject.id, {
    event() {},
    close: closedRejectStall.resolve,
  })
  service.decideApproval(stalledAfterReject.id, {
    approvalId: subReject.snapshot.snapshot.messages.at(-1).toolSteps[0].approval.id,
    decision: 'reject',
  })
  await closedRejectStall.promise
  assert.equal(service.getRun(stalledAfterReject.id).status, 'failed')
  assert.equal(service.getRun(stalledAfterReject.id).errorCode, 'agent_limit_exceeded')
})

test('stopping an Agent clears its approval or records a write already in progress', async (t) => {
  const writing = Promise.withResolvers()
  const committed = Promise.withResolvers()
  const step = { tool: 'delete_file', path: 'config.txt' }
  const diff = '-old\n'
  const { service, store, id } = await agentService(t, async ({ agent, signal }) => {
    agent.onToolEvent({ type: 'started', ...step })
    if (await agent.requestApproval({ ...step, preview: { diff } }, signal)) {
      writing.resolve()
      await committed.promise
      agent.onToolEvent({
        type: 'finished',
        ...step,
        status: 'completed',
        summary: '已写入文件',
        appliedDiff: diff,
      })
    }
    signal.throwIfAborted()
    return { text: 'done' }
  })
  t.after(committed.resolve)
  const saveToolSteps = store.saveToolSteps.bind(store)
  t.mock.method(store, 'saveToolSteps', (id, steps) => {
    if (steps.at(-1).status === 'completed') throw new Error('Tool step write unavailable')
    return saveToolSteps(id, steps)
  })

  for (const approve of [false, true]) {
    const { id: runId } = await service.startRun(id, {
      message: 'modify config',
      requestId: 'stop-edit-' + approve,
    })
    const finished = Promise.withResolvers()
    const { snapshot } = await service.subscribe(runId, { event() {}, close: finished.resolve })
    const pending = snapshot.snapshot.messages.at(-1).toolSteps[0]
    assert.equal(pending.status, 'waiting_approval')
    const decision = { approvalId: pending.approval.id, decision: 'approve' }
    if (approve) {
      service.decideApproval(runId, decision)
      await writing.promise
      const applying = (await service.getConversation(id)).messages.at(-1).toolSteps[0]
      assert.equal(typeof applying.startedAt, 'string')
      assert.deepEqual(applying, { ...step, startedAt: applying.startedAt, status: 'applying' })
    }
    service.cancelRun(runId)
    assert.throws(() => service.decideApproval(runId, decision), {
      code: 'approval_unavailable',
    })
    if (approve) committed.resolve()
    await finished.promise
    const ended = await service.getConversation(id)
    assert.equal(ended.run.status, 'cancelled')
    const finalStep = ended.messages.at(-1).toolSteps[0]
    assert.equal(typeof finalStep.startedAt, 'string')
    if (approve) {
      assert.equal(typeof finalStep.durationMs, 'number')
      assert.deepEqual(finalStep, {
        ...step,
        startedAt: finalStep.startedAt,
        status: 'completed',
        summary: '已写入文件',
        appliedDiff: diff,
        durationMs: finalStep.durationMs,
      })
    } else {
      assert.deepEqual(finalStep, {
        ...step,
        startedAt: finalStep.startedAt,
        status: 'interrupted',
      })
    }
  }
})

function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-chat-service-'))
  const databasePath = join(directory, 'app.sqlite')
  const store = new Store(databasePath)
  const calls = []
  let closeCalls = 0
  const engine = {
    meta: () =>
      Promise.resolve({
        engine: 'mock',
        model: { provider: 'test', id: 'controlled' },
        capabilities: { tools: false },
      }),
    run(input) {
      const pending = new Promise((done, reject) => {
        const abort = () => reject(input.signal.reason)
        input.signal.addEventListener('abort', abort, { once: true })
        calls.push({
          input,
          finish(text) {
            input.signal.removeEventListener('abort', abort)
            done({ text })
          },
        })
      })
      input.onDelta('partial')
      return pending
    },
    close() {
      closeCalls++
      return Promise.resolve()
    },
  }
  const service = new ChatService(store, engine)
  t.after(async () => {
    try {
      await service.close()
    } finally {
      await engine.close()
      store.close()
      assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
      assert.ok(basename(directory).startsWith('ashore-chat-service-'))
      await rm(directory, { recursive: true, force: true })
    }
  })
  return { service, store, engine, calls, databasePath, engineCloseCalls: () => closeCalls }
}

test('a concurrent first run cannot bind a superseded model selection', async (t) => {
  const store = new Store(':memory:')
  const first = { instanceId: 'first', modelId: 'model-a' }
  const second = { instanceId: 'second', modelId: 'model-b' }
  const calls = []
  const engine = {
    run: async ({ target }) => {
      calls.push(target.instanceId)
      return { text: 'done' }
    },
    close: async () => {},
  }
  const models = {
    defaultSelection: () => first,
    statusFor: (selection, binding) => ({
      selection,
      target: binding ?? selection,
      model: { provider: (binding ?? selection).instanceId, id: (binding ?? selection).modelId },
      configured: true,
    }),
    resolve: (ref) => ({
      ...ref,
      kind: 'endpoint',
      revision: 1,
      provider: ref.instanceId,
      protocol: 'openai-chat',
      baseUrl: 'http://127.0.0.1:1',
      authentication: 'none',
      compatibility: {},
      model: { id: ref.modelId, name: ref.modelId, contextWindow: 32768, maxOutputTokens: 4096 },
    }),
  }
  const service = new ChatService(store, engine, models)
  t.after(async () => {
    await service.close()
    store.close()
  })
  const conversation = await service.createConversation({ selection: first })
  const rejected = assert.rejects(
    service.startRun(conversation.id, {
      message: 'first',
      requestId: 'race-request-1',
      expectedTarget: first,
    }),
    { code: 'connection_changed' },
  )
  const previousSnapshot = service.getConversation(conversation.id)
  const chosen = service.selectConversationModel(conversation.id, second)
  const snapshot = await previousSnapshot
  assert.deepEqual(snapshot.conversation.selection, first)
  assert.deepEqual(snapshot.model.target, first)
  await rejected
  await chosen
  assert.deepEqual(store.snapshot(conversation.id).conversation.selection, second)
  assert.equal(store.snapshot(conversation.id).conversation.binding, undefined)
  assert.equal(store.snapshot(conversation.id).messages.length, 0)
  assert.deepEqual(calls, [])
  for (const expectedTarget of [first, undefined]) {
    await assert.rejects(
      service.startRun(conversation.id, {
        message: 'stale client',
        requestId: 'race-request-stale',
        expectedTarget,
      }),
      { code: 'connection_changed' },
    )
  }
  const run = await service.startRun(conversation.id, {
    message: 'second',
    requestId: 'race-request-2',
    expectedTarget: second,
  })
  assert.deepEqual(run.target, second)
  assert.deepEqual(calls, ['second'])
  const replay = await service.startRun(conversation.id, {
    message: 'second',
    requestId: 'race-request-2',
    expectedTarget: first,
  })
  assert.equal(replay.id, run.id)
  assert.deepEqual(calls, ['second'])
})

test('chat runs without HTTP and isolates detached or failing observers', async (t) => {
  const { service, calls } = await fixture(t)
  const conversation = await service.createConversation()
  const request = { message: 'hello', requestId: 'service-request-1' }
  const run = await service.startRun(conversation.id, request)
  const detached = []
  const observerErrors = []
  const received = []
  const ended = deferred()
  let detachedClosed = false
  const first = await service.subscribe(run.id, {
    event: (event) => detached.push(event),
    close: () => {
      detachedClosed = true
    },
  })
  await service.subscribe(run.id, {
    event: () => {
      throw new Error('observer failed')
    },
    close: (error) => observerErrors.push(error),
  })
  const second = await service.subscribe(run.id, {
    event: (event) => received.push(event),
    close: ended.resolve,
  })
  assert.equal(second.active, true)
  assert.equal(second.snapshot.snapshot.messages[1].content, 'partial')
  first.unsubscribe()
  first.unsubscribe()
  calls[0].input.onDelta(' streamed')
  calls[0].finish('final response')
  assert.equal(await ended.promise, undefined)

  assert.deepEqual(detached, [])
  assert.equal(detachedClosed, false)
  assert.equal(observerErrors.length, 1)
  assert.ok(observerErrors[0] instanceof Error)
  assert.deepEqual(
    received.map((event) => event.type),
    ['message.delta', 'message.completed', 'run.updated'],
  )
  assert.equal(received.at(-1).sequence, received.at(-2).sequence + 1)
  const snapshot = await service.getConversation(conversation.id)
  assert.equal(snapshot.messages[1].content, 'final response')
  assert.equal(snapshot.run.status, 'completed')
  assert.equal((await service.startRun(conversation.id, request)).id, run.id)
  assert.equal(calls.length, 1)
  second.unsubscribe()
})

test('chat cancellation preserves partial text and closing drains work and deletion', async (t) => {
  const { service, store, engine, engineCloseCalls } = await fixture(t)
  const conversation = await service.createConversation()
  const run = await service.startRun(conversation.id, {
    message: 'cancel me',
    requestId: 'service-request-2',
  })
  const ended = deferred()
  await service.subscribe(run.id, { event: () => {}, close: ended.resolve })
  assert.equal(service.cancelRun(run.id).status, 'cancelling')
  assert.equal(await ended.promise, undefined)
  const cancelled = await service.getConversation(conversation.id)
  assert.equal(cancelled.run.status, 'cancelled')
  assert.equal(cancelled.messages[1].content, 'partial')
  assert.equal(cancelled.messages[1].status, 'interrupted')
  assert.throws(
    () => service.cancelRun('missing-run'),
    (error) => error instanceof ChatError && error.code === 'run_not_found' && !('status' in error),
  )

  await service.startRun(conversation.id, {
    message: 'interrupt me',
    requestId: 'service-request-3',
  })
  const discarded = await service.createConversation()
  const deletionGate = deferred()
  engine.deleteConversation = () => deletionGate.promise
  const deletion = service.deleteConversation(discarded.id)
  let closed = false
  const closing = service.close().then(() => {
    closed = true
  })
  try {
    await setImmediate()
    assert.equal(closed, false, 'close must wait before the owner can release its store and lease')
  } finally {
    deletionGate.resolve()
  }
  await Promise.all([deletion, closing])
  assert.throws(() => store.snapshot(discarded.id), { code: 'conversation_not_found' })
  assert.equal(store.snapshot(conversation.id).run.status, 'interrupted')
  assert.equal(engineCloseCalls(), 0)
  await assert.rejects(
    service.startRun(conversation.id, { message: 'too late', requestId: 'service-request-4' }),
    (error) => error instanceof ChatError && error.code === 'shutting_down',
  )
})

test('a run finishing during asynchronous snapshot preparation cannot leave an active SSE subscription', async (t) => {
  const { service, store, calls, engine } = await fixture(t)
  const conversation = await service.createConversation()
  const run = await service.startRun(conversation.id, {
    message: 'finish while subscribing',
    requestId: 'subscribe-preparation',
  })
  const meta = await engine.meta()
  const preparing = Promise.withResolvers()
  engine.meta = () => preparing.promise
  const readSnapshot = t.mock.method(store, 'snapshot')
  const subscription = service.subscribe(run.id, {
    event() {
      assert.fail('finished run must use the snapshot')
    },
    close() {},
  })
  const readsWhilePreparing = readSnapshot.mock.callCount()
  calls[0].finish('completed before subscription')
  await setImmediate()
  preparing.resolve(meta)
  const result = await subscription
  assert.equal(readsWhilePreparing, 0)
  assert.equal(readSnapshot.mock.callCount(), 1)
  assert.equal(result.active, false)
  assert.equal(result.snapshot.snapshot.run.status, 'completed')
  assert.equal(result.snapshot.snapshot.messages[1].content, 'completed before subscription')
  assert.deepEqual(result.snapshot.snapshot.model.model, meta.model)
  result.unsubscribe()
})

test('terminal write retries stay within their conversation and never rerun the model', async (t) => {
  const { service, store, calls, databasePath } = await fixture(t)
  const conversation = await service.createConversation()
  const request = { message: 'hello', requestId: 'retry-finalization' }
  const run = await service.startRun(conversation.id, request)
  const other = await service.createConversation()
  const otherRun = await service.startRun(other.id, {
    message: 'cancel during storage outage',
    requestId: 'outage-cancellation',
  })
  const ended = deferred()
  await service.subscribe(run.id, { event() {}, close: ended.resolve })
  const control = new DatabaseSync(databasePath)
  try {
    control.exec(`CREATE TRIGGER reject_finalize BEFORE UPDATE OF sequence ON conversations
      BEGIN SELECT RAISE(ABORT, 'injected write failure'); END;`)
    calls[0].finish('complete response')
    assert.ok((await ended.promise) instanceof Error)
    assert.equal(store.getRun(run.id).status, 'running')
    assert.equal((await service.meta()).configured, true)
    assert.equal(service.listConversations().length, 2)
    assert.equal((await service.getConversation(other.id)).run.id, otherRun.id)
    assert.equal(service.getRun(otherRun.id).status, 'running')
    await assert.rejects(service.getConversation(conversation.id), { code: 'storage_unavailable' })
    assert.throws(() => service.cancelRun(run.id), { code: 'storage_unavailable' })
    await assert.rejects(service.startRun(conversation.id, request), {
      code: 'storage_unavailable',
    })
    assert.throws(() => service.cancelRun(otherRun.id), /injected write failure/)
    assert.equal(calls[1].input.signal.aborted, true)
    await setImmediate()

    control.exec('DROP TRIGGER reject_finalize')
    assert.equal(service.cancelRun(run.id).status, 'completed')
    assert.equal(service.getRun(otherRun.id).status, 'cancelled')
    assert.equal(
      (await service.getConversation(conversation.id)).messages[1].content,
      'complete response',
    )
    assert.equal((await service.startRun(conversation.id, request)).id, run.id)
    assert.equal(calls.length, 2)

    const next = await service.startRun(conversation.id, {
      message: 'continue',
      requestId: 'after-finalization',
    })
    calls[2].finish('next response')
    await setImmediate()
    assert.equal(service.getRun(next.id).status, 'completed')
  } finally {
    control.exec('DROP TRIGGER IF EXISTS reject_finalize')
    control.close()
  }
})

test('supersedeRunId supersedes waiting approvals and active streams but guards applying steps', async (t) => {
  const applying = Promise.withResolvers()
  const releaseApply = Promise.withResolvers()
  const command = { program: 'C:\\Windows\\System32\\cmd.exe', args: ['/c', 'echo hi'] }
  const { service, id } = await agentService(t, async ({ agent, signal, message }) => {
    if (message === 'propose-cmd') {
      agent.onToolEvent({ type: 'started', tool: 'run_command', path: '.' })
      await agent.requestApproval({ tool: 'run_command', path: '.', preview: command }, signal)
      signal.throwIfAborted()
      return { text: 'unexpected' }
    }
    if (message === 'apply-cmd') {
      agent.onToolEvent({ type: 'started', tool: 'run_command', path: '.' })
      if (
        await agent.requestApproval({ tool: 'run_command', path: '.', preview: command }, signal)
      ) {
        applying.resolve()
        await releaseApply.promise
        agent.onToolEvent({
          type: 'finished',
          tool: 'run_command',
          path: '.',
          status: 'completed',
          summary: '退出码 0',
          command,
          output: 'line 1\n' + 'x'.repeat(20_000),
        })
      }
      signal.throwIfAborted()
      return { text: 'command finished' }
    }
    return { text: 'revised: ' + message }
  })
  t.after(releaseApply.resolve)

  const pendingRun = await service.startRun(id, {
    message: 'propose-cmd',
    requestId: 'sup-pending-1',
  })
  const firstSub = await service.subscribe(pendingRun.id, { event() {}, close() {} })
  firstSub.unsubscribe()
  assert.equal(firstSub.snapshot.snapshot.messages.at(-1).toolSteps[0].status, 'waiting_approval')

  // Stale supersedeRunId must not cancel a newer active run.
  await assert.rejects(
    service.startRun(id, {
      message: 'stale',
      requestId: 'sup-stale-1',
      supersedeRunId: 'not-the-active-run',
    }),
    { code: 'conversation_busy' },
  )

  // Matching supersedeRunId marks waiting_approval as superseded and starts the revised run.
  const revisedRun = await service.startRun(id, {
    message: 'change direction',
    requestId: 'sup-revised-1',
    supersedeRunId: pendingRun.id,
  })
  await setImmediate()
  const afterSupersede = await service.getConversation(id)
  assert.equal(service.getRun(pendingRun.id).status, 'cancelled')
  assert.equal(revisedRun.id, afterSupersede.run.id)
  assert.equal(afterSupersede.run.status, 'completed')
  const firstAssistant = afterSupersede.messages[1]
  assert.equal(firstAssistant.finishReason, 'steered')
  assert.equal(typeof firstAssistant.toolSteps[0].startedAt, 'string')
  assert.deepEqual(firstAssistant.toolSteps[0], {
    tool: 'run_command',
    path: '.',
    startedAt: firstAssistant.toolSteps[0].startedAt,
    status: 'superseded',
    command,
  })
  assert.equal(afterSupersede.messages.at(-1).content, 'revised: change direction')

  // Idempotent retry of the superseded submission returns the same revised run.
  const replay = await service.startRun(id, {
    message: 'change direction',
    requestId: 'sup-revised-1',
    supersedeRunId: pendingRun.id,
  })
  assert.equal(replay.id, revisedRun.id)

  // An in-flight applying step rejects supersedeRunId, then preserves command + capped output on completion.
  const applyingRun = await service.startRun(id, {
    message: 'apply-cmd',
    requestId: 'sup-apply-1',
  })
  const applyClosed = Promise.withResolvers()
  const applySub = await service.subscribe(applyingRun.id, {
    event() {},
    close: applyClosed.resolve,
  })
  const approvalId = applySub.snapshot.snapshot.messages.at(-1).toolSteps[0].approval.id
  service.decideApproval(applyingRun.id, { approvalId, decision: 'approve' })
  await applying.promise

  await assert.rejects(
    service.startRun(id, {
      message: 'do not interrupt applying',
      requestId: 'sup-apply-blocked',
      supersedeRunId: applyingRun.id,
    }),
    { code: 'conversation_busy' },
  )
  releaseApply.resolve()
  await applyClosed.promise
  const afterApply = await service.getConversation(id)
  const completedStep = afterApply.messages.at(-1).toolSteps[0]
  assert.equal(completedStep.status, 'completed')
  assert.deepEqual(completedStep.command, command)
  assert.ok(completedStep.output.startsWith('line 1\n'))
  assert.ok(Buffer.byteLength(completedStep.output, 'utf8') <= 16_384)
  assert.ok(completedStep.output.endsWith('[输出已截断]'))
})

test('supersedeRunId interrupts a streaming chat reply while keeping partial text', async (t) => {
  const { service, calls } = await fixture(t)
  const conversation = await service.createConversation()
  const firstRun = await service.startRun(conversation.id, {
    message: 'first question',
    requestId: 'stream-sup-1',
  })
  assert.equal(calls.length, 1)
  const secondRun = await service.startRun(conversation.id, {
    message: 'steer immediately',
    requestId: 'stream-sup-2',
    supersedeRunId: firstRun.id,
  })
  assert.equal(calls.length, 2)
  calls[1].finish('steered answer')
  await setImmediate()
  const snapshot = await service.getConversation(conversation.id)
  assert.equal(service.getRun(firstRun.id).status, 'cancelled')
  assert.equal(secondRun.id, snapshot.run.id)
  assert.equal(snapshot.messages[1].content, 'partial')
  assert.equal(snapshot.messages[1].finishReason, 'steered')
  assert.equal(snapshot.messages[3].content, 'steered answer')
})

test('project execution modes enforce boundaries and auto-approve policies', async (t) => {
  const diff = '--- a.txt\n+++ a.txt\n@@ -1 +1 @@\n-old\n+new\n'
  const commandPreview = { program: 'node.exe', args: ['-v'], via: 'exe' }
  const observedModes = []
  const { service, id } = await agentService(t, async ({ agent, signal, message }) => {
    observedModes.push(agent.executionMode)
    if (message === 'auto-edit-run') {
      agent.onToolEvent({ type: 'started', tool: 'edit_file', path: 'a.txt' })
      const editApproved = await agent.requestApproval(
        { tool: 'edit_file', path: 'a.txt', preview: { diff } },
        signal,
      )
      assert.equal(editApproved, true)
      agent.onToolEvent({
        type: 'finished',
        tool: 'edit_file',
        path: 'a.txt',
        status: 'completed',
        summary: '已写入文件',
        appliedDiff: diff,
      })

      agent.onToolEvent({ type: 'started', tool: 'create_file', path: 'b.txt' })
      const createApproved = await agent.requestApproval(
        { tool: 'create_file', path: 'b.txt', preview: { diff } },
        signal,
      )
      assert.equal(createApproved, true)
      agent.onToolEvent({
        type: 'finished',
        tool: 'create_file',
        path: 'b.txt',
        status: 'completed',
        summary: '已创建文件',
        appliedDiff: diff,
      })

      agent.onToolEvent({ type: 'started', tool: 'delete_file', path: 'old.txt' })
      const deleteApproved = await agent.requestApproval(
        { tool: 'delete_file', path: 'old.txt', preview: { diff } },
        signal,
      )
      assert.equal(deleteApproved, false)
      return { text: 'auto-edit-done' }
    }
    if (message === 'full-auto-run') {
      agent.onToolEvent({ type: 'started', tool: 'run_command', path: '.' })
      const cmdApproved = await agent.requestApproval(
        { tool: 'run_command', path: '.', preview: commandPreview },
        signal,
      )
      assert.equal(cmdApproved, true)
      agent.onToolEvent({
        type: 'finished',
        tool: 'run_command',
        path: '.',
        status: 'completed',
        summary: '退出码 0',
        command: commandPreview,
        output: 'v22.0.0',
      })
      return { text: 'full-auto-done' }
    }
    return { text: 'ok' }
  })

  // Ordinary conversations reject executionMode changes.
  const general = await service.createConversation()
  await assert.rejects(service.updateConversation(general.id, { executionMode: 'read_only' }), {
    code: 'execution_mode_unsupported',
  })
  await assert.rejects(
    service.startRun(general.id, {
      message: 'hi',
      requestId: 'general-mode-1',
      expectedExecutionMode: 'read_only',
    }),
    { code: 'execution_mode_unsupported' },
  )

  // Stale expectedExecutionMode fails with 409 execution_mode_changed.
  await assert.rejects(
    service.startRun(id, {
      message: 'mismatch',
      requestId: 'mode-mismatch-1',
      expectedExecutionMode: 'read_only',
    }),
    { code: 'execution_mode_changed' },
  )

  // 1) Default auto_edit skips edit_file/create_file approval while still pausing on delete_file.
  const autoEditRun = await service.startRun(id, {
    message: 'auto-edit-run',
    requestId: 'auto-edit-1',
    expectedExecutionMode: 'auto_edit',
  })
  assert.equal(autoEditRun.executionMode, 'auto_edit')
  const autoEditClosed = Promise.withResolvers()
  const autoEditSub = await service.subscribe(autoEditRun.id, {
    event() {},
    close: autoEditClosed.resolve,
  })
  const autoSteps = autoEditSub.snapshot.snapshot.messages.at(-1).toolSteps
  assert.equal(autoSteps[0].status, 'completed')
  assert.equal(autoSteps[0].appliedDiff, diff)
  assert.equal(autoSteps[1].status, 'completed')
  assert.equal(autoSteps[1].appliedDiff, diff)
  assert.equal(autoSteps[2].tool, 'delete_file')
  assert.equal(autoSteps[2].status, 'waiting_approval')

  // Updating executionMode while a run is active must fail with conversation_busy.
  await assert.rejects(service.updateConversation(id, { executionMode: 'read_only' }), {
    code: 'conversation_busy',
  })
  service.decideApproval(autoEditRun.id, {
    approvalId: autoSteps[2].approval.id,
    decision: 'reject',
  })
  await autoEditClosed.promise

  // 2) full_auto executes run_command without pausing for approval.
  await service.updateConversation(id, { executionMode: 'full_auto' })
  const fullAutoRun = await service.startRun(id, {
    message: 'full-auto-run',
    requestId: 'full-auto-1',
    expectedExecutionMode: 'full_auto',
  })
  const fullAutoClosed = Promise.withResolvers()
  const fullSub = await service.subscribe(fullAutoRun.id, {
    event() {},
    close: fullAutoClosed.resolve,
  })
  if (fullSub.active) await fullAutoClosed.promise
  const fullSnapshot = await service.getConversation(id)
  assert.equal(fullSnapshot.run.status, 'completed')
  assert.equal(fullSnapshot.run.executionMode, 'full_auto')
  assert.equal(fullSnapshot.messages.at(-1).toolSteps[0].status, 'completed')
  assert.equal(fullSnapshot.messages.at(-1).toolSteps[0].output, 'v22.0.0')
  assert.deepEqual(observedModes, ['auto_edit', 'full_auto'])
})

test('Agent records interleaved process timeline and excludes approval wait from tool durationMs', async (t) => {
  const step = { tool: 'delete_file', path: 'src/app.ts' }
  const diff = '--- src/app.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n'
  const { service, id } = await agentService(
    t,
    async ({ agent, signal, onThinkingDelta, onProcessNote }) => {
      const t1Start = new Date().toISOString()
      onThinkingDelta?.('先定位目标文件', { entryId: 't-1', startedAt: t1Start })
      onProcessNote?.({
        id: 'n-1',
        text: '先读取 `src/app.ts`，确认后再修改。',
      })
      agent.onToolEvent({
        type: 'started',
        tool: 'read_file',
        path: 'src/app.ts',
        input: { startLine: 1, lineCount: 40 },
      })
      agent.onToolEvent({
        type: 'finished',
        tool: 'read_file',
        path: 'src/app.ts',
        input: { startLine: 1, lineCount: 40 },
        status: 'completed',
        summary: '12 行',
      })
      const t2Start = new Date().toISOString()
      onThinkingDelta?.('准备修改该文件', { entryId: 't-2', startedAt: t2Start })
      agent.onToolEvent({ type: 'started', ...step })
      const approved = await agent.requestApproval({ ...step, preview: { diff } }, signal)
      assert.equal(approved, true)
      agent.onToolEvent({
        type: 'finished',
        ...step,
        status: 'completed',
        summary: '已写入文件',
        appliedDiff: diff,
      })
      return { text: '修改完成', thinking: '先定位目标文件\n\n准备修改该文件' }
    },
  )

  const run = await service.startRun(id, { message: '修改 app.ts', requestId: 'timeline-run-1' })
  const closed = Promise.withResolvers()
  const received = []
  const sub = await service.subscribe(run.id, {
    event: (event) => received.push(event),
    close: closed.resolve,
  })
  const pendingStep =
    sub.snapshot.snapshot.messages.at(-1).toolSteps?.at(-1) ??
    received
      .find((event) => event.type === 'message.tools_updated' && event.toolSteps.at(-1)?.approval)
      ?.toolSteps?.at(-1)
  assert.ok(pendingStep?.approval?.id)
  // Wait 180ms while awaiting approval; this wait must not be counted into edit_file durationMs.
  await new Promise((resolve) => setTimeout(resolve, 180))
  service.decideApproval(run.id, { approvalId: pendingStep.approval.id, decision: 'approve' })
  await closed.promise

  const snapshot = await service.getConversation(id)
  const assistant = snapshot.messages.at(-1)
  assert.equal(assistant.content, '修改完成')
  assert.deepEqual(
    assistant.process.map((entry) =>
      entry.kind === 'tool' ? `${entry.kind}:${entry.stepIndex}` : `${entry.kind}:${entry.id}`,
    ),
    ['thinking:t-1', 'note:n-1', 'tool:0', 'thinking:t-2', 'tool:1'],
  )
  assert.equal(typeof assistant.process[0].durationMs, 'number')
  assert.equal(typeof assistant.process[3].durationMs, 'number')
  assert.deepEqual(assistant.toolSteps[0].input, { startLine: 1, lineCount: 40 })
  assert.equal(typeof assistant.toolSteps[0].durationMs, 'number')
  assert.ok(
    assistant.toolSteps[1].durationMs < 150,
    `expected approval wait to be excluded, got ${assistant.toolSteps[1].durationMs}ms`,
  )
})

test('deleteProject cascades conversations, guards concurrency, retries partial failures, and preserves disk files', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-delete-project-'))
  const workspace = join(directory, 'repo')
  const secondWorkspace = join(directory, 'vanished')
  const profile = join(directory, 'profile')
  const markerFile = join(workspace, 'README.md')
  const store = new Store(':memory:')
  const runGates = new Map()
  const deletedContexts = []
  let deleteImpl = async (conversationId) => {
    deletedContexts.push(conversationId)
  }
  const engine = {
    meta: async () => ({
      engine: 'pi',
      model: { provider: 'test', id: 'fixture' },
      capabilities: { tools: true, editFiles: true, runCommands: true },
    }),
    run: async ({ conversationId, signal }) => {
      const gate = runGates.get(conversationId)
      if (gate) {
        await Promise.race([
          gate.promise,
          new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })),
        ])
        signal.throwIfAborted()
      }
      return { text: 'ok' }
    },
    deleteConversation: (conversationId) => deleteImpl(conversationId),
  }
  const service = new ChatService(store, engine, undefined, profile)
  t.after(async () => {
    await service.close()
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-delete-project-'))
    await rm(directory, { recursive: true, force: true })
  })
  await Promise.all([mkdir(workspace), mkdir(secondWorkspace), mkdir(profile)])
  await writeFile(markerFile, 'keep-me\n')

  const { project } = await service.createProject(workspace, '核心仓库')
  const firstRun = await service.startConversationRun({
    message: '第一条项目会话',
    requestId: 'del-proj-req-1',
    draftId: 'del-proj-draft-1',
    projectId: project.id,
  })
  await setImmediate()
  const conv1 = firstRun.conversationId
  const conv2 = (await service.createConversation({ projectId: project.id })).id

  // Active run in any conversation under the project rejects deletion with 409 project_busy.
  const activeGate = Promise.withResolvers()
  runGates.set(conv2, activeGate)
  const activeRun = await service.startRun(conv2, {
    message: '进行中的任务',
    requestId: 'del-proj-req-2',
  })
  await assert.rejects(
    service.deleteProject(project.id),
    (error) => error instanceof ChatError && error.code === 'project_busy',
  )
  activeGate.resolve()
  await setImmediate()
  assert.equal(service.getRun(activeRun.id).status, 'completed')

  // Partial failure: failing on conv2 leaves conv1 cleanly deleted and conv2 + project intact for retry.
  let failSecond = true
  deleteImpl = async (conversationId) => {
    deletedContexts.push(conversationId)
    if (failSecond && conversationId === conv2) {
      failSecond = false
      throw new Error('simulated disk busy')
    }
  }
  await assert.rejects(service.deleteProject(project.id), /simulated disk busy/)
  assert.deepEqual(deletedContexts, [conv1, conv2])
  assert.throws(() => store.snapshot(conv1), { code: 'conversation_not_found' })
  assert.throws(() => service.getDraftRun('del-proj-draft-1'), { code: 'conversation_deleted' })
  assert.equal(store.snapshot(conv2).conversation.id, conv2)
  assert.deepEqual(
    service.listProjects().map((item) => item.id),
    [project.id],
  )

  // Concurrent operations are blocked with project_busy / conversation_busy during retry, and close() waits.
  const deleteGate = Promise.withResolvers()
  deleteImpl = async (conversationId) => {
    deletedContexts.push(conversationId)
    await deleteGate.promise
  }
  const retrying = service.deleteProject(project.id)
  assert.equal(service.isBusy(), true)
  await assert.rejects(
    service.deleteProject(project.id),
    (error) => error instanceof ChatError && error.code === 'project_busy',
  )
  await assert.rejects(
    service.createConversation({ projectId: project.id }),
    (error) => error instanceof ChatError && error.code === 'project_busy',
  )
  await assert.rejects(
    service.startConversationRun({
      message: '并发新建',
      requestId: 'del-proj-req-3',
      projectId: project.id,
    }),
    (error) => error instanceof ChatError && error.code === 'project_busy',
  )
  await assert.rejects(
    service.updateProject(project.id, { name: '冲突更新' }),
    (error) => error instanceof ChatError && error.code === 'project_busy',
  )
  await assert.rejects(
    service.createProject(workspace, '冲突重加'),
    (error) => error instanceof ChatError && error.code === 'project_busy',
  )
  await assert.rejects(
    service.updateConversation(conv2, { title: '并发改标题' }),
    (error) => error instanceof ChatError && error.code === 'conversation_busy',
  )
  deleteGate.resolve()
  await retrying

  assert.equal(service.isBusy(), false)
  assert.deepEqual(service.listProjects(), [])
  assert.throws(() => store.snapshot(conv2), { code: 'conversation_not_found' })
  // Local workspace files on disk are never touched.
  assert.equal(await readFile(markerFile, 'utf8'), 'keep-me\n')

  // Removing a project whose local folder was already removed on disk still succeeds, and close() waits for in-flight project deletion.
  const { project: vanished } = await service.createProject(secondWorkspace, '外部已删目录')
  const vanishedConv = (await service.createConversation({ projectId: vanished.id })).id
  await rm(secondWorkspace, { recursive: true, force: true })
  const closeGate = Promise.withResolvers()
  deleteImpl = async (conversationId) => {
    deletedContexts.push(conversationId)
    await closeGate.promise
  }
  const removingVanished = service.deleteProject(vanished.id)
  let closed = false
  const closing = service.close().then(() => {
    closed = true
  })
  try {
    await setImmediate()
    assert.equal(closed, false, 'close must wait for in-flight project deletion')
  } finally {
    closeGate.resolve()
  }
  await Promise.all([removingVanished, closing])
  assert.throws(() => store.snapshot(vanishedConv), { code: 'conversation_not_found' })
  assert.deepEqual(store.listProjects(), [])
})

test('project default executionMode validates capabilities, inherits into new conversations, and clamps safely on read-only platforms', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-proj-mode-'))
  const workspace = join(directory, 'repo')
  const profile = join(directory, 'profile')
  const store = new Store(':memory:')
  let capabilities = { tools: true, editFiles: true, runCommands: true }
  const engine = {
    meta: async () => ({
      engine: 'pi',
      model: { provider: 'test', id: 'fixture' },
      capabilities,
    }),
    run: async () => ({ text: 'ok' }),
  }
  const service = new ChatService(store, engine, undefined, profile)
  t.after(async () => {
    await service.close()
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-proj-mode-'))
    await rm(directory, { recursive: true, force: true })
  })
  await Promise.all([mkdir(workspace), mkdir(profile)])

  const { project } = await service.createProject(workspace, '权限项目')
  // Existing conversation stays on platform default even after project default changes later.
  const existingConv = await service.createConversation({ projectId: project.id })
  assert.equal(existingConv.agent.executionMode, 'auto_edit')

  const updated = await service.updateProject(project.id, { executionMode: 'read_only' })
  assert.equal(updated.executionMode, 'read_only')
  assert.equal(store.getConversation(existingConv.id).agent.executionMode, 'auto_edit')

  // Omitting executionMode inherits project default for both createConversation and startConversationRun.
  const inheritedConv = await service.createConversation({ projectId: project.id })
  assert.equal(inheritedConv.agent.executionMode, 'read_only')

  const inheritedRun = await service.startConversationRun({
    message: '继承项目默认权限',
    requestId: 'proj-mode-inherit-1',
    projectId: project.id,
  })
  await setImmediate()
  assert.equal(inheritedRun.executionMode, 'read_only')

  // Explicit override takes precedence over project default; mismatched expectedExecutionMode returns 409.
  const overriddenConv = await service.createConversation({
    projectId: project.id,
    executionMode: 'auto_edit',
  })
  assert.equal(overriddenConv.agent.executionMode, 'auto_edit')

  await assert.rejects(
    service.startConversationRun({
      message: '权限冲突',
      requestId: 'proj-mode-mismatch',
      projectId: project.id,
      expectedExecutionMode: 'auto_edit',
    }),
    (error) => error instanceof ChatError && error.code === 'execution_mode_changed',
  )

  // Save full_auto while supported, then simulate reopening on a read-only platform.
  await service.updateProject(project.id, { executionMode: 'full_auto' })
  capabilities = { tools: true, editFiles: false, runCommands: false }
  await assert.rejects(
    service.updateProject(project.id, { executionMode: 'auto_edit' }),
    (error) => error instanceof ChatError && error.code === 'execution_mode_unsupported',
  )
  const clampedConv = await service.createConversation({ projectId: project.id })
  assert.equal(clampedConv.agent.executionMode, 'read_only')

  // Resetting to null is always allowed regardless of platform capability.
  const reset = await service.updateProject(project.id, { executionMode: null })
  assert.equal(reset.executionMode, undefined)
})

test('RunExecutor tracks concurrent tool steps by callId, keeps watchdog paused until all settle, and interrupts all running steps on cancel', async (t) => {
  const wait = (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })

  let midSnapshot
  const { service, id } = await agentService(
    t,
    async ({ agent, signal, message }) => {
      if (message === 'parallel-out-of-order') {
        agent.onToolEvent({
          type: 'started',
          callId: 'c1',
          tool: 'read_file',
          path: 'src/a.ts',
          input: { startLine: 1, lineCount: 40 },
        })
        agent.onToolEvent({
          type: 'started',
          callId: 'c2',
          tool: 'search_text',
          path: 'src',
          input: { query: 'needle' },
        })
        await wait(30, signal)
        signal.throwIfAborted()
        // c2 finishes first while c1 remains running longer than the 240ms idle watchdog window.
        agent.onToolEvent({
          type: 'finished',
          callId: 'c2',
          tool: 'search_text',
          path: 'src',
          status: 'completed',
          summary: '2 处匹配',
        })
        midSnapshot = await service.getConversation(id)
        await wait(310, signal)
        signal.throwIfAborted()
        agent.onToolEvent({
          type: 'finished',
          callId: 'c1',
          tool: 'read_file',
          path: 'src/a.ts',
          status: 'completed',
          summary: '40 行',
        })
        return { text: 'parallel-done' }
      }
      agent.onToolEvent({ type: 'started', callId: 'x1', tool: 'read_file', path: 'src/one.ts' })
      agent.onToolEvent({ type: 'started', callId: 'x2', tool: 'read_file', path: 'src/two.ts' })
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      signal.throwIfAborted()
      return { text: 'unreachable' }
    },
    { agentIdleTimeoutMs: 240 },
  )

  const parallelRun = await service.startRun(id, {
    message: 'parallel-out-of-order',
    requestId: 'parallel-run-1',
  })
  const parallelClosed = Promise.withResolvers()
  await service.subscribe(parallelRun.id, { event() {}, close: parallelClosed.resolve })
  await parallelClosed.promise

  // After c2 completed early, c1 stayed running in slot 0 and c2 updated slot 1 in place.
  const midSteps = midSnapshot.messages.at(-1).toolSteps
  assert.equal(midSteps.length, 2)
  assert.equal(midSteps[0].path, 'src/a.ts')
  assert.equal(midSteps[0].status, 'running')
  assert.equal(midSteps[1].tool, 'search_text')
  assert.equal(midSteps[1].status, 'completed')
  assert.equal(midSteps[1].summary, '2 处匹配')

  // Watchdog stayed paused while c1 was still running; run succeeded with distinct startedAt & durations.
  const completed = await service.getConversation(id)
  assert.equal(completed.run.status, 'completed')
  const finalSteps = completed.messages.at(-1).toolSteps
  assert.equal(finalSteps.length, 2)
  assert.equal(finalSteps[0].status, 'completed')
  assert.equal(finalSteps[0].summary, '40 行')
  assert.deepEqual(finalSteps[0].input, { startLine: 1, lineCount: 40 })
  assert.equal(typeof finalSteps[0].startedAt, 'string')
  assert.equal(typeof finalSteps[1].startedAt, 'string')
  assert.ok(finalSteps[0].durationMs >= 250)
  assert.ok(finalSteps[1].durationMs < finalSteps[0].durationMs)

  // Cancelling while multiple steps are running interrupts every in-flight step.
  const cancelRun = await service.startRun(id, {
    message: 'parallel-cancel',
    requestId: 'parallel-cancel-1',
  })
  const cancelClosed = Promise.withResolvers()
  await service.subscribe(cancelRun.id, { event() {}, close: cancelClosed.resolve })
  service.cancelRun(cancelRun.id)
  await cancelClosed.promise

  const cancelled = await service.getConversation(id)
  assert.equal(cancelled.run.status, 'cancelled')
  assert.deepEqual(
    cancelled.messages.at(-1).toolSteps.map(({ path, status }) => ({ path, status })),
    [
      { path: 'src/one.ts', status: 'interrupted' },
      { path: 'src/two.ts', status: 'interrupted' },
    ],
  )
})

test('RunExecutor supports concurrent pending approvals, out-of-order decisions, cancel, and supersede', async (t) => {
  const diffA = '--- a.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n'
  const diffB = '--- b.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-b\n'
  const { service, id } = await agentService(
    t,
    async ({ agent, signal, message }) => {
      if (message === 'parallel-approvals') {
        agent.onToolEvent({ type: 'started', callId: 'ap-1', tool: 'delete_file', path: 'a.txt' })
        agent.onToolEvent({ type: 'started', callId: 'ap-2', tool: 'delete_file', path: 'b.txt' })
        const [approvedA, approvedB] = await Promise.all([
          agent.requestApproval(
            { callId: 'ap-1', tool: 'delete_file', path: 'a.txt', preview: { diff: diffA } },
            signal,
          ),
          agent.requestApproval(
            { callId: 'ap-2', tool: 'delete_file', path: 'b.txt', preview: { diff: diffB } },
            signal,
          ),
        ])
        assert.equal(approvedA, true)
        assert.equal(approvedB, false)
        agent.onToolEvent({
          type: 'finished',
          callId: 'ap-1',
          tool: 'delete_file',
          path: 'a.txt',
          status: 'completed',
          summary: '已删除文件',
          appliedDiff: diffA,
        })
        return { text: 'both-resolved' }
      }
      if (message === 'parallel-cancel' || message === 'parallel-supersede') {
        agent.onToolEvent({ type: 'started', callId: 'p-1', tool: 'delete_file', path: 'a.txt' })
        agent.onToolEvent({ type: 'started', callId: 'p-2', tool: 'delete_file', path: 'b.txt' })
        await Promise.all([
          agent.requestApproval(
            { callId: 'p-1', tool: 'delete_file', path: 'a.txt', preview: { diff: diffA } },
            signal,
          ),
          agent.requestApproval(
            { callId: 'p-2', tool: 'delete_file', path: 'b.txt', preview: { diff: diffB } },
            signal,
          ),
        ])
        signal.throwIfAborted()
        return { text: 'unreachable' }
      }
      return { text: 'steered: ' + message }
    },
    { agentIdleTimeoutMs: 200 },
  )

  // 1) Out-of-order approval decisions keep the remaining approval active and watchdog paused.
  const run = await service.startRun(id, {
    message: 'parallel-approvals',
    requestId: 'concurrent-approval-1',
  })
  const closed = Promise.withResolvers()
  const sub = await service.subscribe(run.id, { event() {}, close: closed.resolve })
  const pendingSteps = sub.snapshot.snapshot.messages.at(-1).toolSteps
  assert.equal(pendingSteps.length, 2)
  assert.equal(pendingSteps[0].status, 'waiting_approval')
  assert.equal(pendingSteps[1].status, 'waiting_approval')
  assert.notEqual(pendingSteps[0].approval.id, pendingSteps[1].approval.id)

  await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  assert.equal(service.getRun(run.id).status, 'running')

  // Reject second approval first; first must remain pending and watchdog must stay paused.
  service.decideApproval(run.id, { approvalId: pendingSteps[1].approval.id, decision: 'reject' })
  assert.throws(
    () =>
      service.decideApproval(run.id, {
        approvalId: pendingSteps[1].approval.id,
        decision: 'reject',
      }),
    { code: 'approval_unavailable' },
  )
  const mid = await service.getConversation(id)
  assert.equal(mid.messages.at(-1).toolSteps[0].status, 'waiting_approval')
  assert.equal(mid.messages.at(-1).toolSteps[0].approval.id, pendingSteps[0].approval.id)
  assert.equal(mid.messages.at(-1).toolSteps[1].status, 'rejected')

  await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  assert.equal(service.getRun(run.id).status, 'running')

  service.decideApproval(run.id, { approvalId: pendingSteps[0].approval.id, decision: 'approve' })
  await closed.promise
  const completed = await service.getConversation(id)
  assert.equal(completed.run.status, 'completed')
  assert.deepEqual(
    completed.messages.at(-1).toolSteps.map(({ path, status }) => ({ path, status })),
    [
      { path: 'a.txt', status: 'completed' },
      { path: 'b.txt', status: 'rejected' },
    ],
  )

  // 2) Cancelling clears every pending approval and marks both steps interrupted.
  const cancelRun = await service.startRun(id, {
    message: 'parallel-cancel',
    requestId: 'concurrent-approval-cancel',
  })
  const cancelClosed = Promise.withResolvers()
  const cancelSub = await service.subscribe(cancelRun.id, {
    event() {},
    close: cancelClosed.resolve,
  })
  const cancelApprovals = cancelSub.snapshot.snapshot.messages.at(-1).toolSteps
  service.cancelRun(cancelRun.id)
  for (const step of cancelApprovals) {
    assert.throws(
      () =>
        service.decideApproval(cancelRun.id, { approvalId: step.approval.id, decision: 'approve' }),
      { code: 'approval_unavailable' },
    )
  }
  await cancelClosed.promise
  const cancelled = await service.getConversation(id)
  assert.equal(cancelled.run.status, 'cancelled')
  assert.deepEqual(
    cancelled.messages.at(-1).toolSteps.map(({ path, status }) => ({ path, status })),
    [
      { path: 'a.txt', status: 'interrupted' },
      { path: 'b.txt', status: 'interrupted' },
    ],
  )

  // 3) Superseding marks every pending approval step as superseded without leaving previews.
  const supRun = await service.startRun(id, {
    message: 'parallel-supersede',
    requestId: 'concurrent-approval-sup-1',
  })
  const supSub = await service.subscribe(supRun.id, { event() {}, close() {} })
  supSub.unsubscribe()
  assert.equal(supSub.snapshot.snapshot.messages.at(-1).toolSteps.length, 2)

  const revised = await service.startRun(id, {
    message: 'new-plan',
    requestId: 'concurrent-approval-sup-2',
    supersedeRunId: supRun.id,
  })
  await setImmediate()
  const afterSup = await service.getConversation(id)
  assert.equal(afterSup.run.id, revised.id)
  assert.equal(afterSup.run.status, 'completed')
  assert.equal(afterSup.messages.at(-1).content, 'steered: new-plan')
  const supersededAssistant = afterSup.messages.at(-3)
  assert.deepEqual(
    supersededAssistant.toolSteps.map(({ path, status, approval }) => ({
      path,
      status,
      hasApproval: Boolean(approval),
    })),
    [
      { path: 'a.txt', status: 'superseded', hasApproval: false },
      { path: 'b.txt', status: 'superseded', hasApproval: false },
    ],
  )
})

test('EngineRegistry routes engines by id, rejects duplicates, and closes all engines even when one fails', async (t) => {
  const closedOrder = []
  const primary = {
    meta: async () => ({
      engine: 'mock',
      model: { provider: 'test', id: 'primary' },
      capabilities: { tools: false },
    }),
    run: async ({ message }) => ({ text: `primary:${message}` }),
    close: async () => {
      closedOrder.push('primary')
    },
  }
  const failing = {
    meta: async () => ({
      engine: 'mock',
      model: { provider: 'test', id: 'failing' },
      capabilities: { tools: false },
    }),
    run: async () => ({ text: 'failing' }),
    close: async () => {
      closedOrder.push('failing')
      throw new Error('secondary close failed')
    },
  }
  const trailing = {
    meta: async () => ({
      engine: 'mock',
      model: { provider: 'test', id: 'trailing' },
      capabilities: { tools: false },
    }),
    run: async () => ({ text: 'trailing' }),
    close: async () => {
      closedOrder.push('trailing')
    },
  }

  assert.throws(() => new EngineRegistry('  ', primary), /不能为空/)
  const registry = new EngineRegistry('primary', primary)
  assert.throws(() => registry.register('', failing), /不能为空/)
  assert.throws(() => registry.register('primary', failing), /已注册/)
  registry.register('failing', failing).register('trailing', trailing)

  assert.equal(registry.defaultId, 'primary')
  assert.equal(registry.defaultEngine(), primary)
  assert.equal(registry.get('failing'), failing)
  assert.equal(registry.get('missing'), undefined)

  // ChatService accepts EngineRegistry directly and dispatches through defaultEngine.
  const store = new Store(':memory:')
  const service = new ChatService(store, registry)
  t.after(async () => {
    await service.close()
    store.close()
  })
  const conv = await service.createConversation()
  await service.startRun(conv.id, { message: 'hello', requestId: 'registry-run-1' })
  await setImmediate()
  const snapshot = await service.getConversation(conv.id)
  assert.equal(snapshot.messages.at(-1).content, 'primary:hello')

  // closeAll invokes every registered engine (reverse registration order) even if one rejects.
  await assert.rejects(() => registry.closeAll(), /secondary close failed/)
  assert.deepEqual(closedOrder, ['trailing', 'failing', 'primary'])
})

test('in-turn steers supersede waiting approvals, abort applying commands immediately, stream output tails, and guard prose', async (t) => {
  const command = { program: 'node.exe', args: ['-v'] }
  const startedApproval = Promise.withResolvers()
  const startedApplying = Promise.withResolvers()
  const releaseApplying = Promise.withResolvers()
  const startedProse = Promise.withResolvers()
  const releaseProse = Promise.withResolvers()
  const steeredTexts = []
  let commandAborted = false

  const { service, id } = await agentService(
    t,
    async ({ agent, signal, onDelta, onSessionControl }) => {
      onSessionControl?.({
        steer(text) {
          steeredTexts.push(text)
          return Promise.resolve()
        },
        abortActiveCommand() {
          commandAborted = true
          releaseApplying.resolve()
        },
      })

      // Step 0: wait for approval -> expect in-turn steer to supersede without writing.
      agent.onToolEvent({ type: 'started', callId: 'c-1', tool: 'run_command', path: '.' })
      const approvalPromise = agent.requestApproval(
        { callId: 'c-1', tool: 'run_command', path: '.', preview: command },
        signal,
      )
      startedApproval.resolve()
      const outcome = await approvalPromise
      assert.equal(outcome, 'superseded')

      // Step 1: approved command enters applying -> stream live output tail & accept direct cut-in steer.
      agent.onToolEvent({ type: 'started', callId: 'c-2', tool: 'run_command', path: '.' })
      const secondOutcome = await agent.requestApproval(
        { callId: 'c-2', tool: 'run_command', path: '.', preview: command },
        signal,
      )
      assert.equal(secondOutcome, true)
      agent.onToolEvent({
        type: 'output',
        callId: 'c-2',
        tool: 'run_command',
        outputTail: 'RUN vitest\nrunning 4/10',
      })
      startedApplying.resolve()
      await releaseApplying.promise
      agent.onToolEvent({
        type: 'finished',
        callId: 'c-2',
        tool: 'run_command',
        path: '.',
        status: commandAborted ? 'interrupted' : 'completed',
        summary: commandAborted ? '命令已中止' : '退出码 0',
        command,
        output: 'RUN vitest\nrunning 4/10',
      })

      // Prose starts streaming -> subsequent in-turn steers must return prose_already_streaming.
      onDelta('已完成全部调整。')
      startedProse.resolve()
      await releaseProse.promise
      return { text: '已完成全部调整。' }
    },
  )
  t.after(() => {
    releaseApplying.resolve()
    releaseProse.resolve()
  })

  const run = await service.startRun(id, { message: 'run full flow', requestId: 'steer-flow-1' })
  const seenEvents = []
  const closed = Promise.withResolvers()
  const sub = await service.subscribe(run.id, {
    event: (ev) => seenEvents.push(ev),
    close: closed.resolve,
  })
  t.after(sub.unsubscribe)

  await startedApproval.promise
  // In-turn steer supersedes waiting approval in the exact same run.
  const overrideRes = await service.createRunSteer(run.id, {
    text: '不要直接执行原命令，先改参数',
    requestId: 'steer-req-1',
  })
  assert.equal(overrideRes.delivery, 'approval_override')
  assert.equal(overrideRes.entry.kind, 'steer')
  assert.equal(steeredTexts[0], '不要直接执行原命令，先改参数')

  // Idempotent retry returns the same response without duplicating steers.
  const replayRes = await service.createRunSteer(run.id, {
    text: '不要直接执行原命令，先改参数',
    requestId: 'steer-req-1',
  })
  assert.equal(replayRes.entry.id, overrideRes.entry.id)

  // Approve step 1 so it enters applying state and emits live output tail.
  await setImmediate()
  const snapBeforeApprove = await service.getConversation(id)
  const secondApprovalId = snapBeforeApprove.messages.at(-1).toolSteps[1].approval.id
  service.decideApproval(run.id, { approvalId: secondApprovalId, decision: 'approve' })
  await startedApplying.promise

  const snapWhileApplying = await service.getConversation(id)
  assert.equal(snapWhileApplying.messages.at(-1).toolSteps[1].output, 'RUN vitest\nrunning 4/10')

  // Direct steer while applying immediately aborts the active command and enters the next round (no queue).
  const directRes = await service.createRunSteer(run.id, {
    text: '停止测试，改跑样式检查',
    requestId: 'steer-direct-1',
  })
  assert.equal(directRes.delivery, 'immediate')
  assert.equal(directRes.entry.text, '停止测试，改跑样式检查')
  assert.equal(commandAborted, true)
  assert.equal(steeredTexts[1], '停止测试，改跑样式检查')

  await startedProse.promise

  // Once prose begins streaming, in-turn steer rejects with prose_already_streaming.
  await assert.rejects(
    service.createRunSteer(run.id, { text: '正文阶段的补充', requestId: 'steer-prose-1' }),
    { code: 'prose_already_streaming' },
  )

  releaseProse.resolve()
  await closed.promise

  assert.ok(seenEvents.some((ev) => ev.type === 'message.tool_output_delta'))
  assert.ok(seenEvents.some((ev) => ev.type === 'message.process_steer'))
  const finalSnap = await service.getConversation(id)
  const steerEntries = finalSnap.messages.at(-1).process.filter((entry) => entry.kind === 'steer')
  assert.equal(steerEntries.length, 2)
  assert.equal(steerEntries[0].delivery, 'approval_override')
  assert.equal(steerEntries[1].delivery, 'immediate')
  assert.equal(steerEntries[1].text, '停止测试，改跑样式检查')
})

test('ChatService protects all configured directories without blocking siblings and distinguishes overlap errors', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-chat-protected-'))
  const sharedParent = join(directory, 'workspace')
  const siblingProject = join(sharedParent, 'repo')
  const dataDir = join(sharedParent, 'custom-data')
  const userData = join(directory, 'appdata', 'ashore-dev')
  const missingProject = join(sharedParent, 'does-not-exist')
  const store = new Store(':memory:')
  const engine = {
    meta: async () => ({
      engine: 'pi',
      model: { provider: 'test', id: 'fixture' },
      capabilities: { tools: true },
    }),
    run: async () => ({ text: 'ok' }),
  }
  const service = new ChatService(store, engine, undefined, [dataDir, userData])
  t.after(async () => {
    await service.close()
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-chat-protected-'))
    await rm(directory, { recursive: true, force: true })
  })
  await Promise.all([
    mkdir(siblingProject, { recursive: true }),
    mkdir(dataDir, { recursive: true }),
    mkdir(userData, { recursive: true }),
  ])

  const preview = await service.inspectProject(siblingProject)
  assert.equal(preview.workspaceName, 'repo')

  for (const overlapping of [dataDir, sharedParent, userData]) {
    await assert.rejects(
      service.inspectProject(overlapping),
      (error) =>
        error instanceof ChatError &&
        error.code === 'workspace_unavailable' &&
        /重叠/.test(error.message),
    )
  }

  await assert.rejects(
    service.inspectProject(missingProject),
    (error) =>
      error instanceof ChatError &&
      error.code === 'workspace_unavailable' &&
      error.message === '项目目录不可用，请检查本机目录',
  )
})

test('RunExecutor streams process note drafts via SSE, overlays active drafts on reconnect snapshots, and settles cleanly on note promotion or completion', async (t) => {
  const subscribed = Promise.withResolvers()
  const draft1Emitted = Promise.withResolvers()
  const releasePromote = Promise.withResolvers()
  const finalDraftEmitted = Promise.withResolvers()
  const releaseComplete = Promise.withResolvers()

  const { service, id } = await agentService(
    t,
    async ({ onThinkingDelta, onProcessNoteDelta, onProcessNote }) => {
      await subscribed.promise
      const tStart = '2026-12-13T10:00:00.000Z'
      const d1Start = '2026-12-13T10:00:01.000Z'
      const d2Start = '2026-12-13T10:00:03.000Z'
      onThinkingDelta('先分析需求', { entryId: 't-1', startedAt: tStart })
      onProcessNoteDelta('先检查', { entryId: 'n-1', startedAt: d1Start })
      onProcessNoteDelta('配置文件。', { entryId: 'n-1', startedAt: d1Start })
      draft1Emitted.resolve()
      await releasePromote.promise

      onProcessNote({ id: 'n-1', text: '先检查配置文件。' })
      onProcessNoteDelta('最终答复正文。', { entryId: 'n-2', startedAt: d2Start })
      finalDraftEmitted.resolve()
      await releaseComplete.promise
      return { text: '最终答复正文。', thinking: '先分析需求' }
    },
  )
  t.after(() => {
    subscribed.resolve()
    releasePromote.resolve()
    releaseComplete.resolve()
  })

  const run = await service.startRun(id, { message: 'check draft', requestId: 'live-draft-1' })
  const seenEvents = []
  const closed = Promise.withResolvers()
  const sub = await service.subscribe(run.id, {
    event: (ev) => seenEvents.push(ev),
    close: closed.resolve,
  })
  t.after(sub.unsubscribe)
  subscribed.resolve()

  await draft1Emitted.promise
  const snapDuringDraft1 = await service.getConversation(id)
  const msgDraft1 = snapDuringDraft1.messages.at(-1)
  assert.equal(msgDraft1.content, '')
  assert.equal(msgDraft1.process.length, 2)
  assert.equal(msgDraft1.process[0].kind, 'thinking')
  assert.equal(msgDraft1.process[0].active, undefined)
  assert.equal(msgDraft1.process[0].durationMs, 1000)
  assert.deepEqual(msgDraft1.process[1], {
    kind: 'note',
    id: 'n-1',
    text: '先检查配置文件。',
    startedAt: '2026-12-13T10:00:01.000Z',
    active: true,
  })

  releasePromote.resolve()
  await finalDraftEmitted.promise
  const snapDuringFinalDraft = await service.getConversation(id)
  const msgFinalDraft = snapDuringFinalDraft.messages.at(-1)
  assert.equal(msgFinalDraft.content, '')
  assert.equal(msgFinalDraft.process.length, 3)
  assert.deepEqual(msgFinalDraft.process[1], {
    kind: 'note',
    id: 'n-1',
    text: '先检查配置文件。',
  })
  assert.deepEqual(msgFinalDraft.process[2], {
    kind: 'note',
    id: 'n-2',
    text: '最终答复正文。',
    startedAt: '2026-12-13T10:00:03.000Z',
    active: true,
  })

  releaseComplete.resolve()
  await closed.promise

  const draftDeltas = seenEvents.filter((ev) => ev.type === 'message.process_note_delta')
  assert.deepEqual(
    draftDeltas.map((ev) => [ev.entryId, ev.delta]),
    [
      ['n-1', '先检查'],
      ['n-1', '配置文件。'],
      ['n-2', '最终答复正文。'],
    ],
  )
  const promoted = seenEvents.filter((ev) => ev.type === 'message.process_note')
  assert.equal(promoted.length, 1)
  assert.equal(promoted[0].entry.id, 'n-1')

  const finalSnap = await service.getConversation(id)
  const finalMsg = finalSnap.messages.at(-1)
  assert.equal(finalMsg.content, '最终答复正文。')
  assert.equal(
    finalMsg.process.some((entry) => entry.kind === 'note' && entry.active),
    false,
  )
  assert.deepEqual(
    finalMsg.process.filter((entry) => entry.kind === 'note'),
    [{ kind: 'note', id: 'n-1', text: '先检查配置文件。' }],
  )
})
