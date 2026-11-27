import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { ChatGPTOAuth, PLAN_SCOPE } from '@learn-electron/chatgpt-auth'
import { ChatService } from '../../src/chat/index.ts'
import { ProtectedFile } from '../../src/infra/index.ts'
import { ChatGPTProvider } from '../../src/providers/chatgpt/index.ts'
import { ConnectionStorage } from '../../src/providers/chatgpt/storage.ts'
import {
  beginHttpLogin,
  loginHttpAccount,
  mockOpenAIOrigin,
  oauthFixture,
  waitHttpLogin,
} from '../helpers/chatgpt.mjs'
import { modelProvider, saveEndpoint } from '../helpers/model-provider.mjs'
import { integrationServer } from '../helpers/server.mjs'

async function oauthServer(t) {
  const remote = await oauthFixture(t)
  mockOpenAIOrigin(t, remote.issuer)
  const server = await integrationServer(t, {
    prefix: 'learn-electron-oauth-pi-',
    chatgptOAuth: remote.oauth,
  })
  return { remote, server }
}

test(
  'HTTP OAuth login, explicit selection, Pi context across restart and sanitized response errors',
  { timeout: 30_000 },
  async (t) => {
    const oldKey = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'sk-must-not-use-this-key'
    t.after(() => {
      if (oldKey === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = oldKey
    })
    const { remote, server } = await oauthServer(t)

    assert.equal((await fetch(`${server.url}/api/v1/model-providers`)).status, 401)
    assert.equal((await server.json('/meta')).configured, false)
    assert.equal(remote.calls, 0)
    const accountId = await loginHttpAccount(server, remote)
    assert.equal((await server.json('/model-providers')).defaultSelection, null)
    assert.equal(
      (await server.json('/meta')).configured,
      false,
      'Login alone does not select an account',
    )
    assert.equal((await server.json(`/model-providers/${accountId}/models`)).length, 1)
    assert.equal(
      (await server.request(`/model-providers/${accountId}/models/refresh`, 'POST')).status,
      200,
    )
    await server.json('/model', 'PUT', { instanceId: accountId, modelId: remote.modelId })
    const meta = await server.json('/meta')
    assert.equal(meta.configured, true)
    assert.equal(meta.authMode, 'chatgpt')
    assert.equal(meta.model.provider, `ChatGPT · test@example.com · ${accountId.slice(0, 8)}`)
    const invalidModel = await server.request('/model', 'PUT', {
      instanceId: accountId,
      modelId: 'unknown-to-pi',
    })
    assert.equal(invalidModel.status, 400)
    assert.equal((await invalidModel.json()).error.code, 'model_unavailable')
    assert.deepEqual(await server.json('/meta'), meta)

    const conversation = await server.json('/conversations', 'POST')
    const first = await server.send(conversation.id, '你好，请记住这个问候')
    assert.equal(first.run.status, 'completed', first.run.error)
    assert.equal(first.messages[1].content, '你好，我记住了。')

    await server.reopen()
    assert.equal((await server.json('/meta')).configured, true)
    const second = await server.send(conversation.id, '我刚才说了什么？')
    assert.equal(second.run.status, 'completed', second.run.error)
    assert.match(JSON.stringify(remote.requests[1].body.input), /你好，请记住这个问候/)
    assert.match(JSON.stringify(remote.requests[1].body.input), /你好，我记住了/)
    for (const wire of remote.requests) {
      assert.match(wire.authorization, /^Bearer plan-access-/)
      assert.equal(wire.body.store, false)
      assert.equal(wire.body.stream, true)
      for (const name of [
        'temperature',
        'max_output_tokens',
        'previous_response_id',
        'prompt_cache_retention',
      ])
        assert.equal(name in wire.body, false)
      assert.ok(!wire.body.input.some((item) => item.role === 'system'))
      assert.ok(!wire.body.tools?.length)
    }

    remote.responseError = 'subscription_sharing_usage_limit_exceeded'
    const failed = await server.send(conversation.id, '测试用量不足')
    assert.equal(failed.run.status, 'failed')
    assert.equal(failed.run.errorCode, 'quota_exceeded')
    assert.doesNotMatch(failed.run.error, /plan-access|sk-must-not/)

    remote.responseError = 'incomplete'
    const incomplete = await server.send(conversation.id, '测试截断流')
    assert.equal(incomplete.run.status, 'failed')
    assert.equal(incomplete.messages.at(-1).status, 'interrupted')
    assert.ok(incomplete.messages.at(-1).content.length > 0)
  },
)

test(
  'multiple ChatGPT accounts isolate probes, reauthorization, bindings and deletion retries',
  { timeout: 30_000 },
  async (t) => {
    const { remote, server } = await oauthServer(t)
    const accountId = await loginHttpAccount(server, remote)
    await server.json('/model', 'PUT', { instanceId: accountId, modelId: remote.modelId })
    const conversation = await server.json('/conversations', 'POST')
    const first = await server.send(conversation.id, '你好，请记住这个问候')
    assert.equal(first.run.status, 'completed', first.run.error)

    const anotherId = await loginHttpAccount(server, remote, { subject: 'another-account' })
    const accounts = (await server.json('/model-providers')).instances
    const firstAccount = accounts.find(({ id }) => id === accountId)
    const anotherAccount = accounts.find(({ id }) => id === anotherId)
    assert.notEqual(firstAccount.name, anotherAccount.name)
    assert.match(firstAccount.name, /test@example.com/)
    assert.match(anotherAccount.name, /test@example.com/)
    assert.equal((await server.json('/model-providers')).defaultSelection.instanceId, accountId)
    assert.equal((await server.json(`/model-providers/${anotherId}/models`)).length, 1)

    const conversationsBeforeProbe = await server.json('/conversations')
    remote.holdResponse = true
    const probe = server.request(`/model-providers/${anotherId}/test`, 'POST', {
      modelId: remote.modelId,
    })
    try {
      for (let i = 0; i < 200 && !remote.responseGate; i++) await delay(10)
      assert.ok(remote.responseGate)
      assert.equal(
        (await server.request(`/model-providers/${anotherId}/auth/attempts`, 'POST')).status,
        409,
      )
      assert.equal(
        (await server.request(`/model-providers/${anotherId}/auth/logout`, 'POST')).status,
        409,
      )
      const busy = await server.json('/model-providers')
      assert.equal(busy.instances.find(({ id }) => id === anotherId).status, 'busy')
      assert.equal(busy.instances.find(({ id }) => id === accountId).status, 'connected')
      const otherLogin = await beginHttpLogin(server, accountId)
      const authorizing = await server.json('/model-providers')
      assert.equal(authorizing.instances.find(({ id }) => id === accountId).status, 'authorizing')
      assert.equal((await server.json('/meta')).configured, false)
      await server.request(`/model-auth-attempts/${otherLogin.id}/cancel`, 'POST')
      assert.equal((await server.json('/meta')).configured, true)
    } finally {
      remote.responseGate?.resolve()
      remote.holdResponse = false
    }
    assert.equal((await probe).status, 204)
    remote.responseGate = null
    assert.deepEqual(await server.json('/conversations'), conversationsBeforeProbe)
    assert.equal((await server.json('/model-providers')).defaultSelection.instanceId, accountId)
    const anotherAuthorization = remote.requests.at(-1).authorization
    assert.notEqual(anotherAuthorization, remote.requests[0].authorization)

    await server.json('/model', 'PUT', { instanceId: anotherId, modelId: remote.modelId })
    assert.equal(
      (await server.json('/meta')).model.provider,
      `ChatGPT · test@example.com · ${anotherId.slice(0, 8)}`,
    )
    const originalBound = await server.send(conversation.id, '默认账号切换后仍使用原账号')
    assert.equal(originalBound.run.status, 'completed')
    assert.equal(originalBound.run.target.instanceId, accountId)
    assert.equal(remote.requests.at(-1).authorization, remote.requests[0].authorization)

    const anotherConversation = await server.json('/conversations', 'POST')
    assert.equal(
      (await server.send(anotherConversation.id, 'A separate account conversation')).run.status,
      'completed',
    )
    assert.equal(remote.requests.at(-1).authorization, anotherAuthorization)
    assert.doesNotMatch(JSON.stringify(remote.requests.at(-1).body.input), /你好，请记住这个问候/)

    const selected = await server.json('/model', 'PUT', {
      instanceId: accountId,
      modelId: remote.modelId,
    })
    assert.deepEqual(selected.defaultSelection, {
      instanceId: accountId,
      modelId: remote.modelId,
    })
    assert.equal((await server.send(conversation.id, '切回原账户继续')).run.status, 'completed')
    assert.equal(remote.requests.at(-1).authorization, remote.requests[0].authorization)
    assert.match(JSON.stringify(remote.requests.at(-1).body.input), /你好，请记住这个问候/)
    assert.equal(remote.calls, 5)

    const state = await server.json('/model-providers')
    assert.deepEqual(state.defaultSelection, { instanceId: accountId, modelId: remote.modelId })
    assert.equal(state.instances.filter(({ kind }) => kind === 'chatgpt').length, 2)
    assert.deepEqual(await server.json(`/model-providers/${accountId}/auth/logout`, 'POST'), {
      revoked: true,
    })
    assert.equal((await server.json('/meta')).configured, false)

    const save = ProtectedFile.prototype.save
    const failModelSave = t.mock.method(ProtectedFile.prototype, 'save', function (value) {
      return value.version === 4
        ? Promise.reject(new Error('injected model save failure'))
        : save.call(this, value)
    })
    assert.equal((await server.request(`/model-providers/${accountId}`, 'DELETE')).status, 500)
    failModelSave.mock.restore()
    const afterModelFailure = await server.json('/model-providers')
    assert.equal(afterModelFailure.defaultSelection.instanceId, accountId)
    assert.ok(afterModelFailure.instances.some(({ id }) => id === accountId))

    const failAccountSave = t.mock.method(ProtectedFile.prototype, 'save', function (value) {
      return value.version === 2 && !value.profiles.some(({ id }) => id === accountId)
        ? Promise.reject(new Error('injected account save failure'))
        : save.call(this, value)
    })
    assert.equal((await server.request(`/model-providers/${accountId}`, 'DELETE')).status, 500)
    failAccountSave.mock.restore()
    const afterAccountFailure = await server.json('/model-providers')
    assert.equal(afterAccountFailure.defaultSelection, null)
    assert.ok(afterAccountFailure.instances.some(({ id }) => id === accountId))

    assert.equal((await server.request(`/model-providers/${accountId}`, 'DELETE')).status, 200)
    const remaining = await server.json('/model-providers')
    assert.equal(
      remaining.instances.some(({ id }) => id === accountId),
      false,
    )
    assert.equal(remaining.instances.find(({ id }) => id === anotherId).status, 'connected')
  },
)

test(
  'concurrent ChatGPT runs cancel only the logged-out account and probes isolate account failures',
  { timeout: 30_000 },
  async (t) => {
    const { remote, server } = await oauthServer(t)
    const firstId = await loginHttpAccount(server, remote, { subject: 'first-account' })
    const secondId = await loginHttpAccount(server, remote, { subject: 'second-account' })

    remote.holdResponse = true
    const startHeld = async (instanceId) => {
      const conversation = await server.json('/conversations', 'POST', {
        selection: { instanceId, modelId: remote.modelId },
      })
      const run = await server.json(`/conversations/${conversation.id}/runs`, 'POST', {
        message: 'concurrent',
        requestId: crypto.randomUUID(),
        expectedTarget: { instanceId, modelId: remote.modelId },
      })
      for (let i = 0; i < 100; i++) {
        if (
          remote.requests.length &&
          remote.requests
            .at(-1)
            .body.input.some((item) => JSON.stringify(item).includes('concurrent')) &&
          remote.responseGate
        )
          break
        await delay(20)
      }
      return { conversation, run }
    }
    const held = await startHeld(firstId)
    const heldGate = remote.responseGate
    remote.responseGate = null
    const independent = await startHeld(secondId)
    assert.ok(remote.responseGate)
    assert.notEqual(remote.requests.at(-1).authorization, remote.requests.at(-2).authorization)

    await server.json(`/model-providers/${firstId}/auth/logout`, 'POST')
    assert.equal(
      (await server.json(`/conversations/${held.conversation.id}`)).run.status,
      'cancelled',
    )
    assert.equal(
      (await server.json(`/conversations/${independent.conversation.id}`)).run.status,
      'running',
    )
    heldGate.resolve()
    remote.responseGate.resolve()
    await (await server.request(`/runs/${independent.run.id}/events`)).text()
    assert.equal(
      (await server.json(`/conversations/${independent.conversation.id}`)).run.status,
      'completed',
    )
    assert.equal(remote.calls, 2)

    remote.holdResponse = false
    remote.responseGate = null
    const thirdId = await loginHttpAccount(server, remote, { subject: 'third-account' })
    remote.responseError = 'subscription_sharing_invalid_user'
    const invalid = await server.request(`/model-providers/${secondId}/test`, 'POST', {
      modelId: remote.modelId,
    })
    assert.equal(invalid.status, 503)
    assert.equal((await invalid.json()).error.code, 'auth_required')
    let accountsAfterProbe = (await server.json('/model-providers')).instances
    assert.equal(accountsAfterProbe.find(({ id }) => id === secondId).status, 'reauth_required')
    assert.equal(accountsAfterProbe.find(({ id }) => id === thirdId).status, 'connected')

    remote.responseError = 'chatpass_v2_scope_not_authorized'
    const missingPermission = await server.request(`/model-providers/${thirdId}/test`, 'POST', {
      modelId: remote.modelId,
    })
    assert.equal(missingPermission.status, 503)
    assert.equal((await missingPermission.json()).error.code, 'permission_missing')
    accountsAfterProbe = (await server.json('/model-providers')).instances
    assert.equal(accountsAfterProbe.find(({ id }) => id === thirdId).planUsage, false)
  },
)

test(
  'ChatGPT authorization never changes the selected API connection; selection failure keeps the previous target',
  { timeout: 40_000 },
  async (t) => {
    const remote = await modelProvider(t)
    const oauth = await oauthFixture(t)
    const server = await integrationServer(t, {
      prefix: 'learn-electron-mixed-auth-',
      chatgptOAuth: oauth.oauth,
    })
    const entry = await saveEndpoint(server, `${remote.url}/v1`)
    await server.json('/model', 'PUT', {
      instanceId: entry.id,
      modelId: entry.models[0].id,
    })
    let attempt = await beginHttpLogin(server)
    assert.equal(
      (await server.json('/model-providers')).defaultSelection?.instanceId,
      entry.id,
      'Starting login preserves the saved selection',
    )
    assert.equal(
      (await server.json('/meta')).configured,
      true,
      'Another instance remains ready while authorizing',
    )
    await server.request(`/model-auth-attempts/${attempt.id}/cancel`, 'POST')
    await waitHttpLogin(server, attempt.id, 'cancelled')
    assert.equal((await server.json('/meta')).configured, true)
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)

    oauth.tokenError = 'invalid_grant'
    attempt = await beginHttpLogin(server)
    await oauth.authorize(attempt)
    await waitHttpLogin(server, attempt.id, 'failed')
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)
    assert.equal((await server.json('/meta')).configured, true)
    oauth.tokenError = null

    const exchange = Promise.withResolvers()
    const exchanging = Promise.withResolvers()
    oauth.delayExchange = () => {
      exchanging.resolve()
      return exchange.promise
    }
    attempt = await beginHttpLogin(server)
    await oauth.authorize(attempt)
    await exchanging.promise
    await server.request(`/model-auth-attempts/${attempt.id}/cancel`, 'POST')
    exchange.resolve()
    oauth.delayExchange = null
    await server.reopen()
    assert.equal(
      (await server.json('/model-providers')).defaultSelection?.instanceId,
      entry.id,
      'A late exchange cannot activate its cancelled connection',
    )

    const begin = ChatGPTProvider.prototype.beginLogin
    const shortLogin = t.mock.method(ChatGPTProvider.prototype, 'beginLogin', function (profileId) {
      return begin.call(this, profileId, 25)
    })
    attempt = await beginHttpLogin(server)
    await waitHttpLogin(server, attempt.id, 'expired')
    shortLogin.mock.restore()
    await server.reopen()
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)
    assert.equal((await server.json('/meta')).configured, true)

    const accountId = await loginHttpAccount(server, oauth)
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)
    assert.equal((await server.json('/meta')).authMode, undefined)
    const save = ProtectedFile.prototype.save
    const rejectSelection = t.mock.method(ProtectedFile.prototype, 'save', function (state) {
      return state.defaultSelection?.instanceId === accountId
        ? Promise.reject(new Error('private-selection-error'))
        : save.call(this, state)
    })
    attempt = await beginHttpLogin(server, accountId)
    await oauth.authorize(attempt)
    const signedIn = await waitHttpLogin(server, attempt.id, 'completed')
    assert.equal(signedIn.error, undefined)
    const rejected = await server.request('/model', 'PUT', {
      instanceId: accountId,
      modelId: oauth.modelId,
    })
    assert.equal(rejected.status, 500)
    assert.doesNotMatch(await rejected.text(), /private-selection-error/)
    rejectSelection.mock.restore()
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)
    assert.equal((await server.json('/meta')).configured, true)
    await server.json('/model', 'PUT', { instanceId: accountId, modelId: oauth.modelId })
    assert.equal(
      (await server.json('/meta')).authMode,
      'chatgpt',
      'Durable OAuth credentials remain usable after selection persistence fails',
    )
  },
)

test(
  'logging out of an inactive ChatGPT account leaves API-key generation running',
  { timeout: 30_000 },
  async (t) => {
    const remote = await modelProvider(t)
    const oauth = await oauthFixture(t)
    const server = await integrationServer(t, {
      prefix: 'learn-electron-mixed-logout-',
      chatgptOAuth: oauth.oauth,
    })
    const accountId = await loginHttpAccount(server, oauth)
    const entry = await saveEndpoint(server, `${remote.url}/v1`)
    await server.json('/model', 'PUT', {
      instanceId: entry.id,
      modelId: entry.models[0].id,
    })
    remote.hold = true
    const conversation = await server.json('/conversations', 'POST')
    const run = await server.json(`/conversations/${conversation.id}/runs`, 'POST', {
      message: 'Keep generating',
      requestId: 'inactive-logout',
      expectedTarget: { instanceId: entry.id, modelId: entry.models[0].id },
    })
    for (let i = 0; i < 200 && !remote.gate; i++) await delay(10)
    assert.ok(remote.gate)
    const logout = await server.json(`/model-providers/${accountId}/auth/logout`, 'POST')
    assert.equal(logout.revoked, true)
    assert.equal((await server.json(`/conversations/${conversation.id}`)).run.status, 'running')
    remote.gate.resolve()
    await (await server.request(`/runs/${run.id}/events`)).text()
    assert.equal((await server.json(`/conversations/${conversation.id}`)).run.status, 'completed')
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)

    mockOpenAIOrigin(t, oauth.issuer)
    await loginHttpAccount(server, oauth, { instanceId: accountId })
    assert.equal((await server.json('/model-providers')).defaultSelection?.instanceId, entry.id)
    await server.json('/model', 'PUT', { instanceId: accountId, modelId: oauth.modelId })
    oauth.holdResponse = true
    const chatGPTConversation = await server.json('/conversations', 'POST')
    const chatGPTRun = await server.json(`/conversations/${chatGPTConversation.id}/runs`, 'POST', {
      message: 'Stop this ChatGPT reply',
      requestId: 'active-chatgpt-logout',
      expectedTarget: { instanceId: accountId, modelId: oauth.modelId },
    })
    for (let i = 0; i < 200 && !oauth.responseGate; i++) await delay(10)
    assert.ok(oauth.responseGate)
    await server.json(`/model-providers/${accountId}/auth/logout`, 'POST')
    oauth.responseGate.resolve()
    await (await server.request(`/runs/${chatGPTRun.id}/events`)).text()
    assert.equal(
      (await server.json(`/conversations/${chatGPTConversation.id}`)).run.status,
      'cancelled',
    )
  },
)

test(
  'server shutdown waits for logout before allowing a new owner to save accounts',
  { timeout: 30_000 },
  async (t) => {
    const dataDir = await mkdtemp(join(tmpdir(), 'learn-electron-logout-close-'))
    const stopping = Promise.withResolvers()
    const stopEntered = Promise.withResolvers()
    const revoking = Promise.withResolvers()
    const finishRevocation = Promise.withResolvers()
    let server, logout, closing
    const release = () => {
      stopping.resolve()
      finishRevocation.resolve()
    }
    t.signal.addEventListener('abort', release, { once: true })
    t.after(async () => {
      release()
      await Promise.allSettled([logout, closing])
      await server?.close()
      assert.equal(dirname(resolve(dataDir)), resolve(tmpdir()))
      await rm(dataDir, { recursive: true, force: true, maxRetries: 5 })
    })

    const storage = new ConnectionStorage(dataDir)
    const state = await storage.load()
    const firstId = crypto.randomUUID()
    const secondId = crypto.randomUUID()
    const tokens = (accessToken) => ({
      accessToken,
      refreshToken: `refresh-${accessToken}`,
      expiresAt: Date.now() + 300_000,
      scopes: [PLAN_SCOPE],
    })
    state.profiles.push(
      { id: firstId, clientId: 'first-client', tokens: tokens('first'), models: [] },
      { id: secondId, clientId: 'second-client', tokens: tokens('second'), models: [] },
    )
    await storage.save(state)
    const oauth = new ChatGPTOAuth()
    t.mock.method(ChatService.prototype, 'cancelAll', async () => {
      stopEntered.resolve()
      await stopping.promise
    })
    t.mock.method(oauth, 'revoke', async () => {
      revoking.resolve()
      await finishRevocation.promise
    })
    server = await integrationServer(t, { dataDir, chatgptOAuth: oauth })
    logout = server
      .request(`/model-providers/${firstId}/auth/logout`, 'POST')
      .catch(() => undefined)
    await stopEntered.promise
    let closed = false
    closing = server.close().then(() => {
      closed = true
    })
    try {
      await nextTurn()
      assert.equal(closed, false)
      stopping.resolve()
      await Promise.race([
        revoking.promise,
        logout.then(() => {
          throw new Error('logout ended before revocation')
        }),
      ])
      await nextTurn()
      assert.equal(closed, false)
      finishRevocation.resolve()
      await closing
      await logout
      await server.reopen()
      const result = await server.json('/model-providers', 'POST', { kind: 'chatgpt' })
      const newId = result.instances.at(-1).id
      const saved = await storage.load()
      assert.equal(saved.profiles.find(({ id }) => id === firstId).tokens, undefined)
      assert.equal(saved.profiles.find(({ id }) => id === secondId).tokens.accessToken, 'second')
      assert.ok(saved.profiles.some(({ id }) => id === newId))
    } finally {
      release()
    }
  },
)
