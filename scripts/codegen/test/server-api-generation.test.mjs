import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { parse, stringify } from 'yaml'
import { build } from 'esbuild'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadOpenApi } from '../openapi.mjs'
import { generateServerApi, renderServerApi, syncServerApiFiles } from '../server-api.mjs'
import { renderClientMetadata } from '../client.mjs'
import { httpOperations, schemaValidators } from '../../../apps/server/src/contracts/index.ts'

test('external OpenAPI changes reach generated types, validators and HTTP operation metadata', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-openapi-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-openapi-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  await cp(new URL('../../../api/', import.meta.url), directory, { recursive: true })
  const edit = async (file, change) => {
    const target = join(directory, file)
    const value = parse(await readFile(target, 'utf8'))
    change(value)
    await writeFile(target, stringify(value))
  }
  await edit('openapi.yaml', (document) => {
    document.servers[0].url = '/api/v2'
  })
  await edit('components/schemas/common.yaml', (schemas) => {
    schemas.ApiVersion.const = 2
  })
  await edit('components/schemas/chat.yaml', (schemas) => {
    schemas.RunStatus.enum.push('queued')
    schemas.UpdateConversationRequest.properties.title['x-trimmed-utf16-maxLength'] = 84
  })
  await edit('components/schemas/models.yaml', (schemas) => {
    schemas.ModelId['x-utf16-maxLength'] = 201
    schemas.ConnectionConfigInput.properties.name['x-utf16-maxLength'] = 101
    schemas.ModelDefinitionInput.properties.contextWindow.maximum = 20_000_000
  })
  await edit('paths/chat.yaml', (paths) => {
    const responses = paths.conversationRuns.post.responses
    responses['203'] = responses['202']
    delete responses['202']
  })
  const document = await loadOpenApi(pathToFileURL(join(directory, 'openapi.yaml')))
  const files = await renderServerApi(document)
  assert.match(files['types.ts'], /'queued'/)
  assert.match(files['http.ts'], /successStatus: 203/)
  assert.match(files['http.ts'], /API_PREFIX = '\/api\/v2'/)
  assert.match(files['http.ts'], /MAX_CONVERSATION_TITLE_LENGTH = 84\b/)
  const metadataFile = join(directory, 'metadata.ts')
  await writeFile(metadataFile, renderClientMetadata(document))
  const metadata = await import(pathToFileURL(metadataFile).href)
  assert.equal(metadata.httpConstraints.ConnectionConfigInput.name['x-utf16-maxLength'], 101)
  assert.equal(
    metadata.httpConstraints.UpdateConversationRequest.title['x-trimmed-utf16-maxLength'],
    84,
  )
  assert.equal(metadata.API_VERSION, 2)
  assert.equal(metadata.API_PREFIX, '/api/v2')
  const generated = await import(
    `data:text/javascript;base64,${Buffer.from(files['validators.js']).toString('base64')}`
  )
  assert.equal(generated.RunStatus('queued'), true)
  assert.equal(schemaValidators.RunStatus('queued'), false)
  // Replace only the generated artifact; HTTP parsers must not reapply handwritten structural limits.
  const bundled = await build({
    entryPoints: [
      fileURLToPath(
        new URL('../../../apps/server/src/http/routes/model-parsers.ts', import.meta.url),
      ),
    ],
    bundle: true,
    platform: 'node',
    conditions: ['development'],
    format: 'cjs',
    write: false,
    plugins: [
      {
        name: 'changed-openapi',
        setup(builder) {
          builder.onLoad({ filter: /generated[\\/]validators\.js$/ }, () => ({
            contents: files['validators.js'],
            loader: 'js',
          }))
        },
      },
    ],
  })
  const parserBundle = join(directory, 'request-parsers.cjs')
  await writeFile(parserBundle, bundled.outputFiles[0].text)
  const parsers = createRequire(import.meta.url)(parserBundle)
  assert.equal(
    parsers.parseModelRef({ instanceId: 'provider', modelId: 'm'.repeat(201) }).modelId.length,
    201,
  )
  const provider = parsers.parseSaveProvider({
    name: 'n'.repeat(101),
    protocol: 'openai-chat',
    baseUrl: 'https://example.invalid/v1',
    authentication: 'none',
    models: [{ id: 'm', contextWindow: 10_000_001, maxOutputTokens: 1 }],
  })
  assert.equal(provider.name.length, 101)
  assert.equal(provider.models[0].contextWindow, 10_000_001)
  assert.match(files['types.ts'], /interface HttpPathParameters/)
  await edit('components/responses.yaml', (responses) => {
    responses.ApiError.content['application/json'].schema.$ref = './schemas/missing.yaml#/ApiError'
  })
  await assert.rejects(loadOpenApi(pathToFileURL(join(directory, 'openapi.yaml'))), /missing\.yaml/)
})

test('server generation is repeatable and checks never create or repair artifacts', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-server-api-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-server-api-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  const target = join(directory, 'generated')
  await assert.rejects(generateServerApi({ check: true, target }), /is stale/)
  await assert.rejects(stat(target), { code: 'ENOENT' })
  await generateServerApi({ target })
  const names = ['types.ts', 'validators.js', 'validators.d.ts', 'http.ts']
  const contents = await Promise.all(names.map((name) => readFile(join(target, name), 'utf8')))
  // Second full generation run verifies deterministic output and clean check mode.
  await generateServerApi({ check: true, target })
  const expected = Object.fromEntries(names.map((name, index) => [name, contents[index]]))
  for (const [index, name] of names.entries()) {
    const file = join(target, name)
    await writeFile(file, '// stale artifact\n')
    await assert.rejects(syncServerApiFiles(expected, { check: true, target }), /is stale/)
    assert.equal(await readFile(file, 'utf8'), '// stale artifact\n')
    await rm(file)
    await assert.rejects(syncServerApiFiles(expected, { check: true, target }), /is stale/)
    await assert.rejects(readFile(file), { code: 'ENOENT' })
    await writeFile(file, contents[index])
  }
  assert.deepEqual(
    await Promise.all(names.map((name) => readFile(join(target, name), 'utf8'))),
    contents,
  )
})

test('generated operation metadata links request schemas and JSON, empty and SSE responses', () => {
  assert.equal(httpOperations.startRun.request, 'StartRunRequest')
  assert.equal(httpOperations.deleteConversation.responses[204], null)
  assert.equal(httpOperations.streamRunEvents.eventSchema, 'RunEvent')
  for (const operation of Object.values(httpOperations)) {
    if (operation.request) assert.equal(typeof schemaValidators[operation.request], 'function')
    for (const name of Object.values(operation.responses))
      if (name) assert.equal(typeof schemaValidators[name], 'function')
  }
})
