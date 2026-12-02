import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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
  createCheckTasks,
  defaultConcurrency,
  defaultHeavyConcurrency,
  oxlintThreadLimit,
  parseCliArgs,
  runProcess,
  runTasks,
  tscThreadLimit,
} from '../check.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MIB = 1024 * 1024
const GIB = 1024 * MIB

test('defaultConcurrency, defaultHeavyConcurrency and oxlintThreadLimit scale safely across CPU and memory', () => {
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

  assert.equal(oxlintThreadLimit(1, 12), null)
  assert.equal(oxlintThreadLimit(2, 2), 1)
  assert.equal(oxlintThreadLimit(4, 4), 2)
  assert.equal(oxlintThreadLimit(5, 12), 6)
  assert.equal(oxlintThreadLimit(5, 16), 6)

  assert.equal(tscThreadLimit(1, 12), null)
  assert.equal(tscThreadLimit(3, 4), 1)
  assert.equal(tscThreadLimit(4, 8), 2)
  assert.equal(tscThreadLimit(5, 12), 4)
  assert.equal(tscThreadLimit(5, 16), 4)
})

test('parseCliArgs handles targets, concurrency, cache flags, CI env and rejects invalid inputs', () => {
  const localHost = { cpus: 12, freeMemBytes: 8 * GIB, env: {} }
  assert.deepEqual(parseCliArgs([], localHost), {
    group: 'all',
    concurrency: 5,
    useCache: true,
  })
  assert.deepEqual(parseCliArgs(['typecheck'], localHost), {
    group: 'typecheck',
    concurrency: 5,
    useCache: true,
  })
  assert.deepEqual(parseCliArgs(['--concurrency=3'], localHost), {
    group: 'all',
    concurrency: 3,
    useCache: true,
  })
  assert.deepEqual(parseCliArgs(['typecheck', '--concurrency', '2', '--no-cache'], localHost), {
    group: 'typecheck',
    concurrency: 2,
    useCache: false,
  })
  assert.deepEqual(parseCliArgs([], { cpus: 12, freeMemBytes: 8 * GIB, env: { CI: 'true' } }), {
    group: 'all',
    concurrency: 5,
    useCache: false,
  })
  assert.deepEqual(parseCliArgs([], { cpus: 12, freeMemBytes: 8 * GIB, env: { CI: 'false' } }), {
    group: 'all',
    concurrency: 5,
    useCache: true,
  })

  assert.throws(() => parseCliArgs(['--concurrency=0'], localHost), /Invalid --concurrency/)
  assert.throws(() => parseCliArgs(['--concurrency=abc'], localHost), /Invalid --concurrency/)
  assert.throws(() => parseCliArgs(['--concurrency'], localHost), /Invalid --concurrency/)
  assert.throws(() => parseCliArgs(['unknown'], localHost), /Unknown argument/)
  assert.throws(() => parseCliArgs(['all', 'typecheck'], localHost), /Unexpected extra target/)
})

test('createCheckTasks stays aligned with package.json leaf checks, heavy tags, GOMAXPROCS and cache specs', () => {
  const manifest = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'))
  const scripts = manifest.scripts
  const typecheckLeafNames = Object.keys(scripts)
    .filter((name) => name.startsWith('typecheck:'))
    .sort()

  const typecheckTasks = createCheckTasks('typecheck', { concurrency: 4, cpus: 12 })
  assert.deepEqual(typecheckTasks.map((task) => task.name).sort(), typecheckLeafNames)
  assert.ok(typecheckTasks.every((task) => task.heavy === true))

  const allTasks = createCheckTasks('all', { concurrency: 5, cpus: 12 })
  const allTaskNames = allTasks.map((task) => task.name)
  assert.deepEqual(
    [...allTaskNames].sort(),
    [
      'check:client',
      'check:server-api',
      'check:server-modules',
      'check:web-modules',
      'format:check',
      'lint',
      'lint:api',
      ...typecheckLeafNames,
    ].sort(),
  )

  for (const task of allTasks) {
    assert.equal(task.command, process.execPath)
    const entryPath = resolve(repoRoot, task.args[0])
    assert.ok(existsSync(entryPath), `Missing CLI entry for ${task.name}: ${entryPath}`)
    const expectHeavy = task.name === 'lint' || task.name.startsWith('typecheck:')
    assert.equal(Boolean(task.heavy), expectHeavy, `Unexpected heavy flag on ${task.name}`)
  }

  for (const task of typecheckTasks) {
    const projectFlagIndex = task.args.indexOf('-p')
    assert.ok(projectFlagIndex >= 0, `${task.name} must pass -p <tsconfig>`)
    const tsconfig = task.args[projectFlagIndex + 1]
    assert.equal(scripts[task.name], `tsc --noEmit -p ${tsconfig}`)
    assert.equal(task.env?.GOMAXPROCS, '4')
  }

  const serialTypecheckTasks = createCheckTasks('typecheck', { concurrency: 1, cpus: 12 })
  assert.ok(serialTypecheckTasks.every((task) => task.env === undefined))

  assert.equal(allTasks[0].name, 'lint')
  const lintTask = allTasks[0]
  assert.ok(lintTask.args.includes('--max-warnings'))
  assert.ok(lintTask.args.includes('--threads=6'))
  assert.equal(lintTask.env?.GOMAXPROCS, '6')

  const serialLintTask = createCheckTasks('all', { concurrency: 1, cpus: 12 }).find(
    (task) => task.name === 'lint',
  )
  assert.ok(!serialLintTask.args.some((arg) => arg.startsWith('--threads=')))
  assert.equal(serialLintTask.env, undefined)

  // Ensure every cache spec maps to a real task and valid repository files/packages.
  for (const [taskName, spec] of Object.entries(CHECK_CACHE_SPECS)) {
    assert.ok(allTaskNames.includes(taskName), `Cache spec references unknown task: ${taskName}`)
    const fingerprint = computeTaskFingerprint(repoRoot, spec)
    assert.match(fingerprint ?? '', /^[a-f0-9]{64}$/, `Invalid fingerprint for ${taskName}`)
  }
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
