import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { AcpService, AcpServiceError } from '../../../src/acp/index.ts'

async function tempDirectory(t, prefix) {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith(prefix))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })
  return directory
}

test('AcpService persists profiles, redacts env secrets, enforces busy lock, and respects allowAcp toggle', async (t) => {
  const dataDir = await tempDirectory(t, 'ashore-acp-svc-')
  const busyIds = new Set()

  const service = await AcpService.create({
    dataDir,
    allowAcp: true,
    isBusy: (id) => busyIds.has(id),
  })
  t.after(() => service.close())

  const initial = service.status()
  assert.deepEqual(initial, { enabled: true, profiles: [] })

  // Save a Codex profile with secret env; response must redact env values.
  const created = await service.save({
    name: ' Local Codex ',
    preset: 'codex',
    command: 'npx',
    args: ['-y', '@agentclientprotocol/codex-acp'],
    env: { OPENAI_API_KEY: 'sk-super-secret', INITIAL_AGENT_MODE: 'workspace-write' },
  })
  assert.equal(created.profiles.length, 1)
  const [profile] = created.profiles
  assert.equal(profile.name, 'Local Codex')
  assert.equal(profile.preset, 'codex')
  assert.equal(profile.status, 'idle')
  assert.equal(profile.hasEnv, true)
  assert.deepEqual(profile.envKeys, ['INITIAL_AGENT_MODE', 'OPENAI_API_KEY'])
  assert.equal(JSON.stringify(created).includes('sk-super-secret'), false)

  // Updating without `env` preserves stored values; passing `{}` clears them.
  await service.save(
    {
      name: 'Local Codex v2',
      preset: 'codex',
      command: 'codex-acp',
      args: [],
    },
    profile.id,
  )
  const rawAfterKeep = JSON.parse(await readFile(join(dataDir, 'acp', 'profiles.json'), 'utf8'))
  assert.equal(rawAfterKeep.profiles[0].env.OPENAI_API_KEY, 'sk-super-secret')

  const cleared = await service.save(
    {
      name: 'Local Codex v3',
      preset: 'codex',
      command: 'codex-acp',
      args: [],
      env: {},
    },
    profile.id,
  )
  assert.equal(cleared.profiles[0].hasEnv, false)
  assert.deepEqual(cleared.profiles[0].envKeys, [])

  // Busy guard blocks update, reconnect, and removal during active runs.
  busyIds.add(profile.id)
  await assert.rejects(
    () =>
      service.save(
        { name: 'Blocked', preset: 'codex', command: 'codex-acp', args: [] },
        profile.id,
      ),
    (error) => error instanceof AcpServiceError && error.code === 'acp_profile_busy',
  )
  await assert.rejects(
    () => service.remove(profile.id),
    (error) => error instanceof AcpServiceError && error.code === 'acp_profile_busy',
  )
  busyIds.delete(profile.id)

  // assertProfileUsable checks existence and enabled state.
  assert.equal(service.assertProfileUsable(profile.id).name, 'Local Codex v3')
  assert.throws(
    () => service.assertProfileUsable('missing-profile'),
    (error) => error instanceof AcpServiceError && error.code === 'acp_profile_not_found',
  )

  const afterRemove = await service.remove(profile.id)
  assert.deepEqual(afterRemove.profiles, [])

  // Disabled service blocks mutations & probes cleanly.
  const disabled = await AcpService.create({
    dataDir: await tempDirectory(t, 'ashore-acp-disabled-'),
    allowAcp: false,
    isBusy: () => false,
  })
  t.after(() => disabled.close())
  assert.equal(disabled.status().enabled, false)
  await assert.rejects(
    () => disabled.save({ name: 'Blocked', preset: 'agy', command: 'agy', args: ['acp'] }),
    (error) => error instanceof AcpServiceError && error.code === 'acp_disabled',
  )
})
