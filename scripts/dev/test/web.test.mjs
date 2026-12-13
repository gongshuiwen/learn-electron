import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { parseListeningUrl, readDotEnv, resolveViteBin, resolveWebDevEnv } from '../web.mjs'

test('readDotEnv returns empty object when .env is absent and parses values when present', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dev-web-env-'))
  t.after(async () => {
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()))
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  assert.deepEqual(readDotEnv(dir), {})
  await writeFile(join(dir, '.env'), 'APP_PORT=4399\nAPP_API_TOKEN=dotenv-token\n')
  assert.deepEqual(readDotEnv(dir), { APP_PORT: '4399', APP_API_TOKEN: 'dotenv-token' })
})

test('resolveWebDevEnv generates an ephemeral token when blank and prefers processEnv over dotEnv', () => {
  const ephemeral = resolveWebDevEnv({
    processEnv: { APP_API_TOKEN: '   ' },
    dotEnv: {},
    isTTY: false,
    generateToken: () => 'ephemeral-token',
  })
  assert.equal(ephemeral.ephemeralToken, true)
  assert.equal(ephemeral.env.APP_API_TOKEN, 'ephemeral-token')
  assert.equal(ephemeral.env.FORCE_COLOR, undefined)

  const fromDotEnv = resolveWebDevEnv({
    processEnv: {},
    dotEnv: { APP_API_TOKEN: 'dotenv-token' },
    isTTY: true,
    generateToken: () => 'unused',
  })
  assert.equal(fromDotEnv.ephemeralToken, false)
  assert.equal(fromDotEnv.env.APP_API_TOKEN, 'dotenv-token')
  assert.equal(fromDotEnv.env.FORCE_COLOR, '1')

  const overridden = resolveWebDevEnv({
    processEnv: { APP_API_TOKEN: 'shell-token' },
    dotEnv: { APP_API_TOKEN: 'dotenv-token' },
    isTTY: false,
  })
  assert.equal(overridden.ephemeralToken, false)
  assert.equal(overridden.env.APP_API_TOKEN, 'shell-token')
})

test('parseListeningUrl strips ANSI codes and extracts the loopback URL', () => {
  assert.equal(
    parseListeningUrl('\u001b[32mAgent service listening at http://127.0.0.1:4318 (mock)\u001b[0m'),
    'http://127.0.0.1:4318',
  )
  assert.equal(parseListeningUrl('ExperimentalWarning: SQLite is an experimental feature'), null)
})

test('resolveViteBin locates an existing vite CLI via exported package metadata', () => {
  const viteBin = resolveViteBin()
  assert.ok(existsSync(viteBin), `expected vite CLI to exist at ${viteBin}`)
})
