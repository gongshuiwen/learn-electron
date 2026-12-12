import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { buildIsolatedEnv, terminateProcessTree } from '../src/process/index.ts'

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
  }
}

test('buildIsolatedEnv enforces allowlists, filters dangerous keys, and toggles proxy/CA vars', () => {
  const baseEnv = {
    SystemRoot: 'C:\\Windows',
    Path: '"C:\\Windows\\System32";D:\\tools',
    PATH: '/usr/local/bin:/usr/bin',
    USERPROFILE: 'C:\\Users\\tester',
    HOME: '/home/tester',
    HTTP_PROXY: 'http://127.0.0.1:7890',
    NODE_EXTRA_CA_CERTS: '/etc/ssl/custom.pem',
    APP_API_TOKEN: 'host-token-secret',
    OPENAI_API_KEY: 'sk-host-secret',
  }

  const winDefault = buildIsolatedEnv({
    baseEnv,
    platform: 'win32',
    extraEnv: {
      CUSTOM_VAR: '1',
      __proto__: 'polluted',
      constructor: 'polluted',
      prototype: 'polluted',
    },
  })
  assert.equal(winDefault.SystemRoot, 'C:\\Windows')
  assert.equal(winDefault.USERPROFILE, 'C:\\Users\\tester')
  assert.equal(winDefault.Path, 'C:\\Windows\\System32;D:\\tools')
  assert.equal(winDefault.HTTP_PROXY, 'http://127.0.0.1:7890')
  assert.equal(winDefault.NODE_EXTRA_CA_CERTS, '/etc/ssl/custom.pem')
  assert.equal(winDefault.CUSTOM_VAR, '1')
  assert.equal(winDefault.APP_API_TOKEN, undefined)
  assert.equal(winDefault.OPENAI_API_KEY, undefined)
  assert.equal(Object.hasOwn(winDefault, 'constructor'), false)
  assert.equal(Object.hasOwn(winDefault, 'prototype'), false)

  const winNoProxy = buildIsolatedEnv({
    baseEnv,
    platform: 'win32',
    includeProxyAndCerts: false,
    extraEnv: { Path: 'C:\\Windows\\System32', NODE_PATH: 'C:\\node_modules' },
  })
  assert.equal(winNoProxy.Path, 'C:\\Windows\\System32')
  assert.equal(winNoProxy.HTTP_PROXY, undefined)
  assert.equal(winNoProxy.NODE_EXTRA_CA_CERTS, undefined)
  assert.equal(winNoProxy.NODE_PATH, 'C:\\node_modules')

  const posixEnv = buildIsolatedEnv({
    baseEnv,
    platform: 'linux',
    includeProxyAndCerts: false,
    extraEnv: { AGENT_FLAG: 'ok' },
  })
  assert.equal(posixEnv.PATH, '/usr/local/bin:/usr/bin')
  assert.equal(posixEnv.HOME, '/home/tester')
  assert.equal(posixEnv.AGENT_FLAG, 'ok')
  assert.equal(posixEnv.HTTP_PROXY, undefined)
  assert.equal(posixEnv.APP_API_TOKEN, undefined)
  assert.equal(posixEnv.OPENAI_API_KEY, undefined)
})

test('terminateProcessTree rejects invalid PIDs and terminates a live parent-child process tree', async (t) => {
  for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(await terminateProcessTree(invalid), false)
  }

  const directory = await mkdtemp(join(tmpdir(), 'ashore-process-tree-'))
  const marker = join(directory, 'pids.json')
  const idle = 'setTimeout(() => {}, 30000)'
  const grandchildScript = [
    `require("node:fs").writeFileSync(${JSON.stringify(marker)}, JSON.stringify([process.ppid, process.pid]))`,
    idle,
  ].join('\n')
  const parentScript = [
    `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchildScript)}], { stdio: "ignore", windowsHide: true })`,
    idle,
  ].join('\n')

  const parent = spawn(process.execPath, ['-e', parentScript], {
    stdio: 'ignore',
    windowsHide: true,
    detached: process.platform !== 'win32',
  })
  let pids
  t.after(async () => {
    for (const pid of pids ?? (parent.pid ? [parent.pid] : [])) {
      if (isAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          // Already exited.
        }
      }
    }
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(basename(directory).startsWith('ashore-process-tree-'))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  })

  for (let attempt = 0; attempt < 100 && !pids; attempt++) {
    const raw = await readFile(marker, 'utf8').catch(() => '')
    if (raw.endsWith(']')) pids = JSON.parse(raw)
    else await delay(30, undefined, { signal: t.signal })
  }
  assert.ok(Array.isArray(pids) && pids.length === 2, 'Expected parent and child PIDs to start')

  assert.equal(await terminateProcessTree(parent.pid), true)
  for (let attempt = 0; attempt < 40; attempt++) {
    if (pids.every((pid) => !isAlive(pid))) break
    await delay(50, undefined, { signal: t.signal })
  }
  for (const pid of pids) {
    assert.equal(isAlive(pid), false, `Expected PID ${pid} to exit after terminateProcessTree`)
  }
})
