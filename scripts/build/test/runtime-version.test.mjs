import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { assertRuntimeVersion, prepareRuntime } from '../prepare-runtime.mjs'

const expectedVersion = (await readFile(new URL('../../../.nvmrc', import.meta.url), 'utf8')).trim()

test('runtime preparation requires the exact pinned Node version, including its patch', () => {
  assert.doesNotThrow(() => assertRuntimeVersion({ node: expectedVersion }, expectedVersion))
  const [major, minor, patch] = expectedVersion.split('.').map(Number)
  for (const actualVersion of [`${major}.${minor}.${patch + 1}`, '25.0.0', '22.0.0']) {
    assert.throws(
      () => assertRuntimeVersion({ node: actualVersion }, expectedVersion),
      (error) => error.message.includes(expectedVersion) && error.message.includes(actualVersion),
    )
  }
})

test('runtime preparation rejects floating pins and prereleases', () => {
  for (const pin of ['24', '24.14', 'lts/*', '', '24.14.1-rc.1']) {
    assert.throws(
      () => assertRuntimeVersion({ node: expectedVersion }, pin),
      /exact Node.js version/,
    )
  }
})

test('Electron cannot prepare the Node runtime even when its Node version matches', () => {
  assert.throws(
    () => assertRuntimeVersion({ node: expectedVersion, electron: '45.1.0' }, expectedVersion),
    /using Node.js/,
  )
})

test('mismatched Node leaves runtime and deployment artifacts untouched', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ashore-runtime-version-'))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(join(directory, 'out/runtime'), { recursive: true })
  await mkdir(join(directory, 'out/server'), { recursive: true })
  const [major, minor, patch] = process.versions.node.split('.').map(Number)
  const mismatchedPin = `${major}.${minor}.${patch + 1}`
  await writeFile(join(directory, '.nvmrc'), `${mismatchedPin}\n`)
  const runtime = join(directory, 'out/runtime', process.platform === 'win32' ? 'node.exe' : 'node')
  const license = join(directory, 'out/runtime/LICENSE')
  const serverArtifact = join(directory, 'out/server/sentinel.txt')
  await writeFile(runtime, 'existing runtime')
  await writeFile(license, 'existing license')
  await writeFile(serverArtifact, 'existing deployment')
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Runtime version regression tests must remain offline')
  })

  await assert.rejects(
    () => prepareRuntime(directory),
    (error) => error.message.includes(`requires Node.js ${mismatchedPin}`),
  )
  assert.equal(await readFile(runtime, 'utf8'), 'existing runtime')
  assert.equal(await readFile(license, 'utf8'), 'existing license')
  assert.equal(await readFile(serverArtifact, 'utf8'), 'existing deployment')
})
