import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createTestPlan, parseCliArgs, runLanes } from '../test.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

test('parseCliArgs supports --serial and rejects unknown arguments', () => {
  assert.deepEqual(parseCliArgs([]), { serial: false })
  assert.deepEqual(parseCliArgs(['--serial']), { serial: true })
  assert.throws(() => parseCliArgs(['--unknown']), /Unknown argument/)
})

test('createTestPlan covers all testable workspaces, aligns commands and isolates browser suites', () => {
  const plan = createTestPlan()
  const suites = [...plan.lanes.browser, ...plan.lanes.node]
  const allTasks = [...plan.prepareBase, ...plan.prepareBundles, ...suites]
  assert.equal(new Set(allTasks.map((task) => task.name)).size, allTasks.length)

  for (const task of allTasks) {
    assert.equal(task.command, process.execPath)
    if (task.cwd) assert.ok(existsSync(task.cwd), `Missing cwd for ${task.name}`)
  }

  // Every workspace package defining a `test` script must be covered by the root test runner.
  const workspaceScripts = new Map()
  for (const parent of ['apps', 'packages']) {
    for (const entry of readdirSync(resolve(repoRoot, parent), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const manifestPath = resolve(repoRoot, parent, entry.name, 'package.json')
      if (!existsSync(manifestPath)) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (manifest.scripts?.test) workspaceScripts.set(manifest.name, manifest.scripts)
    }
  }
  const coveredWorkspaces = new Set(suites.map((task) => task.workspace).filter(Boolean))
  assert.deepEqual([...coveredWorkspaces].sort(), [...workspaceScripts.keys()].sort())

  // Keep each suite's CLI flags aligned with its workspace or root package.json script.
  const rootScripts = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).scripts
  const byName = new Map(suites.map((task) => [task.name, task]))
  assert.ok(
    workspaceScripts.get('@ashore/desktop').test.includes(byName.get('test:desktop').args.at(-1)),
  )
  assert.ok(
    workspaceScripts.get('@ashore/server').test.includes(byName.get('test:server').args.at(-1)),
  )
  assert.ok(workspaceScripts.get('@ashore/server').test.includes('--test-concurrency=2'))
  assert.ok(
    workspaceScripts
      .get('@ashore/agent-runtime')
      .test.includes(byName.get('test:runtime').args.at(-1)),
  )
  assert.ok(
    workspaceScripts
      .get('@ashore/chatgpt-auth')
      .test.includes(byName.get('test:chatgpt-auth').args.at(-1)),
  )
  assert.ok(workspaceScripts.get('@ashore/web').test.includes('vitest.config.ts'))
  assert.ok(workspaceScripts.get('@ashore/web')['test:e2e'].includes('playwright.config.ts'))
  assert.ok(rootScripts['test:boundaries'].includes(byName.get('test:boundaries').args.at(-1)))
  assert.ok(rootScripts['test:integration'].includes('test/integration/playwright.config.ts'))

  assert.deepEqual(plan.lanes.browser.map((task) => task.name).sort(), [
    'test:desktop',
    'test:integration',
    'test:web:e2e',
    'test:web:vitest',
  ])
})

test('runLanes runs lanes concurrently by default, sequentially with --serial, and honors AbortSignal', async () => {
  let active = 0
  let maxActive = 0
  const parallel = await runLanes(
    [
      [{ name: 'b1' }, { name: 'b2' }],
      [{ name: 'n1' }, { name: 'n2' }],
    ],
    {
      async execute(task) {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((done) => setTimeout(done, 15))
        active -= 1
        return {
          name: task.name,
          ok: task.name !== 'n1',
          code: task.name === 'n1' ? 1 : 0,
          durationMs: 15,
          output: '',
        }
      },
    },
  )
  assert.equal(maxActive, 2)
  assert.deepEqual(
    parallel.map((item) => item.name),
    ['b1', 'b2', 'n1', 'n2'],
  )
  assert.deepEqual(
    parallel.filter((item) => !item.ok).map((item) => item.name),
    ['n1'],
  )

  let maxSerial = 0
  const serialOrder = []
  await runLanes([[{ name: 'b1' }], [{ name: 'n1' }]], {
    serial: true,
    async execute(task) {
      active += 1
      maxSerial = Math.max(maxSerial, active)
      serialOrder.push(task.name)
      await new Promise((done) => setTimeout(done, 10))
      active -= 1
      return { name: task.name, ok: true, code: 0, durationMs: 10, output: '' }
    },
  })
  assert.equal(maxSerial, 1)
  assert.deepEqual(serialOrder, ['b1', 'n1'])

  const controller = new AbortController()
  const started = []
  await runLanes([[{ name: 'first' }, { name: 'second' }]], {
    serial: true,
    signal: controller.signal,
    async execute(task) {
      started.push(task.name)
      controller.abort()
      return { name: task.name, ok: true, code: 0, durationMs: 5, output: '' }
    },
  })
  assert.deepEqual(started, ['first'])
})
