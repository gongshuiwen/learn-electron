import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  CHECK_CACHE_SPECS,
  computeTaskFingerprint,
  createCachedExecutor,
} from '../lib/check-cache.mjs'
import {
  defaultConcurrency,
  defaultHeavyConcurrency,
  resolvePackageBin,
  runProcess,
  runTasks,
} from '../lib/task-runner.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MIB = 1024 * 1024
const GIB = 1024 * MIB

function listWorkspaces() {
  const workspaces = []
  for (const parent of ['apps', 'packages']) {
    for (const entry of readdirSync(resolve(repoRoot, parent), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const dir = resolve(repoRoot, parent, entry.name)
      const manifestPath = resolve(dir, 'package.json')
      if (!existsSync(manifestPath)) continue
      workspaces.push({
        dir,
        relDir: `${parent}/${entry.name}`,
        manifest: JSON.parse(readFileSync(manifestPath, 'utf8')),
      })
    }
  }
  return workspaces
}

test('defaultConcurrency and defaultHeavyConcurrency scale safely across CPU and memory', () => {
  assert.equal(defaultConcurrency(1, 8 * GIB), 1)
  assert.equal(defaultConcurrency(2, 8 * GIB), 1)
  assert.equal(defaultConcurrency(4, 8 * GIB), 3)
  assert.equal(defaultConcurrency(12, 8 * GIB), 5)

  assert.equal(defaultConcurrency(12, 2 * GIB), 4)
  assert.equal(defaultConcurrency(12, 1 * GIB), 2)
  assert.equal(defaultConcurrency(12, 400 * MIB), 1)

  assert.equal(defaultHeavyConcurrency(5, 8 * GIB), 3)
  assert.equal(defaultHeavyConcurrency(4, 2.5 * GIB), 3)
  assert.equal(defaultHeavyConcurrency(4, 1.9 * GIB), 2)
  assert.equal(defaultHeavyConcurrency(4, 1.2 * GIB), 1)
  assert.equal(defaultHeavyConcurrency(1, 8 * GIB), 1)
})

test('turbo.json tasks, workspace scripts, globalDependencies and oxlint scope stay complete and aligned', () => {
  const rootManifest = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'))
  const turboConfig = JSON.parse(readFileSync(resolve(repoRoot, 'turbo.json'), 'utf8'))
  const workspaces = listWorkspaces()
  const byName = new Map(workspaces.map((ws) => [ws.manifest.name, ws]))

  // Every globalDependency in turbo.json must exist at repository root.
  for (const relPath of turboConfig.globalDependencies ?? []) {
    assert.ok(existsSync(resolve(repoRoot, relPath)), `Missing globalDependency: ${relPath}`)
  }

  // Every workspace must define standardized typecheck, lint and its own tsconfig.json.
  for (const ws of workspaces) {
    assert.ok(ws.manifest.scripts?.typecheck, `${ws.manifest.name} missing typecheck script`)
    assert.ok(ws.manifest.scripts?.lint, `${ws.manifest.name} missing lint script`)
    assert.ok(
      existsSync(resolve(ws.dir, 'tsconfig.json')),
      `${ws.manifest.name} missing tsconfig.json`,
    )
  }

  // Every package#task and //#root-task entry in turbo.json must reference a real script.
  for (const taskKey of Object.keys(turboConfig.tasks ?? {})) {
    if (taskKey.startsWith('//#')) {
      const rootScript = taskKey.slice(3)
      assert.ok(
        rootManifest.scripts?.[rootScript],
        `turbo.json root task "${taskKey}" has no matching root script`,
      )
      continue
    }
    const hashIndex = taskKey.indexOf('#')
    if (hashIndex !== -1) {
      const pkgName = taskKey.slice(0, hashIndex)
      const scriptName = taskKey.slice(hashIndex + 1)
      const ws = byName.get(pkgName)
      assert.ok(ws, `turbo.json references unknown workspace "${pkgName}" in "${taskKey}"`)
      assert.ok(
        ws.manifest.scripts?.[scriptName],
        `turbo.json task "${taskKey}" has no matching script in ${pkgName}`,
      )
    }
  }

  // Verify every root task referenced by root check/typecheck/lint commands exists in turbo.json.
  for (const entryScript of ['check', 'typecheck', 'lint']) {
    const command = rootManifest.scripts[entryScript] ?? ''
    for (const match of command.matchAll(/\/\/#[\w:-]+/g)) {
      assert.ok(
        match[0] in turboConfig.tasks,
        `Root script "${entryScript}" invokes undeclared turbo root task ${match[0]}`,
      )
    }
  }

  // Verify check-cache specs used by scripts/test.mjs remain valid after tsconfig relocation.
  for (const [taskName, spec] of Object.entries(CHECK_CACHE_SPECS)) {
    const fingerprint = computeTaskFingerprint(repoRoot, spec)
    assert.match(fingerprint ?? '', /^[a-f0-9]{64}$/, `Invalid fingerprint for ${taskName}`)
  }

  // Ensure partitioned workspace lint + root lint:root cover 100% of files linted by root `oxlint .`.
  const oxlintBin = resolvePackageBin('oxlint')
  const listFiles = (args, cwd = repoRoot) => {
    const run = spawnSync(process.execPath, [oxlintBin, ...args], {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    })
    assert.ifError(run.error)
    assert.equal(run.status, 0, run.stdout + run.stderr)
    return run.stdout
      .split(/\r?\n/)
      .map((line) => line.trim().replaceAll('\\', '/'))
      .filter(Boolean)
  }

  const allRootFiles = new Set(listFiles(['--debug=files', '.']))
  const partitioned = new Set(
    listFiles([
      '--debug=files',
      '--ignore-pattern',
      'apps/**',
      '--ignore-pattern',
      'packages/**',
      '.',
    ]),
  )
  for (const ws of workspaces) {
    for (const file of listFiles(['-c', '../../.oxlintrc.json', '--debug=files', '.'], ws.dir)) {
      partitioned.add(`${ws.relDir}/${file}`)
    }
  }

  const missing = [...allRootFiles].filter((file) => !partitioned.has(file)).sort()
  const extra = [...partitioned].filter((file) => !allRootFiles.has(file)).sort()
  assert.deepEqual(missing, [], `Files missed by partitioned lint: ${missing.join(', ')}`)
  assert.deepEqual(extra, [], `Unexpected extra files in partitioned lint: ${extra.join(', ')}`)
})

test('runTasks enforces concurrency and heavy limits, backfills light tasks, collects failures and honors AbortSignal', async () => {
  let active = 0
  let maxActive = 0
  let activeHeavy = 0
  let maxActiveHeavy = 0
  const tasks = [
    { name: 'heavy-0', heavy: true },
    { name: 'heavy-1', heavy: true },
    { name: 'heavy-2', heavy: true },
    { name: 'light-0', heavy: false },
    { name: 'light-1', heavy: false },
    { name: 'heavy-3', heavy: true },
  ]
  const results = await runTasks(tasks, {
    concurrency: 4,
    maxHeavy: 2,
    async execute(task) {
      active += 1
      maxActive = Math.max(maxActive, active)
      if (task.heavy) {
        activeHeavy += 1
        maxActiveHeavy = Math.max(maxActiveHeavy, activeHeavy)
      }
      await new Promise((done) => setTimeout(done, task.heavy ? 30 : 10))
      if (task.heavy) activeHeavy -= 1
      active -= 1
      const ok = task.name !== 'heavy-1' && task.name !== 'light-1'
      return { name: task.name, ok, code: ok ? 0 : 1, durationMs: 15, output: ok ? '' : 'boom' }
    },
  })

  assert.equal(maxActive, 4)
  assert.equal(maxActiveHeavy, 2)
  assert.deepEqual(
    results.map((item) => item.name),
    tasks.map((item) => item.name),
  )
  assert.deepEqual(
    results.filter((item) => !item.ok).map((item) => item.name),
    ['heavy-1', 'light-1'],
  )

  const controller = new AbortController()
  const started = []
  const abortedResults = await runTasks(
    [
      { name: 'h0', heavy: true },
      { name: 'h1', heavy: true },
      { name: 'h2', heavy: true },
    ],
    {
      concurrency: 3,
      maxHeavy: 1,
      signal: controller.signal,
      async execute(task) {
        started.push(task.name)
        await new Promise((done) => setTimeout(done, 10))
        controller.abort()
        return { name: task.name, ok: true, code: 0, durationMs: 10, output: '' }
      },
    },
  )
  assert.deepEqual(started, ['h0'])
  assert.equal(abortedResults.length, 1)
})

test('runProcess captures output, forwards task env, handles non-zero exits and spawn errors', async () => {
  const okResult = await runProcess({
    name: 'ok',
    command: process.execPath,
    args: ['-e', 'console.log(process.env.TEST_CHECK_ENV)'],
    env: { TEST_CHECK_ENV: 'forwarded-value' },
  })
  assert.equal(okResult.ok, true)
  assert.equal(okResult.code, 0)
  assert.match(okResult.output, /forwarded-value/)

  const failResult = await runProcess({
    name: 'fail',
    command: process.execPath,
    args: ['-e', 'console.log("out"); console.error("err"); process.exit(2)'],
  })
  assert.equal(failResult.ok, false)
  assert.equal(failResult.code, 2)
  assert.match(failResult.output, /out/)
  assert.match(failResult.output, /err/)

  const missingResult = await runProcess({
    name: 'missing',
    command: resolve(repoRoot, 'non-existent-executable-for-test'),
    args: [],
  })
  assert.equal(missingResult.ok, false)
  assert.equal(missingResult.code, 1)
  assert.ok(missingResult.output.length > 0)
})

test('createCachedExecutor caches verified input+output fingerprints and invalidates on edits, missing files, failures and TOCTOU', async (t) => {
  const workDir = await mkdtemp(join(tmpdir(), 'ashore-check-cache-'))
  t.after(async () => {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5 })
  })

  await mkdir(join(workDir, 'api/nested'), { recursive: true })
  await mkdir(join(workDir, 'out'), { recursive: true })
  await writeFile(join(workDir, 'api/openapi.yaml'), 'openapi: 3.1.0\n')
  await writeFile(join(workDir, 'api/nested/schema.yaml'), 'type: string\n')
  await writeFile(join(workDir, 'config.json'), '{"fmt":true}\n')
  await writeFile(join(workDir, 'out/generated.ts'), 'export const v = 1\n')

  const cachePath = join(workDir, '.cache/check-fingerprints.json')
  const specs = {
    'check:demo': {
      paths: ['api', 'config.json', 'out/generated.ts'],
      packages: ['demo-tool'],
    },
  }
  const task = { name: 'check:demo' }
  const resolveVersion = () => '1.0.0'

  // Corrupt cache file is safely ignored.
  await mkdir(dirname(cachePath), { recursive: true })
  await writeFile(cachePath, '{not-valid-json')

  let runs = 0
  const okExecute = async () => {
    runs += 1
    return { name: task.name, ok: true, code: 0, durationMs: 5, output: '' }
  }

  // First run: miss -> executes and persists fingerprint.
  const first = createCachedExecutor({
    root: workDir,
    cachePath,
    specs,
    execute: okExecute,
    resolveVersion,
  })
  const firstResult = await first.execute(task)
  first.flush()
  assert.equal(runs, 1)
  assert.equal(firstResult.ok, true)
  assert.ok(!firstResult.cached)

  // Second run with unchanged inputs and outputs: cache hit without executing.
  const second = createCachedExecutor({
    root: workDir,
    cachePath,
    specs,
    execute: okExecute,
    resolveVersion,
  })
  const secondResult = await second.execute(task)
  assert.equal(runs, 1)
  assert.equal(secondResult.ok, true)
  assert.equal(secondResult.cached, true)

  // --no-cache (useCache: false) always runs and skips cache lookup.
  const noCache = createCachedExecutor({
    root: workDir,
    cachePath,
    useCache: false,
    specs,
    execute: okExecute,
    resolveVersion,
  })
  const noCacheResult = await noCache.execute(task)
  assert.equal(runs, 2)
  assert.ok(!noCacheResult.cached)

  // Hand-edited generated output invalidates cache; failure evicts stale entry.
  await writeFile(join(workDir, 'out/generated.ts'), 'export const v = 999 // hand-edited\n')
  const failing = createCachedExecutor({
    root: workDir,
    cachePath,
    specs,
    execute: async () => {
      runs += 1
      return { name: task.name, ok: false, code: 1, durationMs: 5, output: 'stale' }
    },
    resolveVersion,
  })
  const failResult = await failing.execute(task)
  failing.flush()
  assert.equal(runs, 3)
  assert.equal(failResult.ok, false)
  assert.equal(JSON.parse(readFileSync(cachePath, 'utf8')).entries['check:demo'], undefined)

  // Missing generated output produces null fingerprint and forces real execution.
  await rm(join(workDir, 'out/generated.ts'))
  assert.equal(computeTaskFingerprint(workDir, specs['check:demo'], { resolveVersion }), null)

  // TOCTOU: file mutated during execution must not be cached.
  await writeFile(join(workDir, 'out/generated.ts'), 'export const v = 1\n')
  const toctou = createCachedExecutor({
    root: workDir,
    cachePath,
    specs,
    execute: async () => {
      runs += 1
      await writeFile(join(workDir, 'api/nested/schema.yaml'), 'type: integer\n')
      return { name: task.name, ok: true, code: 0, durationMs: 5, output: '' }
    },
    resolveVersion,
  })
  await toctou.execute(task)
  toctou.flush()
  assert.equal(runs, 4)
  assert.equal(JSON.parse(readFileSync(cachePath, 'utf8')).entries['check:demo'], undefined)
})
