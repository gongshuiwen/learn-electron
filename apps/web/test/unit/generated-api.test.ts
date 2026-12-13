import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { afterEach, expect, test, vi } from 'vitest'
import { loadOpenApi } from '../../../../scripts/codegen/openapi.mjs'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: 'http://127.0.0.1:3712' },
}))

import * as client from '@/api/generated/client'
import * as schemas from '@/api/generated/schemas'
import { ApiRequestError, ProtocolError } from '@/api/http'

afterEach(() => {
  vi.restoreAllMocks()
})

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
  const operations = client as Record<string, unknown>
  for (const item of Object.values(document.paths)) {
    for (const operation of Object.values(item)) {
      if (!operation?.operationId) continue
      const streaming = Object.values(operation.responses).some(
        (response) => response.content?.['text/event-stream'],
      )
      expect(typeof operations[operation.operationId], operation.operationId).toBe(
        streaming ? 'undefined' : 'function',
      )
    }
  }
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL('../../src/api/generated/client.ts', import.meta.url))],
    bundle: true,
    platform: 'browser',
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
            contents: "export const platform = { apiBaseUrl: '' }",
          }))
        },
      },
    ],
  })
  expect(
    Object.keys(bundled.metafile.inputs).some((path) =>
      /apps[\\/]server[\\/]|packages[\\/]contracts[\\/]|[\\/]validators\.js$/.test(path),
    ),
  ).toBe(false)
}, 15_000)

test('generated reads preserve runtime base, GET semantics and AbortSignal', async () => {
  const calls: Array<{ url: string; options: RequestInit | undefined }> = []
  const signal = new AbortController().signal
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, options) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, options })
    return Promise.resolve(
      Response.json(
        url.endsWith('/meta')
          ? {
              ...meta,
              apiKey: 'dummy-key',
              model: { ...meta.model, token: 'dummy-token' },
              capabilities: { ...meta.capabilities, internal: true },
            }
          : [conversation],
      ),
    )
  })
  expect(await client.getMeta({ signal })).toEqual(meta)
  expect(await client.listConversations({ signal, method: 'POST' })).toEqual([conversation])
  expect(calls.map(({ url }) => url)).toEqual([
    'http://127.0.0.1:3712/api/v1/meta',
    'http://127.0.0.1:3712/api/v1/conversations',
  ])
  for (const { options } of calls) {
    expect(options?.method).toBe('GET')
    expect(options?.body).toBeUndefined()
    expect(options?.signal).toBe(signal)
    expect(new Headers(options?.headers).has('Authorization')).toBe(false)
  }
})

test('generated PATCH encodes ID and serializes JSON body', async () => {
  const update = { title: '新的标题', pinned: false }
  const updated = { ...conversation, ...update }
  const mocked = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(updated))
  expect(await client.updateConversation('folder/one ?', update)).toEqual(updated)
  const [url, options] = mocked.mock.calls[0]!
  expect(url).toBe('http://127.0.0.1:3712/api/v1/conversations/folder%2Fone%20%3F')
  expect(options?.method).toBe('PATCH')
  expect(typeof options?.body).toBe('string')
  expect(JSON.parse(options?.body as string)).toEqual(update)
  expect(new Headers(options?.headers).get('Content-Type')).toBe('application/json')
})

test('generated 204 operations retain strict empty-response validation', async () => {
  const responses = [new Response(null, { status: 204 }), new Response(null, { status: 200 })]
  const mocked = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch call')
    return Promise.resolve(next)
  })
  expect(await client.deleteConversation('conversation-1')).toBeUndefined()
  expect(mocked.mock.calls[0]![1]?.method).toBe('DELETE')
  await expect(client.cancelLoginAttempt('login-1')).rejects.toThrow(ProtocolError)
})

test('generated responses retain JSON, version and cross-field semantic validation', async () => {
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
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch call')
    return Promise.resolve(next)
  })
  await expect(client.listConversations()).rejects.toThrow(ProtocolError)
  await expect(client.listConversations()).rejects.toThrow(ProtocolError)
  await expect(client.getMeta()).rejects.toThrow(ProtocolError)
  await expect(client.getConversation(conversation.id)).rejects.toThrow(ProtocolError)
})

test('generated provider reads use the public projection and never refresh upstream models', async () => {
  const endpoint = {
    id: 'endpoint-1',
    kind: 'endpoint' as const,
    revision: 1,
    hasCredential: true,
    hasHeaders: true,
    vendor: 'custom',
    name: 'Gateway',
    protocol: 'openai-chat' as const,
    baseUrl: 'https://example.test/v1',
    authentication: 'api-key' as const,
    compatibility: {},
    models: [{ id: 'model-1', name: 'Model', contextWindow: 100, maxOutputTokens: 10 }],
  }
  const account = {
    id: 'account-1',
    kind: 'chatgpt' as const,
    vendor: 'openai',
    name: 'Account',
    status: 'connected' as const,
    planUsage: true,
  }
  const pendingLogin = {
    id: 'login-1',
    status: 'pending' as const,
    authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
    expiresAt: '2026-11-16T01:00:00.000Z',
  }
  const publicState = {
    instances: [endpoint, account],
    defaultSelection: null,
    chatgpt: { enabled: true, pendingLogin },
  }
  const mocked = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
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
  expect(await client.getProviders()).toEqual(publicState)
  const [url, options] = mocked.mock.calls[0]!
  expect(url).toBe('http://127.0.0.1:3712/api/v1/model-providers')
  expect(options?.method).toBe('GET')
  expect(mocked).toHaveBeenCalledTimes(1)
})

test('generated schemas validate model metadata and discriminated login responses', () => {
  const profile = { id: 'account-1', name: 'Account', status: 'connected', planUsage: true }
  for (const status of ['connected', 'authorizing', 'busy'])
    expect(schemas.ChatGPTProfile.parse({ ...profile, status }).status).toBe(status)
  const login = {
    id: 'login-1',
    status: 'pending' as const,
    authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
    expiresAt: '2026-11-16T01:00:00.000Z',
  }
  const completed = { ...login, status: 'completed' as const, instanceId: profile.id }
  expect(schemas.ChatGPTLogin.parse(completed)).toEqual(completed)
  for (const [schema, invalid] of [
    [schemas.ModelAdapters, [{ id: 'openai-chat', name: 'OpenAI', authentication: [] }]],
    [schemas.ServiceMeta, { ...meta, engine: 'unknown' }],
    [schemas.ServiceMeta, { ...meta, target: { instanceId: 'provider', modelId: 1 } }],
    [schemas.ServiceMeta, { ...meta, capabilities: { tools: 0 } }],
    [schemas.ChatGPTProfile, { ...profile, status: 'unknown' }],
    [schemas.ChatGPTProfile, { ...profile, status: ['connected'] }],
    [schemas.ChatGPTLogin, { ...login, status: 'unknown' }],
    [schemas.ChatGPTLogin, { ...login, status: 'completed' }],
    [schemas.ChatGPTLogin, { ...login, expiresAt: 1 }],
  ] as const)
    expect(schema.safeParse(invalid).success).toBe(false)
})

test('generated credential headers validate raw names and preserve literal values', () => {
  const { CredentialHeaders } = schemas
  const headers = { 'X-Host': '!literal ${NOT_EVALUATED}' }
  expect(CredentialHeaders.parse(headers)).toEqual(headers)
  expect(CredentialHeaders.parse({})).toEqual({})
  for (const invalid of [
    { hOsT: 'value' },
    { 'Invalid Name': 'value' },
    JSON.parse('{"__proto__":"value"}') as unknown,
    Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`X-Test-${index}`, 'value'])),
    { 'X-Test': 'first\nsecond' },
  ])
    expect(CredentialHeaders.safeParse(invalid).success).toBe(false)
})

test('generated requests preserve structured HTTP errors', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      { error: { code: 'connection_busy', message: '实例正在使用中' } },
      { status: 409 },
    ),
  )
  const error = await client
    .updateConversation(conversation.id, { title: 'x' })
    .catch((reason: unknown) => reason)
  expect(error).toBeInstanceOf(ApiRequestError)
  expect((error as ApiRequestError).status).toBe(409)
  expect((error as ApiRequestError).code).toBe('connection_busy')
})

test('generated Query helpers preserve request cancellation and mutation variables', async () => {
  const mocked = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, options) =>
      Promise.resolve(Response.json(options?.method === 'GET' ? [conversation] : conversation)),
    )
  const signal = new AbortController().signal
  const query = client.getListConversationsQueryOptions()
  expect(query.queryKey).toEqual(client.getListConversationsQueryKey())
  expect(typeof query.queryFn).toBe('function')
  expect(
    typeof query.queryFn === 'function'
      ? await query.queryFn({
          signal,
          queryKey: query.queryKey,
          meta: undefined,
          client: {} as never,
        })
      : undefined,
  ).toEqual([conversation])
  expect(mocked.mock.calls[0]![1]?.signal).toBe(signal)
  const mutation = client.getUpdateConversationMutationOptions()
  expect(
    await mutation.mutationFn?.({ id: conversation.id, data: { title: 'x' } }, {} as never),
  ).toEqual(conversation)
  expect(mocked.mock.calls[1]![1]?.method).toBe('PATCH')
})

test('generated Zod schemas preserve UTF-16 and trimmed title constraints', () => {
  const update = schemas.UpdateConversationRequest
  expect(schemas.ModelId.safeParse('😀'.repeat(100)).success).toBe(true)
  expect(schemas.ModelId.safeParse('😀'.repeat(101)).success).toBe(false)
  expect(schemas.ModelId.safeParse('control\u0000character').success).toBe(false)
  expect(update.safeParse({ title: ' '.repeat(150) + 'x'.repeat(100) }).success).toBe(true)
  expect(update.safeParse({ title: 'x'.repeat(101), pinned: true }).success).toBe(false)
  expect(update.parse({ pinned: false })).toEqual({ pinned: false })
  expect(update.safeParse({}).success).toBe(false)
  expect(update.safeParse({ title: '有效的标题', pinned: 'false' }).success).toBe(false)
})

test('generated send and regenerate requests validate the same idempotency key', () => {
  const { StartRunRequest, RegenerateRunRequest } = schemas
  for (const [requestId, valid] of [
    [undefined, false],
    [12345678, false],
    ['short', false],
    ['request-01', true],
  ] as const) {
    expect(StartRunRequest.safeParse({ message: 'Hello', requestId }).success).toBe(valid)
    expect(RegenerateRunRequest.safeParse({ requestId }).success).toBe(valid)
  }
})

test('generated Zod response schemas reject missing required fields instead of supplying defaults', () => {
  expect(schemas.ModelDefinition.safeParse({ id: 'model', name: 'Model' }).success).toBe(false)
  expect(
    schemas.ModelDefinition.safeParse({
      id: 'model',
      name: 'Model',
      contextWindow: 100,
      maxOutputTokens: 101,
    }).success,
  ).toBe(false)
  const model = { id: 'model', name: 'Model', contextWindow: 100, maxOutputTokens: 10 }
  expect(schemas.ModelDefinitions.safeParse([model, { ...model }]).success).toBe(false)
  expect(schemas.ModelDefinitions.parse([model])).toEqual([model])
})

test('generated ToolSteps Zod union preserves ACP approval options and diff without collapsing to file diff branch', () => {
  const approval = {
    id: '44444444-4444-4444-8444-444444444444',
    acp: {
      profileId: 'acp-codex',
      profileName: 'OpenAI Codex',
      toolName: 'edit_file',
      title: 'Edit file',
    },
    options: [{ optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' }],
    diff: '--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,1 @@\n-1\n+2',
  }
  const parsed = schemas.ToolSteps.parse([
    { tool: 'acp_tool', status: 'waiting_approval', acp: approval.acp, approval },
  ])
  expect(parsed[0]?.approval).toEqual(approval)
})
