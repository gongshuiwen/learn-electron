import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { createMcpManager, mcpToolRequiresApproval } from '../src/index.ts'
import { mcpToolAllowedInMode } from '../src/contracts/index.ts'
import { buildMcpStdioEnv, truncateUtf8Middle } from '../src/mcp/index.ts'
import { createMcpToolName } from '../src/pi/mcp-tools.ts'

async function tempDirectory(t, prefix) {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith(prefix))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  return directory
}

async function writeStdioMcpFixture(directory) {
  const script = join(directory, 'stdio-mcp.mjs')
  await writeFile(
    script,
    `
import { createInterface } from 'node:readline'

const rl = createInterface({ input: process.stdin })
function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\\n')
}
rl.on('line', (line) => {
  if (!line.trim()) return
  const req = JSON.parse(line)
  if (req.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        protocolVersion: req.params?.protocolVersion ?? '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'fixture-stdio', version: '1.0.0' },
      },
    })
    return
  }
  if (req.method === 'notifications/initialized') return
  if (req.method === 'tools/list') {
    send({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        tools: [
          {
            name: 'echo_env',
            description: 'Return pid, env check, and input text',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' }, repeat: { type: 'integer' } },
            },
            annotations: { readOnlyHint: true },
          },
          {
            name: 'hidden_tool',
            description: 'Disabled by config',
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'slow_tool',
            description: 'Delays to test abort/timeout',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      },
    })
    return
  }
  if (req.method === 'tools/call') {
    const { name, arguments: args = {} } = req.params
    if (name === 'slow_tool') {
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: { content: [{ type: 'text', text: 'slow-done' }] },
        })
      }, 5000)
      return
    }
    const repeat = Number(args.repeat ?? 1)
    const body =
      repeat > 1
        ? String(args.text ?? 'x').repeat(repeat)
        : JSON.stringify({
            pid: process.pid,
            text: args.text ?? '',
            custom: process.env.MCP_CUSTOM_FLAG ?? null,
            leaked: process.env.APP_API_TOKEN ?? null,
          })
    send({
      jsonrpc: '2.0',
      id: req.id,
      result: { content: [{ type: 'text', text: body }] },
    })
  }
})
`,
  )
  return script
}

async function startHttpMcpFixture(t) {
  let receivedAuth = null
  let initializeCount = 0
  let activeSession = 'session-http-1'
  let expireSession = null
  let expireGate = null
  let expiredCalls = 0
  const server = createServer(async (req, res) => {
    receivedAuth = req.headers.authorization ?? null
    if (req.method === 'DELETE') {
      res.writeHead(204).end()
      return
    }
    if (req.method === 'GET') {
      res.writeHead(405).end()
      return
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const msg = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (msg.method === 'initialize') {
      initializeCount++
      activeSession = `session-http-${initializeCount}`
      res
        .writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': activeSession,
        })
        .end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: msg.params?.protocolVersion ?? '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: { name: 'fixture-http', version: '1.0.0' },
            },
          }),
        )
      return
    }
    if (msg.method === 'notifications/initialized') {
      res.writeHead(202).end()
      return
    }
    if (msg.method === 'tools/list') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            tools: [
              {
                name: 'remote_sum',
                description: 'Sum two numbers',
                inputSchema: {
                  type: 'object',
                  properties: { a: { type: 'number' }, b: { type: 'number' } },
                  required: ['a', 'b'],
                },
                annotations: { readOnlyHint: true },
              },
            ],
          },
        }),
      )
      return
    }
    if (msg.method === 'tools/call') {
      const sessionId = req.headers['mcp-session-id']
      if (expireSession && sessionId === expireSession) {
        expiredCalls++
        if (expiredCalls >= expireGate.expected) expireGate.deferred.resolve()
        await expireGate.deferred.promise
        res.writeHead(404, { 'content-type': 'text/plain' }).end('Session expired')
        return
      }
      const { a = 0, b = 0 } = msg.params.arguments ?? {}
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [{ type: 'text', text: String(Number(a) + Number(b)) }],
          },
        }),
      )
      return
    }
    res.writeHead(400).end()
  })
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  t.after(() => new Promise((resolveClose) => server.close(() => resolveClose())))
  const address = server.address()
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    getAuth: () => receivedAuth,
    getInitializeCount: () => initializeCount,
    expireCurrentSession(expectedConcurrentCalls) {
      expireSession = activeSession
      expiredCalls = 0
      expireGate = { expected: expectedConcurrentCalls, deferred: Promise.withResolvers() }
    },
  }
}

test('buildMcpStdioEnv strips host secrets and merges explicit env on Windows and POSIX', () => {
  const baseEnv = {
    SystemRoot: 'C:\\Windows',
    Path: 'C:\\Windows\\System32;C:\\Program Files\\nodejs',
    PATH: '/usr/bin:/bin',
    HOME: '/home/tester',
    APP_API_TOKEN: 'super-secret-token',
    OPENAI_API_KEY: 'sk-should-not-leak',
  }
  const winEnv = buildMcpStdioEnv(
    { CUSTOM_FLAG: 'yes', __proto__: 'bad', constructor: 'bad' },
    baseEnv,
    'win32',
  )
  assert.equal(winEnv.SystemRoot, 'C:\\Windows')
  assert.equal(winEnv.CUSTOM_FLAG, 'yes')
  assert.equal(winEnv.APP_API_TOKEN, undefined)
  assert.equal(winEnv.OPENAI_API_KEY, undefined)
  assert.equal(Object.hasOwn(winEnv, 'constructor'), false)

  const posixEnv = buildMcpStdioEnv({ CUSTOM_FLAG: 'ok' }, baseEnv, 'linux')
  assert.equal(posixEnv.PATH, '/usr/bin:/bin')
  assert.equal(posixEnv.HOME, '/home/tester')
  assert.equal(posixEnv.CUSTOM_FLAG, 'ok')
  assert.equal(posixEnv.APP_API_TOKEN, undefined)
  assert.equal(posixEnv.OPENAI_API_KEY, undefined)
})

test('MCP approval policy and read_only filtering enforce conservative defaults', () => {
  const readOnly = { readOnlyHint: true }
  const readOnlyDestructive = { readOnlyHint: true, destructiveHint: true }
  const unknown = {}

  assert.equal(mcpToolAllowedInMode('read_only', readOnly), true)
  assert.equal(mcpToolAllowedInMode('read_only', readOnlyDestructive), false)
  assert.equal(mcpToolAllowedInMode('read_only', unknown), false)
  assert.equal(mcpToolAllowedInMode('approve', unknown), true)
  assert.equal(mcpToolAllowedInMode(undefined, unknown), true)

  // Always policy requires approval in ordinary chat, approve, and auto_edit; full_auto bypasses.
  assert.equal(mcpToolRequiresApproval('always', undefined, readOnly), true)
  assert.equal(mcpToolRequiresApproval('always', 'auto_edit', readOnly), true)
  assert.equal(mcpToolRequiresApproval('always', 'full_auto', unknown), false)

  // read_only_auto skips approval only for non-destructive readOnlyHint tools.
  assert.equal(mcpToolRequiresApproval('read_only_auto', undefined, readOnly), false)
  assert.equal(mcpToolRequiresApproval('read_only_auto', undefined, readOnlyDestructive), true)
  assert.equal(mcpToolRequiresApproval('read_only_auto', undefined, unknown), true)

  // auto skips approval.
  assert.equal(mcpToolRequiresApproval('auto', undefined, unknown), false)
})

test('createMcpToolName sanitizes names, caps length to 64, and resolves collisions deterministically', () => {
  const taken = new Set(['read_file'])
  const first = createMcpToolName('srv-1', 'My Server!', 'get.weather/v1', taken)
  assert.match(first, /^[A-Za-z0-9_-]{1,64}$/)
  taken.add(first)

  const collided = createMcpToolName('srv-2', 'My Server!', 'get.weather/v1', taken)
  assert.notEqual(collided, first)
  assert.ok(collided.length <= 64)

  const longName = createMcpToolName('srv-3', 'a'.repeat(40), 'b'.repeat(40), taken)
  assert.ok(longName.length <= 64)
  assert.match(longName, /^[A-Za-z0-9_-]{1,64}$/)

  const truncated = truncateUtf8Middle('你好世界'.repeat(100), 256)
  assert.equal(truncated.truncated, true)
  assert.ok(Buffer.byteLength(truncated.text, 'utf8') <= 256)
  assert.equal(truncated.text.includes('\uFFFD'), false)
})

test('McpManager manages Stdio & Streamable HTTP connections, isolates env, truncates output, and cleans up processes', async (t) => {
  const directory = await tempDirectory(t, 'ashore-mcp-mgr-')
  const script = await writeStdioMcpFixture(directory)
  const httpFixture = await startHttpMcpFixture(t)
  const previousToken = process.env.APP_API_TOKEN
  process.env.APP_API_TOKEN = 'secret-must-not-leak'
  t.after(() => {
    if (previousToken === undefined) delete process.env.APP_API_TOKEN
    else process.env.APP_API_TOKEN = previousToken
  })

  const manager = await createMcpManager({
    defaultCwd: join(directory, 'cwd'),
    allowStdio: true,
    isForbiddenUrl: (url) => url.pathname === '/forbidden',
  })
  t.after(() => manager.close())

  const stdioConfig = {
    id: 'stdio-1',
    revision: 1,
    name: 'Local Stdio',
    enabled: true,
    transport: {
      type: 'stdio',
      command: process.execPath,
      args: [script],
      env: { MCP_CUSTOM_FLAG: 'enabled-flag' },
    },
    timeoutSeconds: 30,
    approvalPolicy: 'always',
    disabledTools: ['hidden_tool'],
  }
  const httpConfig = {
    id: 'http-1',
    revision: 1,
    name: 'Remote HTTP',
    enabled: true,
    transport: {
      type: 'http',
      url: httpFixture.url,
      headers: { Authorization: 'Bearer mcp-static-token' },
    },
    timeoutSeconds: 30,
    approvalPolicy: 'read_only_auto',
    disabledTools: [],
  }

  // Resolve both servers in parallel; disabledTools are filtered out.
  const resolved = await manager.resolveToolsForRun(
    [stdioConfig, httpConfig],
    new AbortController().signal,
  )
  assert.equal(resolved.unavailable.length, 0)
  assert.deepEqual(resolved.tools.map((tool) => `${tool.serverId}:${tool.name}`).sort(), [
    'http-1:remote_sum',
    'stdio-1:echo_env',
    'stdio-1:slow_tool',
  ])

  // Verify Stdio env isolation and persistent process reuse across calls.
  const firstCall = await manager.callTool(
    'stdio-1',
    'echo_env',
    { text: 'hello' },
    { signal: new AbortController().signal, timeoutMs: 10_000 },
  )
  const firstPayload = JSON.parse(firstCall.textOutput)
  assert.equal(firstPayload.text, 'hello')
  assert.equal(firstPayload.custom, 'enabled-flag')
  assert.equal(firstPayload.leaked, null)

  const secondCall = await manager.callTool(
    'stdio-1',
    'echo_env',
    { text: 'again' },
    { signal: new AbortController().signal, timeoutMs: 10_000 },
  )
  assert.equal(JSON.parse(secondCall.textOutput).pid, firstPayload.pid)

  // Verify 16 KiB output truncation.
  const hugeCall = await manager.callTool(
    'stdio-1',
    'echo_env',
    { text: 'A', repeat: 40_000 },
    { signal: new AbortController().signal, timeoutMs: 10_000 },
  )
  assert.equal(hugeCall.outputTruncated, true)
  assert.ok(Buffer.byteLength(hugeCall.textOutput, 'utf8') <= 16_384)

  // Verify AbortSignal cancellation propagates cleanly.
  const abortController = new AbortController()
  setTimeout(() => abortController.abort(new Error('cancelled-by-test')), 50)
  await assert.rejects(() =>
    manager.callTool(
      'stdio-1',
      'slow_tool',
      {},
      { signal: abortController.signal, timeoutMs: 10_000 },
    ),
  )

  // Verify Streamable HTTP custom headers and tool execution.
  const httpCall = await manager.callTool(
    'http-1',
    'remote_sum',
    { a: 19, b: 23 },
    { signal: new AbortController().signal, timeoutMs: 10_000 },
  )
  assert.equal(httpCall.textOutput, '42')
  assert.equal(httpFixture.getAuth(), 'Bearer mcp-static-token')

  // Verify SSRF guard blocks forbidden URLs.
  await assert.rejects(
    () =>
      manager.testServer(
        {
          ...httpConfig,
          id: 'http-forbidden',
          transport: { type: 'http', url: 'http://127.0.0.1:4318/forbidden', headers: {} },
        },
        new AbortController().signal,
      ),
    /不允许连接当前本地后端服务地址/,
  )

  // Verify close() terminates the stdio child process.
  await manager.close()
  let alive = true
  for (let i = 0; i < 20; i++) {
    try {
      process.kill(firstPayload.pid, 0)
      await new Promise((resolveWait) => setTimeout(resolveWait, 100))
    } catch {
      alive = false
      break
    }
  }
  assert.equal(alive, false, 'Expected stdio MCP process to exit after manager.close()')
})

test('McpManager preserves reconnected HTTP client when concurrent calls hit McpSessionExpiredError together', async (t) => {
  const httpFixture = await startHttpMcpFixture(t)
  const directory = await tempDirectory(t, 'ashore-mcp-expire-')
  const manager = await createMcpManager({
    defaultCwd: join(directory, 'cwd'),
    allowStdio: false,
  })
  t.after(() => manager.close())

  const config = {
    id: 'http-expiring',
    revision: 1,
    name: 'Expiring HTTP',
    enabled: true,
    transport: { type: 'http', url: httpFixture.url, headers: {} },
    timeoutSeconds: 15,
    approvalPolicy: 'read_only_auto',
    disabledTools: [],
  }

  const resolved = await manager.resolveToolsForRun([config], new AbortController().signal)
  assert.equal(resolved.tools.length, 1)
  assert.equal(httpFixture.getInitializeCount(), 1)

  // Force session-http-1 to expire simultaneously for both concurrent calls.
  httpFixture.expireCurrentSession(2)
  const [first, second] = await Promise.all([
    manager.callTool(
      'http-expiring',
      'remote_sum',
      { a: 10, b: 5 },
      { signal: new AbortController().signal, timeoutMs: 5_000 },
    ),
    manager.callTool(
      'http-expiring',
      'remote_sum',
      { a: 20, b: 22 },
      { signal: new AbortController().signal, timeoutMs: 5_000 },
    ),
  ])

  assert.equal(first.textOutput, '15')
  assert.equal(second.textOutput, '42')
  assert.equal(httpFixture.getInitializeCount(), 2)
})
