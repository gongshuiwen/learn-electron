import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { desktopFixture } from './helpers/electron.mjs'

async function startMockProxy(t, modelId) {
  const requests = []
  const connectTargets = []
  const sockets = new Set()
  const server = createServer((request, response) => {
    requests.push(request.url ?? '')
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: modelId }] }))
  })
  server.on('connect', (request, socket) => {
    connectTargets.push(request.url ?? '')
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(async () => {
    for (const socket of sockets) socket.destroy()
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  })
  return { port: server.address().port, requests, connectTargets }
}

test(
  'Electron backend follows system proxy changes, bypasses loopback and routes ChatGPT OAuth callback exchange',
  { timeout: 60_000 },
  async (t) => {
    const proxyA = await startMockProxy(t, 'proxy-a-model')
    const proxyB = await startMockProxy(t, 'proxy-b-model')
    const localHits = []
    const localOrigin = createServer((request, response) => {
      localHits.push(request.url ?? '')
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'local-direct-model' }] }))
    })
    await new Promise((done) => localOrigin.listen(0, '127.0.0.1', done))
    t.after(async () => {
      localOrigin.closeAllConnections()
      await new Promise((done) => localOrigin.close(done))
    })

    const { launch } = await desktopFixture(t, 'system-proxy', {
      APP_ENGINE: 'pi',
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      NO_PROXY: '',
      http_proxy: '',
      https_proxy: '',
      no_proxy: '',
    })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(10_000)

    const setProxy = (port) =>
      desktop.evaluate(
        ({ session }, targetPort) =>
          session.defaultSession.setProxy({
            mode: 'fixed_servers',
            proxyRules: `http=127.0.0.1:${targetPort};https=127.0.0.1:${targetPort}`,
          }),
        port,
      )
    await setProxy(proxyA.port)

    const api = (path, method = 'GET', body) =>
      page.evaluate(
        async ({ path, method, body }) => {
          const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1${path}`, {
            method,
            ...(body === undefined
              ? {}
              : {
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(body),
                }),
          })
          return { status: response.status, body: await response.json() }
        },
        { path, method, body },
      )

    const remoteCreated = await api('/model-providers', 'POST', {
      name: 'Remote Via Proxy',
      protocol: 'openai-chat',
      baseUrl: 'http://proxy-route.invalid/v1',
      authentication: 'none',
      models: [{ id: 'seed-model' }],
    })
    assert.equal(remoteCreated.status, 201)
    const remoteId = remoteCreated.body.instances
      .filter((item) => item.kind === 'endpoint')
      .at(-1).id

    const firstRefresh = await api(`/model-providers/${remoteId}/models/refresh`, 'POST')
    assert.equal(firstRefresh.status, 200)
    assert.ok(firstRefresh.body.some((model) => model.id === 'proxy-a-model'))
    assert.equal(proxyA.requests.length, 1)

    const localCreated = await api('/model-providers', 'POST', {
      name: 'Local Loopback',
      protocol: 'openai-chat',
      baseUrl: `http://127.0.0.1:${localOrigin.address().port}/v1`,
      authentication: 'none',
      models: [{ id: 'seed-local' }],
    })
    assert.equal(localCreated.status, 201)
    const localId = localCreated.body.instances.filter((item) => item.kind === 'endpoint').at(-1).id

    const localRefresh = await api(`/model-providers/${localId}/models/refresh`, 'POST')
    assert.equal(localRefresh.status, 200)
    assert.ok(localRefresh.body.some((model) => model.id === 'local-direct-model'))
    assert.equal(localHits.length, 1)
    assert.equal(proxyA.requests.length, 1)

    // Switch Electron's proxy configuration at runtime and verify the backend picks it up without restart.
    await setProxy(proxyB.port)
    let switched = false
    for (let attempt = 0; attempt < 20; attempt++) {
      await delay(250)
      const nextRefresh = await api(`/model-providers/${remoteId}/models/refresh`, 'POST')
      assert.equal(nextRefresh.status, 200)
      if (nextRefresh.body.some((model) => model.id === 'proxy-b-model')) {
        switched = true
        break
      }
    }
    assert.equal(switched, true, 'Expected backend to pick up updated system proxy without restart')
    assert.ok(proxyB.requests.length >= 1)

    // Verify ChatGPT OAuth loopback callback succeeds and its outbound token exchange routes through the proxy.
    const chatgptCreated = await api('/model-providers', 'POST', { kind: 'chatgpt' })
    assert.equal(chatgptCreated.status, 201)
    const chatgptId = chatgptCreated.body.instances
      .filter((item) => item.kind === 'chatgpt')
      .at(-1).id

    const loginAttempt = await api(`/model-providers/${chatgptId}/auth/attempts`, 'POST')
    assert.equal(loginAttempt.status, 201)
    const authParams = new URL(loginAttempt.body.authorizationUrl).searchParams
    const callbackUrl = new URL(authParams.get('redirect_uri'))
    assert.equal(callbackUrl.hostname, '127.0.0.1')
    callbackUrl.search = new URLSearchParams({
      code: 'proxy-test-code',
      state: authParams.get('state'),
      client_id: 'oaiapp_proxy_test',
    }).toString()

    const callbackResponse = await fetch(callbackUrl, { signal: AbortSignal.timeout(5000) })
    assert.equal(callbackResponse.status, 200)

    let attemptResult
    for (let i = 0; i < 60; i++) {
      const polled = await api(`/model-auth-attempts/${loginAttempt.body.id}`)
      assert.equal(polled.status, 200)
      if (polled.body.status !== 'pending') {
        attemptResult = polled.body
        break
      }
      await delay(100)
    }
    assert.equal(attemptResult?.status, 'failed')
    assert.ok(
      proxyB.connectTargets.includes('auth.openai.com:443'),
      `Expected OAuth token exchange to tunnel through system proxy, saw: ${JSON.stringify(proxyB.connectTargets)}`,
    )
  },
)
