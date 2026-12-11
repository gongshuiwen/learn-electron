import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  clampThinkingLevel,
  createMockEngine,
  createPiEngine,
  discoverEndpointModels,
  effectiveExecutionMode,
  executionModeSupported,
  getOpenAIModels,
  normalizeThinkingLevels,
  toolRequiresApproval,
} from '../src/index.ts'

test('Pi metadata uses application connections and ignores legacy environment credentials', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ashore-runtime-'))
  const originalFetch = globalThis.fetch
  const originalKey = process.env.OPENAI_API_KEY
  const originalModel = process.env.PI_MODEL
  const requests = []
  globalThis.fetch = async (...args) => {
    requests.push(args)
    throw new Error('Runtime configuration must not fetch a remote model or invoke a provider')
  }
  process.env.OPENAI_API_KEY = 'runtime-test-not-a-real-key'
  process.env.PI_MODEL = '__legacy_model__'
  const engines = []
  try {
    const target = {
      instanceId: 'configured-connection',
      revision: 1,
      kind: 'endpoint',
      provider: 'Custom',
      protocol: 'openai-chat',
      baseUrl: 'https://example.invalid/v1',
      authentication: 'api-key',
      model: { id: 'manual-model', name: 'Manual', contextWindow: 32768, maxOutputTokens: 4096 },
      compatibility: {},
    }
    const configured = await createPiEngine({
      dataDir,
      credentials: {
        credentials: () => Promise.resolve({ apiKey: 'explicit-key', headers: {} }),
        failed: () => Promise.resolve(),
      },
    })
    engines.push(configured)
    const meta = await configured.meta()
    assert.equal('apiVersion' in meta, false)
    assert.equal('configured' in meta, false)
    assert.equal('model' in meta, false)
    assert.equal(meta.engine, 'pi')
    assert.deepEqual(meta.capabilities, {
      tools: true,
      mcp: true,
      ...(process.platform === 'win32' ? { editFiles: true, runCommands: true } : {}),
    })
    await assert.rejects(
      configured.run({
        target,
        conversationId: 'missing-native-session',
        message: 'Continue',
        expectExistingContext: true,
        signal: new globalThis.AbortController().signal,
        onDelta: () => assert.fail('Missing native context must not invoke a provider'),
      }),
      /模型上下文文件缺失/,
    )

    const removedId = randomUUID()
    const retainedId = randomUUID()
    const removedDirectory = join(dataDir, 'sessions', removedId)
    const retainedDirectory = join(dataDir, 'sessions', retainedId)
    await mkdir(removedDirectory)
    await mkdir(retainedDirectory)
    await writeFile(join(removedDirectory, 'session.jsonl'), 'private conversation')
    await writeFile(join(retainedDirectory, 'session.jsonl'), 'retain this conversation')
    assert.equal(typeof configured.deleteConversation, 'function')
    await assert.rejects(configured.deleteConversation('../workspace'), /UUID/)
    await configured.deleteConversation(removedId)
    await assert.rejects(access(removedDirectory), { code: 'ENOENT' })
    assert.equal(
      await readFile(join(retainedDirectory, 'session.jsonl'), 'utf8'),
      'retain this conversation',
    )

    const noKey = await createPiEngine({ dataDir })
    engines.push(noKey)
    assert.equal('model' in (await noKey.meta()), false)

    await assert.rejects(
      noKey.run({
        conversationId: 'configuration-test',
        message: 'Do not send',
        signal: new globalThis.AbortController().signal,
        onDelta: () => assert.fail('An unconfigured Pi cannot produce output'),
      }),
      /模型凭据不可用/,
    )
    assert.equal(requests.length, 0)
    assert.deepEqual((await readdir(dataDir)).sort(), ['sessions', 'workspace'])
  } finally {
    await Promise.all(engines.map((engine) => engine.close()))
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originalKey
    if (originalModel === undefined) delete process.env.PI_MODEL
    else process.env.PI_MODEL = originalModel
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('mock is explicitly identified, streams text, and respects cancellation', async () => {
  const engine = createMockEngine()
  const meta = await engine.meta()
  assert.deepEqual(meta, {
    engine: 'mock',
    model: { provider: 'demo', id: 'deterministic' },
    capabilities: { tools: false },
  })
  assert.equal('apiVersion' in meta, false)
  const controller = new globalThis.AbortController()
  const deltas = []
  await assert.rejects(
    engine.run({
      conversationId: 'mock-test',
      message: '你好',
      signal: controller.signal,
      onDelta(delta) {
        deltas.push(delta)
        controller.abort()
      },
    }),
    { name: 'AbortError' },
  )
  assert.equal(deltas.length, 1)
  await engine.close()
})

test('thinking level normalization, clamping, builtin catalog and endpoint discovery hints work consistently', async (t) => {
  assert.equal(normalizeThinkingLevels(undefined), undefined)
  assert.equal(normalizeThinkingLevels([]), undefined)
  assert.equal(normalizeThinkingLevels(['off']), undefined)
  assert.deepEqual(normalizeThinkingLevels(['high', 'low', 'high']), ['low', 'high'])
  assert.equal(clampThinkingLevel(undefined, 'medium'), 'off')
  assert.equal(clampThinkingLevel(['off', 'low', 'medium', 'high']), 'medium')
  assert.equal(clampThinkingLevel(['low', 'high', 'max'], 'medium'), 'high')
  assert.equal(clampThinkingLevel(['low', 'medium', 'high'], 'off'), 'low')
  assert.equal(clampThinkingLevel(['low', 'medium', 'high'], 'xhigh'), 'high')

  const openaiModels = await getOpenAIModels()
  const gpt54 = openaiModels.find(({ id }) => id === 'gpt-5.4')
  const gpt41 = openaiModels.find(({ id }) => id === 'gpt-4.1')
  assert.ok(gpt54?.thinkingLevels?.includes('medium'))
  assert.equal(gpt41?.thinkingLevels, undefined)

  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          data: [{ id: 'gpt-5.4' }, { id: 'openai/o3' }, { id: 'custom-non-reasoning' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  )
  const discovered = await discoverEndpointModels(
    { protocol: 'openai-chat', baseUrl: 'https://example.invalid/v1' },
    { headers: {} },
    new AbortController().signal,
  )
  assert.ok(discovered[0].thinkingLevels?.includes('xhigh'))
  assert.deepEqual(discovered[1].thinkingLevels, ['low', 'medium', 'high'])
  assert.equal(discovered[2].thinkingLevels, undefined)
})

test('execution mode capability clamping and tool approval policies match risk tiers', () => {
  const readOnlyCaps = {}
  const editOnlyCaps = { editFiles: true }
  const fullCaps = { editFiles: true, runCommands: true }

  assert.equal(effectiveExecutionMode(undefined, readOnlyCaps), 'read_only')
  assert.equal(effectiveExecutionMode('full_auto', readOnlyCaps), 'read_only')
  assert.equal(effectiveExecutionMode(undefined, editOnlyCaps), 'auto_edit')
  assert.equal(effectiveExecutionMode('full_auto', editOnlyCaps), 'auto_edit')
  assert.equal(effectiveExecutionMode(undefined, fullCaps), 'auto_edit')
  assert.equal(effectiveExecutionMode('full_auto', fullCaps), 'full_auto')

  assert.equal(executionModeSupported('read_only', readOnlyCaps), true)
  assert.equal(executionModeSupported('auto_edit', readOnlyCaps), false)
  assert.equal(executionModeSupported('auto_edit', editOnlyCaps), true)
  assert.equal(executionModeSupported('full_auto', editOnlyCaps), false)
  assert.equal(executionModeSupported('full_auto', fullCaps), true)

  for (const tool of ['edit_file', 'create_file', 'delete_file', 'run_command']) {
    assert.equal(toolRequiresApproval('read_only', tool), true)
    assert.equal(toolRequiresApproval('full_auto', tool), false)
  }
  assert.equal(toolRequiresApproval('auto_edit', 'edit_file'), false)
  assert.equal(toolRequiresApproval('auto_edit', 'create_file'), false)
  assert.equal(toolRequiresApproval('auto_edit', 'delete_file'), true)
  assert.equal(toolRequiresApproval('auto_edit', 'run_command'), true)
})
