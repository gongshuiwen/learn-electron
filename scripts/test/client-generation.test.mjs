import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { generateClient, syncClientFiles } from '../generate-client.mjs'

test('client generation is repeatable and checks never create or repair the target', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-client-test-'))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-client-test-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  const missing = join(directory, 'missing', 'client.ts')
  await assert.rejects(generateClient({ check: true, target: missing }), /client is stale/)
  await assert.rejects(stat(dirname(missing)), { code: 'ENOENT' })
  const target = join(directory, 'client.ts')
  await generateClient({ target })
  const names = ['client.ts', 'schemas.ts', 'metadata.ts']
  const contents = await Promise.all(names.map((name) => readFile(join(directory, name), 'utf8')))
  // Second full Orval run verifies deterministic output and clean check mode.
  await generateClient({ check: true, target })
  assert.ok(contents[1].includes("from 'zod'"))
  assert.ok(contents[2].includes('httpConstraints'))
  const expected = Object.fromEntries(names.map((name, index) => [name, contents[index]]))
  for (const [index, name] of names.entries()) {
    const file = join(directory, name)
    await writeFile(file, '// stale artifact\n')
    await assert.rejects(syncClientFiles(expected, { check: true, target }), /client is stale/)
    assert.equal(await readFile(file, 'utf8'), '// stale artifact\n')
    await rm(file)
    await assert.rejects(syncClientFiles(expected, { check: true, target }), /client is stale/)
    await assert.rejects(readFile(file), { code: 'ENOENT' })
    await writeFile(file, contents[index])
  }
  assert.deepEqual(
    await Promise.all(names.map((name) => readFile(join(directory, name), 'utf8'))),
    contents,
  )
})
