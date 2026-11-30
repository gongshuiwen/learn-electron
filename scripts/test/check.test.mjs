import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  createCheckTasks,
  defaultConcurrency,
  oxlintThreadLimit,
  parseCliArgs,
  runProcess,
  runTasks,
} from '../check.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

test('defaultConcurrency and oxlintThreadLimit scale safely across CPU counts', () => {
  assert.equal(defaultConcurrency(1), 1)
  assert.equal(defaultConcurrency(2), 1)
  assert.equal(defaultConcurrency(4), 3)
  assert.equal(defaultConcurrency(12), 5)

  assert.equal(oxlintThreadLimit(1, 12), null)
  assert.equal(oxlintThreadLimit(2, 2), 1)
  assert.equal(oxlintThreadLimit(4, 4), 2)
  assert.equal(oxlintThreadLimit(5, 12), 4)
})

test('parseCliArgs handles targets, concurrency flags and rejects invalid inputs', () => {
  assert.deepEqual(parseCliArgs([], 12), { group: 'all', concurrency: 5 })
  assert.deepEqual(parseCliArgs(['typecheck'], 12), { group: 'typecheck', concurrency: 5 })
  assert.deepEqual(parseCliArgs(['--concurrency=3'], 12), { group: 'all', concurrency: 3 })
  assert.deepEqual(parseCliArgs(['typecheck', '--concurrency', '2'], 12), {
    group: 'typecheck',
    concurrency: 2,
  })

  assert.throws(() => parseCliArgs(['--concurrency=0']), /Invalid --concurrency/)
  assert.throws(() => parseCliArgs(['--concurrency=abc']), /Invalid --concurrency/)
  assert.throws(() => parseCliArgs(['--concurrency']), /Invalid --concurrency/)
  assert.throws(() => parseCliArgs(['unknown']), /Unknown argument/)
  assert.throws(() => parseCliArgs(['all', 'typecheck']), /Unexpected extra target/)
})

test('createCheckTasks stays aligned with package.json leaf checks and resolves existing entries', () => {
  const manifest = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'))
  const scripts = manifest.scripts
  const typecheckLeafNames = Object.keys(scripts)
    .filter((name) => name.startsWith('typecheck:'))
    .sort()

  const typecheckTasks = createCheckTasks('typecheck', { concurrency: 4, cpus: 12 })
  assert.deepEqual(typecheckTasks.map((task) => task.name).sort(), typecheckLeafNames)

  const allTasks = createCheckTasks('all', { concurrency: 5, cpus: 12 })
  assert.deepEqual(
    allTasks.map((task) => task.name).sort(),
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

  // Verify every task entry script exists on disk and retains its core CLI arguments.
  for (const task of allTasks) {
    assert.equal(task.command, process.execPath)
    const entryPath = resolve(repoRoot, task.args[0])
    assert.ok(existsSync(entryPath), `Missing CLI entry for ${task.name}: ${entryPath}`)
  }

  for (const task of typecheckTasks) {
    const projectFlagIndex = task.args.indexOf('-p')
    assert.ok(projectFlagIndex >= 0, `${task.name} must pass -p <tsconfig>`)
    const tsconfig = task.args[projectFlagIndex + 1]
    assert.equal(scripts[task.name], `tsc --noEmit -p ${tsconfig}`)
  }

  const lintTask = allTasks.find((task) => task.name === 'lint')
  assert.ok(lintTask.args.includes('--max-warnings'))
  assert.ok(lintTask.args.includes('--threads=4'))

  const serialLintTask = createCheckTasks('all', { concurrency: 1, cpus: 12 }).find(
    (task) => task.name === 'lint',
  )
  assert.ok(!serialLintTask.args.some((arg) => arg.startsWith('--threads=')))
})

test('runTasks enforces concurrency limit, collects all failures and honors AbortSignal', async () => {
  let active = 0
  let maxActive = 0
  const tasks = Array.from({ length: 6 }, (_, index) => ({ name: `task-${index}` }))
  const results = await runTasks(tasks, {
    concurrency: 2,
    async execute(task) {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((done) => setTimeout(done, 15))
      active -= 1
      const ok = task.name !== 'task-1' && task.name !== 'task-4'
      return { name: task.name, ok, code: ok ? 0 : 1, durationMs: 15, output: ok ? '' : 'boom' }
    },
  })

  assert.equal(maxActive, 2)
  assert.deepEqual(
    results.map((item) => item.name),
    tasks.map((item) => item.name),
  )
  assert.deepEqual(
    results.filter((item) => !item.ok).map((item) => item.name),
    ['task-1', 'task-4'],
  )

  const controller = new AbortController()
  const started = []
  const abortedResults = await runTasks(tasks, {
    concurrency: 1,
    signal: controller.signal,
    async execute(task) {
      started.push(task.name)
      if (started.length === 2) controller.abort()
      return { name: task.name, ok: true, code: 0, durationMs: 1, output: '' }
    },
  })
  assert.deepEqual(started, ['task-0', 'task-1'])
  assert.equal(abortedResults.length, 2)
})

test('runProcess captures success, non-zero exit output and spawn errors', async () => {
  const okResult = await runProcess({
    name: 'ok',
    command: process.execPath,
    args: ['-e', 'console.log("hello")'],
  })
  assert.equal(okResult.ok, true)
  assert.equal(okResult.code, 0)
  assert.match(okResult.output, /hello/)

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
