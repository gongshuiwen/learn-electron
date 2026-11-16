import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { generateClient } from '../generate-client.mjs'

test('client generation is repeatable and checks never create or repair the target', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'learn-electron-client-test-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('learn-electron-client-test-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  const target = join(directory, 'client.ts')
  await generateClient({ target })
  const generated = await readFile(target, 'utf8')
  await generateClient({ check: true, target })
  assert.equal(await readFile(target, 'utf8'), generated)

  const schemaTarget = join(directory, 'schemas.ts')
  const schemas = await readFile(schemaTarget, 'utf8')
  assert.ok(schemas.includes("from 'zod'"))
  await writeFile(schemaTarget, '// stale schemas\n')
  await assert.rejects(generateClient({ check: true, target }), /client is stale/)
  assert.equal(await readFile(schemaTarget, 'utf8'), '// stale schemas\n')
  assert.equal(await readFile(target, 'utf8'), generated)
  await rm(schemaTarget)
  await assert.rejects(generateClient({ check: true, target }), /client is stale/)
  await assert.rejects(readFile(schemaTarget), { code: 'ENOENT' })
  await writeFile(schemaTarget, schemas)

  await writeFile(target, '// stale client\n')
  await assert.rejects(generateClient({ check: true, target }), /client is stale/)
  assert.equal(await readFile(target, 'utf8'), '// stale client\n')

  await rm(target)
  await assert.rejects(generateClient({ check: true, target }), /client is stale/)
  await assert.rejects(readFile(target), { code: 'ENOENT' })
})
