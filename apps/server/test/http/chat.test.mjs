import assert from 'node:assert/strict'
import test from 'node:test'
import { create, engine, events, fixture, settled, start } from '../helpers/server.mjs'

test('conversation CRUD, validation and request body bounds use stable error DTOs', async (t) => {
  const { request } = await fixture(t)
  const projects = await request('/projects')
  assert.equal(projects.status, 200)
  assert.deepEqual(await projects.json(), [])
  const unsupported = await request('/conversations', {
    method: 'POST',
    body: { projectId: 'project-id' },
  })
  assert.equal(unsupported.status, 503)
  assert.equal((await unsupported.json()).error.code, 'engine_not_configured')
  const conversation = await create(request)
  assert.equal((await (await request('/conversations')).json()).length, 1)
  const renamed = await request(`/conversations/${conversation.id}`, {
    method: 'PATCH',
    body: { title: 'Renamed' },
  })
  assert.equal((await renamed.json()).title, 'Renamed')
  assert.equal(
    (await request(`/conversations/${conversation.id}`, { method: 'PATCH', body: { title: '' } }))
      .status,
    400,
  )
  const invalid = await request(`/conversations/${conversation.id}/runs`, {
    method: 'POST',
    body: { message: '', requestId: 'bad' },
  })
  assert.equal(invalid.status, 400)
  assert.equal((await invalid.json()).error.code, 'invalid_request')
  assert.equal(
    (await request(`/conversations/${conversation.id}/runs`, { method: 'POST', body: '{' })).status,
    400,
  )
  assert.equal(
    (
      await request(`/conversations/${conversation.id}/runs`, {
        method: 'POST',
        body: '{}',
        headers: { 'Content-Type': 'text/plain' },
      })
    ).status,
    415,
  )
  assert.equal(
    (
      await request(`/conversations/${conversation.id}/runs`, {
        method: 'POST',
        body: { message: 'x'.repeat(170_000), requestId: 'request-body' },
      })
    ).status,
    413,
  )
  const prefix = '{"title":"Boundary","padding":"'
  const suffix = '"}'
  const boundary = prefix + 'x'.repeat(160 * 1024 - prefix.length - suffix.length) + suffix
  assert.equal(
    (await request(`/conversations/${conversation.id}`, { method: 'PATCH', body: boundary }))
      .status,
    200,
  )
  const tooLarge = await request(`/conversations/${conversation.id}`, {
    method: 'PATCH',
    body: boundary.replace(suffix, `x${suffix}`),
  })
  assert.equal(tooLarge.status, 413)
  assert.equal((await tooLarge.json()).error.code, 'body_too_large')
  assert.equal(
    (await request(`/conversations/${conversation.id}`, { method: 'DELETE' })).status,
    204,
  )
  assert.equal((await request(`/conversations/${conversation.id}`)).status, 404)
  assert.equal(
    (
      await request(`/conversations/${conversation.id}`, {
        method: 'PATCH',
        body: { pinned: true },
      })
    ).status,
    404,
  )
})

test('conversation pins sort before recent chats and preserve activity time when toggled', async (t) => {
  const { request } = await fixture(t)
  const older = await create(request)
  const newer = await create(request)
  const update = async (id, body) => {
    const response = await request(`/conversations/${id}`, { method: 'PATCH', body })
    assert.equal(response.status, 200)
    return response.json()
  }
  const order = async () =>
    (await (await request('/conversations')).json()).map((conversation) => conversation.id)

  assert.equal(older.pinned, false)
  const pinned = await update(older.id, { pinned: true })
  assert.deepEqual(pinned, { ...older, pinned: true })
  assert.deepEqual(await order(), [older.id, newer.id])
  assert.deepEqual(await update(older.id, { pinned: true }), pinned)
  const snapshot = await (await request(`/conversations/${older.id}`)).json()
  assert.deepEqual(snapshot.conversation, pinned)
  assert.equal(snapshot.sequence, 0)

  const renamed = await update(newer.id, { title: 'Newer', pinned: true })
  assert.equal(renamed.title, 'Newer')
  assert.equal(renamed.pinned, true)
  assert.deepEqual(await order(), [newer.id, older.id])

  await update(newer.id, { pinned: false })
  assert.deepEqual(await update(older.id, { pinned: false }), older)
  assert.deepEqual(await order(), [newer.id, older.id])
})

test('bounded attachment submissions retain their original bytes and identity after a later turn', async (t) => {
  const { request, engine } = await fixture(t)
  const { id } = await create(request)
  const path = `/conversations/${id}/runs`
  const data = Buffer.alloc(32 * 1024, 0x61).toString('base64')
  const attachments = Array.from({ length: 4 }, (_, index) => ({
    name: `${index}.txt`,
    mimeType: 'text/plain',
    data,
  }))
  const body = { message: '', requestId: 'attachment-limit', attachments }
  const tooLarge = await request(path, {
    method: 'POST',
    body: { ...body, padding: 'a'.repeat(6 * 1024 * 1024) },
  })
  assert.equal(tooLarge.status, 413)
  assert.equal((await tooLarge.json()).error.code, 'body_too_large')
  const accepted = await request(path, { method: 'POST', body })
  assert.equal(accepted.status, 202)
  const run = await accepted.json()
  await settled(request, id)
  await start(request, id, 'later-request', 'later message')
  const snapshot = await settled(request, id)
  assert.equal(snapshot.conversation.title, '0.txt')
  assert.equal(snapshot.messages[0].content, '')
  assert.deepEqual(
    snapshot.messages[0].attachments,
    attachments.map(({ name, mimeType }) => ({ name, mimeType, size: 32 * 1024 })),
  )
  const retry = await request(path, { method: 'POST', body })
  assert.equal(retry.status, 202)
  assert.equal((await retry.json()).id, run.id)
  assert.equal(engine.calls, 2)
})

test('relative pin moves keep activity untouched and use the current pinned list', async (t) => {
  const { request } = await fixture(t)
  const [a, b, c, recent] = await Promise.all(Array.from({ length: 4 }, () => create(request)))
  const update = async (item, body) => {
    const response = await request(`/conversations/${item.id}`, { method: 'PATCH', body })
    assert.equal(response.status, 200)
    return response.json()
  }
  const order = async () => (await request('/conversations')).json()
  const move = (item, target, position) =>
    request(`/conversations/${item.id}/pin-order`, {
      method: 'PUT',
      body: { targetId: target.id, position },
    })

  const pinnedA = await update(a, { pinned: true })
  const pinnedB = await update(b, { pinned: true })
  const pinnedC = await update(c, { pinned: true })
  assert.deepEqual(await order(), [pinnedC, pinnedB, pinnedA, recent])
  const moved = await move(a, c, 'before')
  assert.equal(moved.status, 200)
  const reordered = [pinnedA, pinnedC, pinnedB, recent]
  assert.deepEqual(await moved.json(), reordered)
  assert.deepEqual(await (await move(a, c, 'before')).json(), reordered)
  assert.deepEqual(await update(a, { pinned: true }), pinnedA)
  const renamedB = await update(b, { title: 'Renamed pin' })
  assert.deepEqual(await order(), [pinnedA, pinnedC, renamedB, recent])

  const [pinnedRecent, placement] = await Promise.all([
    update(recent, { pinned: true }),
    move(a, b, 'after'),
  ])
  assert.equal(placement.status, 200)
  assert.deepEqual(await order(), [pinnedRecent, pinnedC, renamedB, pinnedA])

  await update(b, { pinned: false })
  const beforeConflict = await order()
  const stale = await move(a, b, 'before')
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).error.code, 'pin_order_conflict')
  assert.equal((await move(b, a, 'after')).status, 409)
  assert.equal((await move(a, c, 'middle')).status, 400)
  assert.deepEqual(await order(), beforeConflict)
  assert.equal((await (await request(`/conversations/${a.id}`)).json()).sequence, 0)
})

test('regeneration reuses the prompt and reply IDs with an independent, idempotent run', async (t) => {
  const fake = engine({ chunks: ['原回复'] })
  const prompts = []
  const { request } = await fixture(t, {
    engine: {
      ...fake,
      run: (input) => {
        prompts.push({
          message: input.message,
          expectExistingContext: Boolean(input.expectExistingContext),
        })
        if (input.rewind) {
          input.onDelta('新回复')
          return Promise.resolve({ text: '新回复' })
        }
        return fake.run(input)
      },
    },
  })
  const { id } = await create(request)
  await start(request, id, 'initial-turn', '前文')
  await settled(request, id)
  const original = await start(request, id, 'original-turn', '需要重新生成的问题')
  const before = await settled(request, id)
  const regenerate = (id, body) => request(`/runs/${id}/regenerate`, { method: 'POST', body })
  const body = { requestId: 'same-regeneration' }
  const responses = await Promise.all([
    regenerate(original.id, body),
    regenerate(original.id, body),
  ])
  for (const response of responses) assert.equal(response.status, 202)
  const [first, duplicate] = await Promise.all(responses.map((response) => response.json()))
  assert.notEqual(first.id, original.id)
  assert.equal(duplicate.id, first.id)

  const after = await settled(request, id)
  assert.equal(after.run.id, first.id)
  assert.equal(after.run.status, 'completed')
  const replay = await regenerate(original.id, body)
  assert.equal(replay.status, 202)
  assert.deepEqual(await replay.json(), after.run)
  assert.deepEqual(after.messages, [
    ...before.messages.slice(0, -1),
    { ...before.messages.at(-1), content: '新回复' },
  ])
  assert.deepEqual(prompts, [
    { message: '前文', expectExistingContext: false },
    { message: '需要重新生成的问题', expectExistingContext: true },
    { message: '需要重新生成的问题', expectExistingContext: true },
  ])
  const stale = await regenerate(original.id, { requestId: 'older-reply' })
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).error.code, 'reply_not_regenerable')
  const conflict = await regenerate(first.id, body)
  assert.equal(conflict.status, 409)
  assert.equal((await conflict.json()).error.code, 'idempotency_conflict')
  const sendWithRegenerationKey = await request(`/conversations/${id}/runs`, {
    method: 'POST',
    body: { ...body, message: '需要重新生成的问题' },
  })
  const regenerateWithSendKey = await regenerate(first.id, { requestId: 'original-turn' })
  for (const response of [sendWithRegenerationKey, regenerateWithSendKey]) {
    assert.equal(response.status, 409)
    assert.equal((await response.json()).error.code, 'idempotency_conflict')
  }
  assert.equal((await regenerate(first.id, { ...body, message: '不同的提问' })).status, 400)
  assert.deepEqual(await settled(request, id), after)
})

test('same request is idempotent, different content conflicts and one run is active per conversation', async (t) => {
  const fake = engine({ interval: 90 })
  const { request } = await fixture(t, { engine: fake })
  const conversation = await create(request)
  const [first, second] = await Promise.all([
    start(request, conversation.id),
    start(request, conversation.id),
  ])
  assert.equal(first.id, second.id)
  assert.equal(fake.calls, 1)
  const changed = await request(`/conversations/${conversation.id}/runs`, {
    method: 'POST',
    body: { message: 'different', requestId: 'request-0001' },
  })
  assert.equal(changed.status, 409)
  assert.equal((await changed.json()).error.code, 'idempotency_conflict')
  assert.equal(
    (
      await request(`/conversations/${conversation.id}/runs`, {
        method: 'POST',
        body: { message: 'next', requestId: 'request-0002' },
      })
    ).status,
    409,
  )
  assert.equal(
    (await request(`/conversations/${conversation.id}`, { method: 'DELETE' })).status,
    409,
  )
  await settled(request, conversation.id)
  assert.equal((await start(request, conversation.id)).id, first.id)
  assert.equal(fake.calls, 1)
})

test('the first submission creates one conversation and run only when accepted', async (t) => {
  const fake = engine({ interval: 90 })
  const { request } = await fixture(t, { engine: fake })
  const body = { requestId: 'first-request', message: '   ' }
  const submit = (payload) => request('/runs', { method: 'POST', body: payload })
  assert.equal((await submit(body)).status, 400)
  assert.deepEqual(await (await request('/conversations')).json(), [])
  assert.equal(fake.calls, 0)

  const attachment = { name: 'note.txt', mimeType: 'text/plain', data: 'bm90ZQ==' }
  const payload = { ...body, attachments: [attachment] }
  const requests = await Promise.all([submit(payload), submit({ ...payload, message: '' })])
  const [first, retry] = await Promise.all(
    requests.map((response) => {
      assert.equal(response.status, 202)
      return response.json()
    }),
  )
  assert.equal(retry.id, first.id)
  assert.equal(retry.conversationId, first.conversationId)
  for (const changed of [
    { ...payload, attachments: [{ ...attachment, data: 'b3RoZXI=' }] },
    { ...payload, projectId: 'different-project' },
  ]) {
    const conflict = await submit(changed)
    assert.equal(conflict.status, 409)
    assert.equal((await conflict.json()).error.code, 'idempotency_conflict')
  }
  const saved = await settled(request, first.conversationId)
  assert.equal(saved.conversation.title, attachment.name)
  assert.equal(saved.messages.length, 2)
  assert.deepEqual(saved.messages[0].attachments, [
    { name: attachment.name, mimeType: attachment.mimeType, size: 4 },
  ])
  assert.deepEqual(await (await request('/conversations')).json(), [saved.conversation])
  assert.equal(fake.calls, 1)
})

test('a draft accepts one first version and cannot be revived after deletion', async (t) => {
  const fake = engine()
  const { request } = await fixture(t, { engine: fake })
  const draftId = 'shared-draft'
  const lookup = `/runs/drafts/${draftId}`
  const submit = (requestId, message) =>
    request('/runs', { method: 'POST', body: { draftId, requestId, message } })
  const missing = await request(lookup)
  assert.equal(missing.status, 404)
  assert.equal((await missing.json()).error.code, 'submission_not_found')

  const response = await submit('edited-first', '修改稿先接纳')
  assert.equal(response.status, 202)
  const first = await response.json()
  assert.equal(first.requestId, 'edited-first')
  const late = await submit('original-first', '原稿晚到')
  assert.equal(late.status, 202)
  for (const receipt of [await late.json(), await (await request(lookup)).json()]) {
    assert.equal(receipt.id, first.id)
    assert.equal(receipt.conversationId, first.conversationId)
    assert.equal(receipt.requestId, first.requestId)
  }
  assert.equal((await submit('edited-first', '同一发送标识不可改内容')).status, 409)

  const path = `/conversations/${first.conversationId}`
  const saved = await settled(request, first.conversationId)
  assert.deepEqual(
    saved.messages.filter(({ role }) => role === 'user').map(({ content }) => content),
    ['修改稿先接纳'],
  )
  assert.equal(fake.calls, 1)
  assert.deepEqual(await (await request('/conversations')).json(), [saved.conversation])

  const followUp = `${path}/runs/requests/follow-up`
  assert.equal((await request(followUp)).status, 404)
  const next = await start(request, first.conversationId, 'follow-up')
  assert.equal((await (await request(followUp)).json()).id, next.id)
  await settled(request, first.conversationId)

  assert.equal((await request(path, { method: 'DELETE' })).status, 204)
  for (const result of [
    await request(lookup),
    await request(followUp),
    await submit('original-first', '原稿晚到'),
  ]) {
    assert.equal(result.status, 410)
    assert.equal((await result.json()).error.code, 'conversation_deleted')
  }
  assert.deepEqual(await (await request('/conversations')).json(), [])
  assert.equal(fake.calls, 2)
})

test('cancel is idempotent, preserves partial text and permits a subsequent run', async (t) => {
  const { request } = await fixture(t, { engine: engine({ interval: 80 }) })
  const conversation = await create(request)
  const run = await start(request, conversation.id)
  for await (const event of events(await request(`/runs/${run.id}/events`))) {
    if (event.type === 'message.delta') break
  }
  assert.equal((await request(`/runs/${run.id}/cancel`, { method: 'POST' })).status, 200)
  const snapshot = await settled(request, conversation.id)
  assert.equal(snapshot.run.status, 'cancelled')
  assert.equal(snapshot.messages[1].status, 'interrupted')
  assert.equal(snapshot.messages[1].finishReason, 'cancelled')
  assert.equal(snapshot.messages[1].content, 'hello ')
  const again = await (await request(`/runs/${run.id}/cancel`, { method: 'POST' })).json()
  assert.equal(again.status, 'cancelled')
  const next = await start(request, conversation.id, 'request-next')
  assert.notEqual(next.id, run.id)
})

test('provider failure retains partial output without exposing private errors', async (t) => {
  const { request } = await fixture(t, { engine: engine({ fail: true }) })
  const conversation = await create(request)
  await start(request, conversation.id)
  const snapshot = await settled(request, conversation.id)
  assert.equal(snapshot.run.status, 'failed')
  assert.equal(snapshot.messages[1].status, 'interrupted')
  assert.equal(snapshot.messages[1].finishReason, 'failed')
  assert.equal(snapshot.messages[1].content, 'hello world')
  assert.ok(!JSON.stringify(snapshot).includes('private-provider-secret'))
})

test('an unconfigured engine rejects new runs before invoking the engine or persisting messages', async (t) => {
  const fake = engine()
  fake.meta = () =>
    Promise.resolve({
      engine: 'pi',
      capabilities: { tools: false },
    })
  const { request } = await fixture(t, { engine: fake })
  const beforeCreate = await request('/runs', {
    method: 'POST',
    body: { message: 'hello', requestId: 'first-unconfigured' },
  })
  assert.equal(beforeCreate.status, 503)
  assert.deepEqual(await (await request('/conversations')).json(), [])
  const conversation = await create(request)
  const response = await request(`/conversations/${conversation.id}/runs`, {
    method: 'POST',
    body: { message: 'hello', requestId: 'request-unconfigured' },
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'engine_not_configured')
  const snapshot = await (await request(`/conversations/${conversation.id}`)).json()
  assert.equal(snapshot.run, null)
  assert.equal(snapshot.messages.length, 0)
  assert.equal(fake.calls, 0)
})

test('HTTP steer endpoints support in-turn steering, 409 prose_already_streaming, and invalid-state errors', async (t) => {
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  const steered = []
  const fake = {
    meta: () =>
      Promise.resolve({
        engine: 'mock',
        model: { provider: 'test', id: 'deterministic' },
        capabilities: { tools: false },
      }),
    async run(input) {
      input.onSessionControl?.({
        steer(text) {
          steered.push(text)
          return Promise.resolve()
        },
        interruptAndSteer(text) {
          steered.push(`interrupt:${text}`)
          return Promise.resolve(true)
        },
      })
      input.onThinkingDelta?.('先想一下', { entryId: 't-1', startedAt: new Date().toISOString() })
      ready.resolve()
      await release.promise
      input.onDelta('最终正文')
      return { text: '最终正文' }
    },
    close: () => Promise.resolve(),
  }
  t.after(() => release.resolve())

  const { request } = await fixture(t, { engine: fake })
  const conversation = await create(request)
  const run = await start(request, conversation.id, 'http-steer-run')
  await ready.promise

  const steerRes = await request(`/runs/${run.id}/steers`, {
    method: 'POST',
    body: { text: '只看核心改动', requestId: 'http-steer-1' },
  })
  assert.equal(steerRes.status, 202)
  const steerBody = await steerRes.json()
  assert.equal(steerBody.delivery, 'immediate')
  assert.equal(steerBody.entry.text, '只看核心改动')
  assert.deepEqual(steered, ['interrupt:只看核心改动'])

  // Editing/deleting/committing non-existent queued steer returns 409 steer_already_committed.
  const missingPatch = await request(`/runs/${run.id}/steers/missing-id`, {
    method: 'PATCH',
    body: { text: '修改' },
  })
  assert.equal(missingPatch.status, 409)
  assert.equal((await missingPatch.json()).error.code, 'steer_already_committed')

  const missingDelete = await request(`/runs/${run.id}/steers/missing-id`, { method: 'DELETE' })
  assert.equal(missingDelete.status, 409)

  const emptyCommit = await request(`/runs/${run.id}/steers/commit`, { method: 'POST' })
  assert.equal(emptyCommit.status, 409)

  release.resolve()
  const finished = await settled(request, conversation.id)
  assert.equal(finished.run.status, 'completed')
  assert.ok(finished.messages[1].process.some((entry) => entry.kind === 'steer'))

  // Finished run rejects new steers with 409 run_not_active.
  const endedSteer = await request(`/runs/${run.id}/steers`, {
    method: 'POST',
    body: { text: '已结束', requestId: 'http-steer-ended' },
  })
  assert.equal(endedSteer.status, 409)
  assert.equal((await endedSteer.json()).error.code, 'run_not_active')
})
