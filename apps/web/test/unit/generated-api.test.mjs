import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'
import { loadOpenApi } from '../../../../scripts/openapi.mjs'

const bundled = await build({
  stdin: {
    contents:
      "export * from './src/api/generated/client.ts'; export * from './src/api/http.ts'; export * as schemas from './src/api/generated/schemas.ts'",
    resolveDir: fileURLToPath(new URL('../../', import.meta.url)),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  metafile: true,
  plugins: [
    {
      name: 'test-platform',
      setup(builder) {
        builder.onResolve({ filter: /^@\/platform$/ }, () => ({
          path: 'platform',
          namespace: 'test',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: "export const platform = { apiBaseUrl: 'http://127.0.0.1:3712' }",
        }))
      },
    },
  ],
})
const api = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
)
const conversation = {
  id: 'conversation-1',
  title: 'Generated request',
  createdAt: '2026-11-16T00:00:00.000Z',
  updatedAt: '2026-11-16T00:00:00.000Z',
}
const meta = {
  apiVersion: 1,
  selection: null,
  target: null,
  model: { provider: 'mock', id: 'demo' },
  configured: true,
  engine: 'mock',
  capabilities: { tools: false },
}

test('generated client covers OpenAPI operations without backend runtime dependencies', async () => {
  const document = await loadOpenApi()
  for (const item of Object.values(document.paths)) {
    for (const operation of Object.values(item)) {
      if (!operation?.operationId) continue
      const streaming = Object.values(operation.responses).some(
        (response) => response.content?.['text/event-stream'],
      )
      assert.equal(
        typeof api[operation.operationId],
        streaming ? 'undefined' : 'function',
        operation.operationId,
      )
    }
  }
  assert.equal(
    Object.keys(bundled.metafile.inputs).some((path) =>
      /apps[\\/]server[\\/]|packages[\\/]contracts[\\/]|[\\/]validators\.js$/.test(path),
    ),
    false,
  )
})

test('generated reads preserve runtime base, GET semantics and AbortSignal', async (t) => {
  const calls = []
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    return Response.json(
      url.endsWith('/meta')
        ? {
            ...meta,
            apiKey: 'dummy-key',
            model: { ...meta.model, token: 'dummy-token' },
            capabilities: { ...meta.capabilities, internal: true },
          }
        : [conversation],
    )
  })
  assert.deepEqual(await api.getMeta({ signal }), meta)
  assert.deepEqual(await api.listConversations({ signal, method: 'POST' }), [conversation])
  assert.deepEqual(
    calls.map(({ url }) => url),
    ['http://127.0.0.1:3712/api/v1/meta', 'http://127.0.0.1:3712/api/v1/conversations'],
  )
  for (const { options } of calls) {
    assert.equal(options.method, 'GET')
    assert.equal(options.body, undefined)
    assert.equal(options.signal, signal)
    assert.equal(new Headers(options.headers).has('Authorization'), false)
  }
})

test('generated PATCH encodes ID and serializes JSON body', async (t) => {
  const update = { title: '新的标题', pinned: false }
  const updated = { ...conversation, ...update }
  const mocked = t.mock.method(globalThis, 'fetch', async () => Response.json(updated))
  assert.deepEqual(await api.updateConversation('folder/one ?', update), updated)
  const [url, options] = mocked.mock.calls[0].arguments
  assert.equal(url, 'http://127.0.0.1:3712/api/v1/conversations/folder%2Fone%20%3F')
  assert.equal(options.method, 'PATCH')
  assert.deepEqual(JSON.parse(options.body), update)
  assert.equal(new Headers(options.headers).get('Content-Type'), 'application/json')
})

test('generated 204 operations retain strict empty-response validation', async (t) => {
  const responses = [new Response(null, { status: 204 }), new Response(null, { status: 200 })]
  const mocked = t.mock.method(globalThis, 'fetch', async () => responses.shift())
  assert.equal(await api.deleteConversation('conversation-1'), undefined)
  assert.equal(mocked.mock.calls[0].arguments[1].method, 'DELETE')
  await assert.rejects(api.cancelLoginAttempt('login-1'), api.ProtocolError)
})

test('generated responses retain JSON, version and cross-field semantic validation', async (t) => {
  const responses = [
    new Response('invalid JSON'),
    Response.json([{ id: 'missing-fields' }]),
    Response.json({ ...meta, apiVersion: 999 }),
    Response.json({
      conversation,
      messages: [],
      sequence: 0,
      run: {
        id: 'run-1',
        conversationId: 'another-conversation',
        status: 'running',
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      },
    }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await assert.rejects(api.listConversations(), api.ProtocolError)
  await assert.rejects(api.listConversations(), api.ProtocolError)
  await assert.rejects(api.getMeta(), api.ProtocolError)
  await assert.rejects(api.getConversation(conversation.id), api.ProtocolError)
})

test('generated provider reads use the public projection and never refresh upstream models', async (t) => {
  const endpoint = {
    id: 'endpoint-1',
    kind: 'endpoint',
    revision: 1,
    hasCredential: true,
    hasHeaders: true,
    vendor: 'custom',
    name: 'Gateway',
    protocol: 'openai-chat',
    baseUrl: 'https://example.test/v1',
    authentication: 'api-key',
    compatibility: {},
    models: [{ id: 'model-1', name: 'Model', contextWindow: 100, maxOutputTokens: 10 }],
  }
  const account = {
    id: 'account-1',
    kind: 'chatgpt',
    vendor: 'openai',
    name: 'Account',
    status: 'connected',
    planUsage: true,
  }
  const pendingLogin = {
    id: 'login-1',
    status: 'pending',
    authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
    expiresAt: '2026-11-16T01:00:00.000Z',
  }
  const publicState = {
    instances: [endpoint, account],
    defaultSelection: null,
    chatgpt: { enabled: true, pendingLogin },
  }
  const mocked = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      ...publicState,
      internal: 'not-public',
      instances: [
        { ...endpoint, apiKey: 'dummy-key', headers: { 'X-Dummy-Key': 'dummy-header' } },
        { ...account, tokens: 'dummy-token' },
      ],
      chatgpt: {
        enabled: true,
        pendingLogin: { ...pendingLogin, tokens: 'dummy-token', instanceId: 'unused-instance' },
      },
    }),
  )
  assert.deepEqual(await api.getProviders(), publicState)
  const [url, options] = mocked.mock.calls[0].arguments
  assert.equal(url, 'http://127.0.0.1:3712/api/v1/model-providers')
  assert.equal(options.method, 'GET')
  assert.equal(mocked.mock.callCount(), 1)
})

test('generated schemas validate model metadata and discriminated login responses', () => {
  const profile = { id: 'account-1', name: 'Account', status: 'connected', planUsage: true }
  for (const status of ['connected', 'authorizing', 'busy'])
    assert.equal(api.schemas.ChatGPTProfile.parse({ ...profile, status }).status, status)
  const login = {
    id: 'login-1',
    status: 'pending',
    authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
    expiresAt: '2026-11-16T01:00:00.000Z',
  }
  const completed = { ...login, status: 'completed', instanceId: profile.id }
  assert.deepEqual(api.schemas.ChatGPTLogin.parse(completed), completed)
  for (const [schema, invalid] of [
    [api.schemas.ModelAdapters, [{ id: 'openai-chat', name: 'OpenAI', authentication: [] }]],
    [api.schemas.ServiceMeta, { ...meta, engine: 'unknown' }],
    [api.schemas.ServiceMeta, { ...meta, target: { instanceId: 'provider', modelId: 1 } }],
    [api.schemas.ServiceMeta, { ...meta, capabilities: { tools: 0 } }],
    [api.schemas.ChatGPTProfile, { ...profile, status: 'unknown' }],
    [api.schemas.ChatGPTProfile, { ...profile, status: ['connected'] }],
    [api.schemas.ChatGPTLogin, { ...login, status: 'unknown' }],
    [api.schemas.ChatGPTLogin, { ...login, status: 'completed' }],
    [api.schemas.ChatGPTLogin, { ...login, expiresAt: 1 }],
  ])
    assert.equal(schema.safeParse(invalid).success, false)
})

test('generated credential headers validate raw names and preserve literal values', () => {
  const { CredentialHeaders } = api.schemas
  const headers = { 'X-Host': '!literal ${NOT_EVALUATED}' }
  assert.deepEqual(CredentialHeaders.parse(headers), headers)
  assert.deepEqual(CredentialHeaders.parse({}), {})
  for (const invalid of [
    { hOsT: 'value' },
    { 'Invalid Name': 'value' },
    JSON.parse('{"__proto__":"value"}'),
    Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`X-Test-${index}`, 'value'])),
    { 'X-Test': 'first\nsecond' },
  ])
    assert.equal(CredentialHeaders.safeParse(invalid).success, false)
})

test('generated requests preserve structured HTTP errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json(
      { error: { code: 'connection_busy', message: '实例正在使用中' } },
      { status: 409 },
    ),
  )
  await assert.rejects(api.updateConversation(conversation.id, { title: 'x' }), (error) => {
    assert.ok(error instanceof api.ApiRequestError)
    assert.equal(error.status, 409)
    assert.equal(error.code, 'connection_busy')
    return true
  })
})

test('generated Query helpers preserve request cancellation and mutation variables', async (t) => {
  const mocked = t.mock.method(globalThis, 'fetch', async (url, options) =>
    Response.json(options.method === 'GET' ? [conversation] : conversation),
  )
  const signal = new AbortController().signal
  const query = api.getListConversationsQueryOptions()
  assert.deepEqual(query.queryKey, api.getListConversationsQueryKey())
  assert.deepEqual(await query.queryFn({ signal }), [conversation])
  assert.equal(mocked.mock.calls[0].arguments[1].signal, signal)
  const mutation = api.getUpdateConversationMutationOptions()
  assert.deepEqual(
    await mutation.mutationFn({ id: conversation.id, data: { title: 'x' } }),
    conversation,
  )
  assert.equal(mocked.mock.calls[1].arguments[1].method, 'PATCH')
})

test('generated Zod schemas preserve UTF-16 and trimmed title constraints', () => {
  const update = api.schemas.UpdateConversationRequest
  assert.equal(api.schemas.ModelId.safeParse('😀'.repeat(100)).success, true)
  assert.equal(api.schemas.ModelId.safeParse('😀'.repeat(101)).success, false)
  assert.equal(api.schemas.ModelId.safeParse('control\u0000character').success, false)
  assert.equal(update.safeParse({ title: ' '.repeat(150) + 'x'.repeat(100) }).success, true)
  assert.equal(update.safeParse({ title: 'x'.repeat(101), pinned: true }).success, false)
  assert.deepEqual(update.parse({ pinned: false }), { pinned: false })
  assert.equal(update.safeParse({}).success, false)
  assert.equal(update.safeParse({ title: '有效的标题', pinned: 'false' }).success, false)
})

test('generated send and regenerate requests validate the same idempotency key', () => {
  const { StartRunRequest, RegenerateRunRequest } = api.schemas
  for (const [requestId, valid] of [
    [undefined, false],
    [12345678, false],
    ['short', false],
    ['request-01', true],
  ]) {
    assert.equal(StartRunRequest.safeParse({ message: 'Hello', requestId }).success, valid)
    assert.equal(RegenerateRunRequest.safeParse({ requestId }).success, valid)
  }
})

test('generated Zod response schemas reject missing required fields instead of supplying defaults', () => {
  assert.equal(api.schemas.ModelDefinition.safeParse({ id: 'model', name: 'Model' }).success, false)
  assert.equal(
    api.schemas.ModelDefinition.safeParse({
      id: 'model',
      name: 'Model',
      contextWindow: 100,
      maxOutputTokens: 101,
    }).success,
    false,
  )
  const model = { id: 'model', name: 'Model', contextWindow: 100, maxOutputTokens: 10 }
  assert.equal(api.schemas.ModelDefinitions.safeParse([model, { ...model }]).success, false)
  assert.deepEqual(api.schemas.ModelDefinitions.parse([model]), [model])
})
