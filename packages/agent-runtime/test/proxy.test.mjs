import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { describe } from 'node:test'
import { promisify } from 'node:util'
import { isLoopbackHost, parsePacProxy } from '../src/network.ts'

test('parsePacProxy and isLoopbackHost handle PAC directives and loopback addresses', () => {
  assert.equal(parsePacProxy('DIRECT'), null)
  assert.equal(parsePacProxy(''), null)
  assert.equal(parsePacProxy('DIRECT; PROXY 127.0.0.1:7890'), null)
  assert.equal(parsePacProxy('PROXY 127.0.0.1:7890; DIRECT'), 'http://127.0.0.1:7890')
  assert.equal(parsePacProxy('  http   [::1]:7890 ; DIRECT '), 'http://[::1]:7890')
  assert.equal(parsePacProxy('HTTPS proxy.example.com:8443'), 'https://proxy.example.com:8443')
  assert.equal(parsePacProxy('SOCKS5 127.0.0.1:7891'), 'socks5://127.0.0.1:7891')
  assert.equal(parsePacProxy('SOCKS 127.0.0.1:7891'), 'socks5://127.0.0.1:7891')
  assert.equal(
    parsePacProxy('SOCKS4 127.0.0.1:1080; QUIC proxy.example:443; PROXY 127.0.0.1:7890'),
    'http://127.0.0.1:7890',
  )
  assert.equal(parsePacProxy('PROXY 127.0.0.1:7890/path'), null)
  assert.equal(parsePacProxy('PROXY user:pass@127.0.0.1:7890'), null)

  assert.equal(isLoopbackHost('localhost'), true)
  assert.equal(isLoopbackHost('sub.localhost.'), true)
  assert.equal(isLoopbackHost('127.0.0.1'), true)
  assert.equal(isLoopbackHost('127.255.0.1'), true)
  assert.equal(isLoopbackHost('[::1]'), true)
  assert.equal(isLoopbackHost('::1'), true)
  assert.equal(isLoopbackHost('[::ffff:7f00:1]'), true)
  assert.equal(isLoopbackHost('api.openai.com'), false)
  assert.equal(isLoopbackHost('192.168.1.1'), false)
})

describe('runtime proxy subprocesses', { concurrency: 3 }, () => {
  test(
    'Pi initialization preserves environment proxy routing and loopback bypass',
    { timeout: 30_000 },
    async (t) => {
      const dataDir = await mkdtemp(join(tmpdir(), 'ashore-proxy-'))
      const sockets = new Set()
      let proxied = 0
      let bypassed = 0
      const reply = (response, text) => {
        response.writeHead(200, { 'Content-Type': 'text/plain' })
        response.end(text)
      }
      const tunnel = createServer((_request, response) => reply(response, 'proxy'))
      const proxy = createServer((_request, response) => {
        proxied++
        reply(response, 'proxy')
      })
      // Node's built-in proxy tunnels HTTP; Undici 8 can send absolute-form HTTP.
      proxy.on('connect', (_request, socket, head) => {
        proxied++
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) socket.unshift(head)
        tunnel.emit('connection', socket)
      })
      proxy.on('connection', (socket) => {
        sockets.add(socket)
        socket.once('close', () => sockets.delete(socket))
      })
      const local = createServer((_request, response) => {
        bypassed++
        reply(response, 'loopback')
      })
      t.after(async () => {
        for (const socket of sockets) socket.destroy()
        await Promise.all([proxy, local].map((server) => new Promise((done) => server.close(done))))
        assert.equal(dirname(resolve(dataDir)), resolve(tmpdir()))
        await rm(dataDir, { recursive: true, force: true })
      })
      await Promise.all(
        [proxy, local].map((server) => new Promise((done) => server.listen(0, '127.0.0.1', done))),
      )
      const proxyUrl = `http://127.0.0.1:${proxy.address().port}`
      const source = `
    import assert from 'node:assert/strict'
    const remote = 'http://proxy-route.invalid/probe'
    const read = async (url) => (await fetch(url, { signal: AbortSignal.timeout(5000) })).text()
    await assert.doesNotReject(async () => assert.equal(await read(remote), 'proxy'), 'proxy must work before Pi initialization')
    const { createPiEngine } = await import(${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)})
    const engine = await createPiEngine({ dataDir: process.env.PI_TEST_DATA_DIR })
    try {
      await assert.doesNotReject(async () => assert.equal(await read(remote), 'proxy'), 'Pi initialization must preserve the proxy')
      assert.equal(await read(process.env.PI_TEST_LOCAL_URL), 'loopback')
    } finally { await engine.close() }
  `
      await promisify(execFile)(process.execPath, ['--input-type=module', '-e', source], {
        timeout: 25_000,
        env: {
          ...process.env,
          NODE_USE_ENV_PROXY: '1',
          HTTP_PROXY: proxyUrl,
          HTTPS_PROXY: proxyUrl,
          NO_PROXY: 'localhost,127.0.0.1,::1',
          http_proxy: proxyUrl,
          https_proxy: proxyUrl,
          no_proxy: 'localhost,127.0.0.1,::1',
          PI_TEST_DATA_DIR: dataDir,
          PI_TEST_LOCAL_URL: `http://127.0.0.1:${local.address().port}/health`,
        },
      })
      assert.equal(proxied, 2)
      assert.equal(bypassed, 1)
    },
  )

  test(
    'configureRuntimeNetwork enforces proxy routing, loopback bypass and redirect rejection before Pi loads',
    { timeout: 20_000 },
    async (t) => {
      const sockets = new Set()
      let proxied = 0
      let bypassed = 0
      const reply = (response, text) => {
        response.writeHead(200, { 'Content-Type': 'text/plain' })
        response.end(text)
      }
      const proxy = createServer((_request, response) => {
        proxied++
        reply(response, 'proxy')
      })
      proxy.on('connection', (socket) => {
        sockets.add(socket)
        socket.once('close', () => sockets.delete(socket))
      })
      const local = createServer((request, response) => {
        bypassed++
        if (request.url === '/redirect') {
          response.writeHead(302, { Location: 'http://127.0.0.1/blocked' })
          response.end()
          return
        }
        reply(response, 'loopback')
      })
      t.after(async () => {
        for (const socket of sockets) socket.destroy()
        await Promise.all([proxy, local].map((server) => new Promise((done) => server.close(done))))
      })
      await Promise.all(
        [proxy, local].map((server) => new Promise((done) => server.listen(0, '127.0.0.1', done))),
      )
      const proxyUrl = `http://127.0.0.1:${proxy.address().port}`
      const localBase = `http://127.0.0.1:${local.address().port}`
      const source = `
    import assert from 'node:assert/strict'
    const { configureRuntimeNetwork } = await import(${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)})
    await configureRuntimeNetwork()
    const read = async (url) => (await fetch(url, { signal: AbortSignal.timeout(5000) })).text()
    assert.equal(await read('http://proxy-route.invalid/probe'), 'proxy')
    assert.equal(await read(${JSON.stringify(`${localBase}/health`)}), 'loopback')
    await assert.rejects(fetch(${JSON.stringify(`${localBase}/redirect`)}, { signal: AbortSignal.timeout(5000) }))
  `
      await promisify(execFile)(process.execPath, ['--input-type=module', '-e', source], {
        timeout: 15_000,
        env: {
          ...process.env,
          HTTP_PROXY: proxyUrl,
          HTTPS_PROXY: proxyUrl,
          NO_PROXY: 'localhost,127.0.0.1,::1',
          http_proxy: proxyUrl,
          https_proxy: proxyUrl,
          no_proxy: 'localhost,127.0.0.1,::1',
        },
      })
      assert.equal(proxied, 1)
      assert.equal(bypassed, 2)
    },
  )

  test(
    'configureRuntimeNetwork routes through dynamic resolveProxy across Pi init, hot-switches, aborts and keeps env precedence',
    { timeout: 30_000 },
    async (t) => {
      const dataDir = await mkdtemp(join(tmpdir(), 'ashore-sysproxy-'))
      const sockets = new Set()
      const hits = { proxyA: 0, proxyB: 0, local: 0 }
      const reply = (response, text) => {
        response.writeHead(200, { 'Content-Type': 'text/plain' })
        response.end(text)
      }
      const makeProxy = (name) => {
        const server = createServer((request, response) => {
          hits[name]++
          if (request.url?.includes('/redirect')) {
            response.writeHead(302, { Location: 'http://other.invalid/leak' })
            response.end()
            return
          }
          reply(response, name)
        })
        server.on('connection', (socket) => {
          sockets.add(socket)
          socket.once('close', () => sockets.delete(socket))
        })
        return server
      }
      const proxyA = makeProxy('proxyA')
      const proxyB = makeProxy('proxyB')
      const local = createServer((_request, response) => {
        hits.local++
        reply(response, 'loopback')
      })
      t.after(async () => {
        for (const socket of sockets) socket.destroy()
        await Promise.all(
          [proxyA, proxyB, local].map((server) => new Promise((done) => server.close(done))),
        )
        assert.equal(dirname(resolve(dataDir)), resolve(tmpdir()))
        await rm(dataDir, { recursive: true, force: true })
      })
      await Promise.all(
        [proxyA, proxyB, local].map(
          (server) => new Promise((done) => server.listen(0, '127.0.0.1', done)),
        ),
      )
      const portA = proxyA.address().port
      const portB = proxyB.address().port
      const localBase = `http://127.0.0.1:${local.address().port}`
      const cleanEnv = { ...process.env }
      for (const key of [
        'HTTP_PROXY',
        'HTTPS_PROXY',
        'NO_PROXY',
        'http_proxy',
        'https_proxy',
        'no_proxy',
      ]) {
        delete cleanEnv[key]
      }
      const source = `
    import assert from 'node:assert/strict'
    import { setTimeout as delay } from 'node:timers/promises'
    const { configureRuntimeNetwork, createPiEngine } = await import(${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)})
    const seen = []
    let current = 'PROXY 127.0.0.1:${portA}; DIRECT'
    let holdGate = null
    await configureRuntimeNetwork({
      async resolveProxy(url) {
        seen.push(url)
        if (holdGate) await holdGate.promise
        return current
      },
    })
    const read = async (url, init) => (await fetch(url, { signal: AbortSignal.timeout(5000), ...init })).text()
    // Query parameters and request paths must never leak to resolveProxy.
    assert.equal(await read('http://proxy-route.invalid/probe?api_key=secret'), 'proxyA')
    assert.deepEqual(seen, ['http://proxy-route.invalid/'])
    // Redirect interception remains active through dynamic system proxy.
    await assert.rejects(fetch('http://proxy-route.invalid/redirect', { signal: AbortSignal.timeout(5000) }))
    // Loopback bypasses both proxy and resolveProxy.
    const beforeLoopback = seen.length
    assert.equal(await read(${JSON.stringify(`${localBase}/health`)}), 'loopback')
    assert.equal(seen.length, beforeLoopback)
    assert.ok(seen.every((url) => url === 'http://proxy-route.invalid/'))
    // Pi initialization reapplies global dispatcher while keeping the system proxy resolver.
    const engine = await createPiEngine({ dataDir: process.env.PI_TEST_DATA_DIR })
    try {
      await delay(2_100)
      current = 'PROXY 127.0.0.1:${portB}'
      assert.equal(await read('http://proxy-route.invalid/after-pi', { redirect: 'manual' }), 'proxyB')
      // Abort while proxy lookup is still pending must reject immediately and skip network dispatch.
      holdGate = Promise.withResolvers()
      const controller = new AbortController()
      const aborted = fetch('http://abort-probe.invalid/aborted', { signal: controller.signal })
      await delay(10)
      controller.abort(new Error('caller cancelled'))
      await assert.rejects(aborted)
      holdGate.resolve()
      holdGate = null
      await delay(20)
    } finally {
      await engine.close()
    }
  `
      await promisify(execFile)(process.execPath, ['--input-type=module', '-e', source], {
        timeout: 25_000,
        env: { ...cleanEnv, PI_TEST_DATA_DIR: dataDir },
      })
      // Explicit HTTP_PROXY environment variable takes precedence over resolveProxy at startup.
      const envOverrideSource = `
    import assert from 'node:assert/strict'
    const { configureRuntimeNetwork } = await import(${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)})
    await configureRuntimeNetwork({
      async resolveProxy() {
        throw new Error('resolveProxy must not be called when HTTP_PROXY is set')
      },
    })
    const text = await (await fetch('http://env-override.invalid/probe', { signal: AbortSignal.timeout(5000) })).text()
    assert.equal(text, 'proxyA')
  `
      await promisify(execFile)(
        process.execPath,
        ['--input-type=module', '-e', envOverrideSource],
        {
          timeout: 15_000,
          env: { ...cleanEnv, HTTP_PROXY: `http://127.0.0.1:${portA}` },
        },
      )
      assert.equal(hits.proxyA, 3)
      assert.equal(hits.proxyB, 1)
      assert.equal(hits.local, 1)
    },
  )
})
