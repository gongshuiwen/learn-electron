import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { modelProvider, saveEndpoint } from '../helpers/model-provider.mjs'
import { integrationServer } from '../helpers/server.mjs'

async function fixture(t) {
  const remote = await modelProvider(t)
  const server = await integrationServer(t, { prefix: 'learn-electron-protocols-' })
  return {
    ...server,
    remote,
    save: (patch = {}) => saveEndpoint(server, `${remote.url}/v1`, patch),
  }
}

test(
  'model generation and probes reject redirects without forwarding credentials for every protocol',
  { timeout: 90_000 },
  async (t) => {
    const f = await fixture(t)
    let redirectStatus = 307
    const redirect = createServer((request, response) => {
      response.writeHead(redirectStatus, { Location: `${f.remote.url}${request.url}` })
      response.end()
    })
    await new Promise((done) => redirect.listen(0, '127.0.0.1', done))
    t.after(async () => {
      redirect.closeAllConnections()
      await new Promise((done) => redirect.close(done))
    })
    for (const protocol of [
      'openai-chat',
      'openai-responses',
      'anthropic-messages',
      'google-generative',
    ]) {
      const entry = await f.save({
        protocol,
        baseUrl: `http://127.0.0.1:${redirect.address().port}/v1`,
      })
      const probe = await f.request(`/model-providers/${entry.id}/test`, 'POST', {
        modelId: entry.models[0].id,
      })
      assert.equal(probe.status, 503, `${protocol} must reject a redirect`)
      assert.doesNotMatch(await probe.text(), /literal-application-key|literal-header/)
      await f.json('/model', 'PUT', {
        instanceId: entry.id,
        modelId: entry.models[0].id,
      })
      const conversation = await f.json('/conversations', 'POST')
      assert.equal((await f.send(conversation.id)).run.status, 'failed')
    }
    redirectStatus = 303
    const changesMethod = await f.save({
      baseUrl: `http://127.0.0.1:${redirect.address().port}/v1`,
    })
    assert.equal(
      (
        await f.request(`/model-providers/${changesMethod.id}/test`, 'POST', {
          modelId: changesMethod.models[0].id,
        })
      ).status,
      503,
    )
    assert.equal(f.remote.calls, 0, 'Redirects must not forward even a request changed to GET')
    assert.equal(
      f.remote.requests.length,
      0,
      'No redirected host may receive a request or credentials',
    )
  },
)

test(
  'API-key generation preserves the sanitized authentication, quota and model error codes',
  { timeout: 30_000 },
  async (t) => {
    const f = await fixture(t)
    const entry = await f.save()
    await f.json('/model', 'PUT', {
      instanceId: entry.id,
      modelId: entry.models[0].id,
    })
    for (const [status, code] of [
      [401, 'auth_required'],
      [429, 'quota_exceeded'],
      [404, 'model_unavailable'],
    ]) {
      f.remote.status = status
      const conversation = await f.json('/conversations', 'POST')
      const snapshot = await f.send(conversation.id)
      assert.equal(snapshot.run.status, 'failed')
      assert.equal(snapshot.run.errorCode, code)
      assert.doesNotMatch(
        snapshot.run.error,
        /private-upstream-secret|literal-application-key|literal-header/,
      )
    }
  },
)

for (const protocol of [
  'openai-chat',
  'openai-responses',
  'anthropic-messages',
  'google-generative',
]) {
  test(
    `${protocol}: custom model IDs, literal authentication, discovery and an independent probe use the real Pi adapter`,
    { timeout: 25_000 },
    async (t) => {
      const f = await fixture(t)
      const entry = await f.save({
        protocol,
        baseUrl: protocol === 'anthropic-messages' ? f.remote.url : `${f.remote.url}/v1`,
        compatibility:
          protocol === 'openai-chat'
            ? {
                supportsDeveloperRole: false,
                supportsUsageInStreaming: false,
                supportsStore: false,
                maxTokensField: 'max_tokens',
              }
            : {},
      })
      const probe = await f.request(`/model-providers/${entry.id}/test`, 'POST', {
        modelId: entry.models[0].id,
      })
      assert.equal(probe.status, 204, await probe.text())
      assert.equal((await f.json('/conversations')).length, 0)
      const headers = f.remote.requests[0].headers
      assert.equal(headers['x-gateway-key'], '$literal-header')
      assert.equal(
        headers[
          protocol === 'anthropic-messages'
            ? 'x-api-key'
            : protocol === 'google-generative'
              ? 'x-goog-api-key'
              : 'authorization'
        ],
        protocol.startsWith('openai-')
          ? 'Bearer !literal-application-key'
          : '!literal-application-key',
      )
      await f.json('/model', 'PUT', {
        instanceId: entry.id,
        modelId: entry.models[0].id,
      })
      const conversation = await f.json('/conversations', 'POST')
      const result = await f.send(conversation.id)
      assert.equal(result.run.status, 'completed', result.run.error)
      assert.equal(result.messages[1].content, 'Provider reply')
      if (protocol === 'openai-chat') {
        const body = f.remote.requests.at(-1).body
        assert.equal(body.messages[0].role, 'system')
        assert.ok(body.max_tokens > 0)
        for (const key of ['max_completion_tokens', 'stream_options', 'store'])
          assert.equal(key in body, false)
      }
      const models = await f.json(`/model-providers/${entry.id}/models/refresh`, 'POST')
      assert.deepEqual(
        models.map(({ id }) => id),
        ['manual-unknown-model', 'discovered-model'],
      )
      assert.equal((await f.json('/meta')).model.id, 'manual-unknown-model')
      if (protocol === 'anthropic-messages') {
        const versioned = await f.save({ protocol, baseUrl: `${f.remote.url}/v1` })
        assert.equal(
          (
            await f.request(`/model-providers/${versioned.id}/test`, 'POST', {
              modelId: versioned.models[0].id,
            })
          ).status,
          204,
        )
        assert.equal(f.remote.requests.at(-1).path, '/v1/messages')
      }
    },
  )
}

test(
  'keyless local endpoints receive no placeholder authorization and credential clearing does not use environment keys',
  { timeout: 25_000 },
  async (t) => {
    const f = await fixture(t)
    let entry
    for (const protocol of ['openai-chat', 'openai-responses']) {
      entry = await f.save({ protocol, authentication: 'none', headers: {} })
      await f.json('/model', 'PUT', {
        instanceId: entry.id,
        modelId: entry.models[0].id,
      })
      const conversation = await f.json('/conversations', 'POST')
      assert.equal((await f.send(conversation.id)).run.status, 'completed')
      assert.equal(f.remote.requests.at(-1).headers.authorization, undefined)
    }
    const keyed = await f.save({ apiKey: 'key-to-remove' })
    await f.json('/model', 'PUT', {
      instanceId: keyed.id,
      modelId: keyed.models[0].id,
    })
    assert.equal((await f.json('/meta')).configured, true)
    const cleared = await f.json(`/model-providers/${keyed.id}`, 'PATCH', {
      ...keyed,
      apiKey: null,
    })
    assert.equal(cleared.instances.find(({ id }) => id === keyed.id).hasCredential, false)
    assert.equal((await f.json('/meta')).configured, false)
    const headerOwned = await f.save({
      authentication: 'none',
      headers: { Authorization: 'Bearer header-owned' },
    })
    assert.equal(
      (
        await f.request(`/model-providers/${headerOwned.id}/test`, 'POST', {
          modelId: headerOwned.models[0].id,
        })
      ).status,
      204,
    )
    assert.equal(f.remote.requests.at(-1).headers.authorization, 'Bearer header-owned')
  },
)

test(
  'connection probes release the change guard after invalid targets, sanitize errors and cancel on shutdown',
  { timeout: 25_000 },
  async (t) => {
    const f = await fixture(t)
    const entry = await f.save()
    assert.equal((await f.request(`/model-providers/${entry.id}/test`, 'POST', [])).status, 400)
    assert.equal((await f.request('/model-providers/missing/models')).status, 404)
    const invalidTarget = await f.request(`/model-providers/${entry.id}/test`, 'POST', {
      modelId: 'not-configured-model',
    })
    assert.equal(invalidTarget.status, 400)
    assert.equal((await invalidTarget.json()).error.code, 'model_unavailable')
    assert.equal(f.remote.requests.length, 0)
    f.remote.status = 401
    const failed = await f.request(`/model-providers/${entry.id}/test`, 'POST', {
      modelId: entry.models[0].id,
    })
    assert.equal(failed.status, 503)
    const failure = await failed.text()
    assert.match(failure, /auth_required/)
    assert.doesNotMatch(failure, /private-upstream-secret|literal-application-key|literal-header/)
    f.remote.status = 200
    f.remote.hold = true
    const pending = f
      .request(`/model-providers/${entry.id}/test`, 'POST', { modelId: entry.models[0].id })
      .catch(() => null)
    for (let i = 0; i < 100 && !f.remote.gate; i++) await delay(10)
    assert.ok(f.remote.gate)
    await f.reopen()
    await pending
    assert.equal((await f.json('/meta')).configured, false)
    assert.equal((await f.json('/model-providers')).instances[0].hasCredential, true)
    assert.deepEqual(await f.json('/conversations'), [])
  },
)
