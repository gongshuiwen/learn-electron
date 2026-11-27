import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createMockEngine } from '@learn-electron/agent-runtime'
import { ProtectedFile } from '../../src/infra/index.ts'
import { modelProvider, saveEndpoint } from '../helpers/model-provider.mjs'
import { integrationServer } from '../helpers/server.mjs'

async function fixture(t, overrides = {}) {
  const remote = await modelProvider(t)
  const server = await integrationServer(t, {
    prefix: 'learn-electron-connections-',
    ...overrides,
  })
  return {
    ...server,
    remote,
    save: (patch = {}) => saveEndpoint(server, `${remote.url}/v1`, patch),
  }
}

test(
  'an empty conversation can choose its own model without changing defaults or rebinding history',
  { timeout: 30_000 },
  async (t) => {
    const f = await fixture(t)
    const first = await f.save()
    const second = await f.save({ apiKey: 'second-key', models: [{ id: 'second-model' }] })
    const direct = (entry) => ({ instanceId: entry.id, modelId: entry.models[0].id })
    await f.json('/model', 'PUT', direct(first))
    const conversation = await f.json('/conversations', 'POST')
    const before = await f.json(`/conversations/${conversation.id}`)
    const selected = await f.json(`/conversations/${conversation.id}/model`, 'PUT', direct(second))
    assert.equal(selected.conversation.id, conversation.id)
    assert.deepEqual(selected.conversation.selection, direct(second))
    assert.equal(selected.conversation.binding, undefined)
    assert.equal(selected.sequence, before.sequence + 1)
    assert.equal(selected.model.target.instanceId, second.id)
    assert.equal(selected.messages.length, 0)
    assert.deepEqual((await f.json('/model-providers')).defaultSelection, direct(first))
    assert.equal(f.remote.calls, 0)
    for (const expectedTarget of [direct(first), undefined]) {
      const stale = await f.request(`/conversations/${conversation.id}/runs`, 'POST', {
        message: 'stale client',
        requestId: 'stale-selection',
        ...(expectedTarget ? { expectedTarget } : {}),
      })
      assert.equal(stale.status, 409)
      assert.equal((await stale.json()).error.code, 'connection_changed')
    }
    assert.equal(f.remote.calls, 0)
    assert.equal((await f.json(`/conversations/${conversation.id}`)).messages.length, 0)
    const invalid = await f.request(`/conversations/${conversation.id}/model`, 'PUT', {
      ...direct(first),
      modelId: 'unknown',
    })
    assert.equal(invalid.status, 400)
    assert.deepEqual(await f.json(`/conversations/${conversation.id}`), selected)
    const generated = await f.send(conversation.id)
    assert.equal(f.remote.requests.at(-1).headers.authorization, 'Bearer second-key')
    const rejected = await f.request(
      `/conversations/${conversation.id}/model`,
      'PUT',
      direct(first),
    )
    assert.equal(rejected.status, 409)
    assert.equal((await rejected.json()).error.code, 'connection_changed')
    assert.deepEqual(await f.json(`/conversations/${conversation.id}`), generated)
    assert.equal((await f.json('/conversations')).length, 1)
  },
)

test(
  'direct choices preserve per-instance bindings, context and defaults across restart and removal',
  { timeout: 30_000 },
  async (t) => {
    const f = await fixture(t)
    const first = await f.save({ name: 'Primary', vendor: 'same-vendor' })
    const second = await f.save({
      name: 'Secondary',
      vendor: 'same-vendor',
      apiKey: 'second-instance-key',
    })
    const ref = (instance) => ({ instanceId: instance.id, modelId: instance.models[0].id })
    await f.json('/model', 'PUT', ref(first))
    const old = await f.json('/conversations', 'POST')
    const initial = await f.send(old.id, 'bound to primary', 'direct-binding-request')
    assert.deepEqual(initial.conversation.binding, ref(first))
    await f.json('/model', 'PUT', ref(second))
    const newer = await f.json('/conversations', 'POST')
    assert.deepEqual(newer.selection, ref(second))
    const explicit = await f.json('/conversations', 'POST', { selection: ref(first) })
    assert.deepEqual((await f.send(explicit.id)).run.target, ref(first))
    await f.reopen()
    assert.deepEqual((await f.json('/model-providers')).defaultSelection, ref(second))
    const afterRestart = await f.json('/conversations', 'POST')
    assert.deepEqual(afterRestart.selection, ref(second))
    const replay = await f.json(`/conversations/${old.id}/runs`, 'POST', {
      message: 'bound to primary',
      requestId: 'direct-binding-request',
    })
    assert.equal(replay.id, initial.run.id)
    const onSecond = await f.send(newer.id)
    assert.equal(onSecond.run.status, 'completed', onSecond.run.error)
    assert.deepEqual(onSecond.run.target, ref(second))
    assert.equal(f.remote.requests.at(-1).headers.authorization, 'Bearer second-instance-key')
    const continued = await f.send(old.id, 'continue primary')
    assert.equal(continued.run.status, 'completed', continued.run.error)
    assert.deepEqual(continued.run.target, ref(first))
    assert.equal(f.remote.requests.at(-1).headers.authorization, 'Bearer !literal-application-key')
    assert.match(JSON.stringify(f.remote.requests.at(-1).body.messages), /bound to primary/)
    assert.match(JSON.stringify(f.remote.requests.at(-1).body.messages), /Provider reply/)
    const calls = f.remote.calls
    for (const [removed, bound, remainingDefault] of [
      [first, old, ref(second)],
      [second, newer, null],
    ]) {
      await f.json(`/model-providers/${removed.id}`, 'DELETE')
      assert.deepEqual((await f.json('/model-providers')).defaultSelection, remainingDefault)
      assert.equal((await f.json('/meta')).configured, remainingDefault !== null)
      assert.equal((await f.json(`/conversations/${bound.id}`)).model.configured, false)
      if (remainingDefault) {
        assert.equal((await f.json(`/conversations/${newer.id}`)).model.configured, true)
        await f.json(`/model-providers/${second.id}/models`)
      }
      assert.equal(
        (
          await f.request(`/conversations/${bound.id}/runs`, 'POST', {
            message: 'no fallback',
            requestId: 'removed-instance',
          })
        ).status,
        503,
      )
      assert.equal(
        f.remote.calls,
        calls,
        'Unavailable bindings and resource GETs must not contact another provider',
      )
    }
    const saved = await readFile(join(f.dataDir, 'models/connections.json'), 'utf8')
    assert.doesNotMatch(saved, /second-instance-key/)
    for (const path of [
      '/model-routes',
      '/providers',
      '/connections',
      '/auth/chatgpt/login',
      '/auth/chatgpt/select',
      '/auth/chatgpt/model',
    ])
      assert.equal((await f.request(path, 'POST', {})).status, 404)
  },
)

test(
  'removing the default endpoint leaves another endpoint available without selecting a fallback',
  { timeout: 30_000 },
  async (t) => {
    const f = await fixture(t)
    const selected = await f.save()
    const retained = await f.save({ name: 'Retained', apiKey: 'retained-instance-key' })
    const ref = (entry) => ({ instanceId: entry.id, modelId: entry.models[0].id })
    await f.json('/model', 'PUT', ref(selected))
    const conversation = await f.json('/conversations', 'POST')
    await f.send(conversation.id)
    const explicit = await f.json('/conversations', 'POST', { selection: ref(retained) })
    const retainedFirst = await f.send(explicit.id, 'retain this bound history')
    assert.equal(retainedFirst.run.status, 'completed', retainedFirst.run.error)
    const calls = f.remote.calls

    await f.json(`/model-providers/${selected.id}`, 'DELETE')
    await f.reopen()
    const state = await f.json('/model-providers')
    assert.equal(state.defaultSelection, null)
    assert.deepEqual(
      state.instances.map(({ id }) => id),
      [retained.id],
    )
    assert.equal(state.instances[0].hasCredential, true)
    assert.equal((await f.json('/meta')).configured, false)
    assert.equal((await f.json(`/conversations/${conversation.id}`)).model.configured, false)
    assert.equal((await f.json(`/conversations/${explicit.id}`)).model.configured, true)
    const rejected = await f.request(`/conversations/${conversation.id}/runs`, 'POST', {
      message: 'do not use the retained endpoint',
      requestId: 'deleted-default-no-fallback',
      expectedTarget: ref(selected),
    })
    assert.equal(rejected.status, 503)
    assert.equal(f.remote.calls, calls)

    const result = await f.send(explicit.id, 'continue the retained binding')
    assert.equal(result.run.status, 'completed', result.run.error)
    assert.deepEqual(result.run.target, ref(retained))
    assert.equal(f.remote.requests.at(-1).headers.authorization, 'Bearer retained-instance-key')
    assert.match(
      JSON.stringify(f.remote.requests.at(-1).body.messages),
      /retain this bound history/,
    )
    assert.equal((await f.json('/model-providers')).defaultSelection, null)
  },
)

test(
  'invalid model and account files are rejected without changing saved data',
  { timeout: 30_000 },
  async (t) => {
    const f = await fixture(t)
    const entry = await f.save()
    const selection = { instanceId: entry.id, modelId: entry.models[0].id }
    await f.json('/model', 'PUT', selection)
    await f.close()
    const modelPath = join(f.dataDir, 'models/connections.json')
    const authPath = join(f.dataDir, 'chatgpt/connections.json')
    const model = await readFile(modelPath, 'utf8')
    const auth = await readFile(authPath, 'utf8')

    const unsupportedModel = JSON.stringify({ ...JSON.parse(model), version: 3 })
    await writeFile(modelPath, unsupportedModel)
    await assert.rejects(f.reopen(), /版本不受支持/)
    assert.equal(await readFile(modelPath, 'utf8'), unsupportedModel)
    assert.equal(await readFile(authPath, 'utf8'), auth)

    const invalidInstance = JSON.parse(model)
    invalidInstance.instances[0].headers = { 'CoNtEnT-LeNgTh': '100' }
    const invalidHeaders = JSON.stringify(invalidInstance)
    await writeFile(modelPath, invalidHeaders)
    await assert.rejects(f.reopen(), /版本不受支持/)
    assert.equal(await readFile(modelPath, 'utf8'), invalidHeaders)

    await writeFile(modelPath, model)
    const unsupportedAuth = JSON.stringify({ ...JSON.parse(auth), version: 1 })
    await writeFile(authPath, unsupportedAuth)
    await assert.rejects(f.reopen(), /版本不受支持/)
    assert.equal(await readFile(authPath, 'utf8'), unsupportedAuth)
    assert.equal(await readFile(modelPath, 'utf8'), model)

    await writeFile(authPath, auth)
    await f.reopen()
    assert.deepEqual((await f.json('/model-providers')).defaultSelection, selection)
    const conversation = await f.json('/conversations', 'POST')
    assert.equal((await f.send(conversation.id)).run.status, 'completed')
    assert.equal(f.remote.requests.at(-1).headers.authorization, 'Bearer !literal-application-key')
    assert.equal(f.remote.requests.at(-1).headers['x-gateway-key'], '$literal-header')
  },
)

test(
  'model discovery preserves other instances and their changes while the remote catalog is pending',
  { timeout: 25_000 },
  async (t) => {
    const f = await fixture(t)
    const first = await f.save()
    const second = await f.save()
    f.remote.holdCatalog = true
    const refresh = f.json(`/model-providers/${first.id}/models/refresh`, 'POST')
    let selection
    try {
      await Promise.race([
        f.remote.catalogStarted.promise,
        refresh.then(() => {
          throw new Error('Catalog discovery finished before the gate opened')
        }),
      ])
      selection = f.json('/model', 'PUT', { instanceId: second.id, modelId: second.models[0].id })
      const selected = await Promise.race([selection, delay(3000, null, { ref: false })])
      assert.ok(selected, 'another instance must not wait for model discovery')
      assert.equal((await f.request(`/model-providers/${first.id}`, 'PATCH', first)).status, 409)
      await f.json(`/model-providers/${second.id}`, 'PATCH', { ...second, name: 'Updated' })
    } finally {
      f.remote.catalogGate?.resolve()
      await Promise.allSettled([refresh, selection])
    }
    assert.ok((await refresh).some(({ id }) => id === 'discovered-model'))
    await f.reopen()
    const state = await f.json('/model-providers')
    assert.deepEqual(state.defaultSelection, {
      instanceId: second.id,
      modelId: second.models[0].id,
    })
    assert.equal(state.instances.find(({ id }) => id === second.id).name, 'Updated')
    assert.ok(
      state.instances
        .find(({ id }) => id === first.id)
        .models.some(({ id }) => id === 'discovered-model'),
    )
  },
)

test(
  'a demo conversation is never continued against a real provider',
  { timeout: 25_000 },
  async (t) => {
    const server = await integrationServer(t, {
      prefix: 'learn-electron-demo-binding-',
      engine: createMockEngine(),
    })
    const conversation = await server.json('/conversations', 'POST', {})
    const run = await server.json(`/conversations/${conversation.id}/runs`, 'POST', {
      message: 'demo message',
      requestId: 'demo-binding-request',
    })
    await (await server.request(`/runs/${run.id}/events`)).text()
    await server.reopen({ engine: undefined })

    const before = await server.json(`/conversations/${conversation.id}`)
    assert.equal(before.model.configured, false)
    assert.equal(before.model.reason, 'context_unavailable')
    const response = await server.request(`/conversations/${conversation.id}/runs`, 'POST', {
      message: 'continue on another engine',
      requestId: 'demo-switch-request',
    })
    assert.equal(response.status, 409)
    assert.equal((await response.json()).error.code, 'connection_changed')
    assert.deepEqual(await server.json(`/conversations/${conversation.id}`), before)
  },
)

test(
  'connection API ignores legacy credentials, redacts secrets and rolls back failed or busy configuration changes',
  { timeout: 35_000 },
  async (t) => {
    const legacy = {
      OPENAI_API_KEY: 'legacy-environment-key',
      PI_AUTH_MODE: '__retired_mode__',
      PI_PROVIDER: '__retired_provider__',
      PI_MODEL: '__retired_model__',
    }
    const original = Object.fromEntries(Object.keys(legacy).map((key) => [key, process.env[key]]))
    Object.assign(process.env, legacy)
    t.after(() => {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })

    const f = await fixture(t)
    assert.equal((await f.json('/meta')).configured, false)
    assert.equal((await f.json('/model-providers')).chatgpt.enabled, true)
    const first = await f.save()
    const second = await f.save({ apiKey: 'different-key' })
    assert.notEqual(first.id, second.id)
    assert.doesNotMatch(
      JSON.stringify(await f.json('/model-providers')),
      /literal-application-key|literal-header|different-key/,
    )
    assert.equal((await f.json('/meta')).configured, false)
    await f.json('/model', 'PUT', {
      instanceId: first.id,
      modelId: first.models[0].id,
    })
    const conversation = await f.json('/conversations', 'POST')
    const result = await f.send(conversation.id)
    assert.equal(result.run.status, 'completed', result.run.error)
    assert.equal(result.messages[1].content, 'Provider reply')
    assert.equal(f.remote.requests[0].headers.authorization, 'Bearer !literal-application-key')
    assert.equal(f.remote.requests[0].headers['x-gateway-key'], '$literal-header')
    assert.equal(
      (
        await f.request(`/model-providers/${first.id}`, 'PATCH', {
          ...first,
          baseUrl: `${f.remote.url}/other`,
        })
      ).status,
      409,
    )
    const save = t.mock.method(ProtectedFile.prototype, 'save', () =>
      Promise.reject(new Error('private-save-error')),
    )
    assert.equal(
      (await f.request(`/model-providers/${first.id}`, 'PATCH', { ...first, name: 'Unsaved' }))
        .status,
      500,
    )
    save.mock.restore()
    assert.equal((await f.json('/model-providers')).instances[0].name, 'Gateway')
    f.remote.hold = true
    const run = await f.json(`/conversations/${conversation.id}/runs`, 'POST', {
      message: 'hold',
      requestId: 'hold-request',
      expectedTarget: { instanceId: first.id, modelId: first.models[0].id },
    })
    for (let i = 0; i < 100 && !f.remote.gate; i++) await delay(10)
    assert.ok(f.remote.gate)
    assert.equal(
      (
        await f.request('/model', 'PUT', {
          instanceId: second.id,
          modelId: second.models[0].id,
        })
      ).status,
      200,
    )
    assert.equal(
      (await f.json(`/conversations/${conversation.id}`)).run.target.instanceId,
      first.id,
    )
    assert.equal((await f.request(`/model-providers/${first.id}`, 'PATCH', first)).status, 409)
    await f.json(`/runs/${run.id}/cancel`, 'POST')
    f.remote.gate.resolve()
    await (await f.request(`/runs/${run.id}/events`)).text()
    const cancelled = await f.json(`/conversations/${conversation.id}`)
    assert.equal(cancelled.run.status, 'cancelled')
    assert.deepEqual(cancelled.conversation.binding, {
      instanceId: first.id,
      modelId: first.models[0].id,
    })
    f.remote.hold = false
  },
)
