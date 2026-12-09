import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const require = createRequire(import.meta.url)

function resolveBin(pkgName, binName = pkgName) {
  const manifestPath = require.resolve(`${pkgName}/package.json`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const entry = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[binName]
  assert.ok(entry, `Unable to resolve bin "${binName}" for package "${pkgName}"`)
  return resolve(dirname(manifestPath), entry)
}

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

function parseTurboRefs(command) {
  return [...command.matchAll(/(?:\/\/|@[\w-]+\/[\w-]+)#[\w:-]+/g)].map((match) => match[0])
}

test('turbo.json tasks, workspace scripts, globalDependencies and test lanes stay complete and aligned', () => {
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

  // Every package#task and //#root-task entry (and explicit dependsOn ref) must resolve cleanly.
  const verifyRef = (ref, sourceLabel, { allowVirtual = false } = {}) => {
    if (ref.startsWith('//#')) {
      const rootScript = ref.slice(3)
      assert.ok(
        rootManifest.scripts?.[rootScript],
        `${sourceLabel} references missing root script "${rootScript}" (${ref})`,
      )
      return
    }
    const hashIndex = ref.indexOf('#')
    if (hashIndex !== -1) {
      const pkgName = ref.slice(0, hashIndex)
      const taskName = ref.slice(hashIndex + 1)
      const ws = byName.get(pkgName)
      assert.ok(ws, `${sourceLabel} references unknown workspace "${pkgName}" (${ref})`)
      if (allowVirtual && taskName === 'transit') return
      assert.ok(
        ws.manifest.scripts?.[taskName],
        `${sourceLabel} references missing script "${taskName}" in ${pkgName} (${ref})`,
      )
    }
  }

  for (const [taskKey, taskDef] of Object.entries(turboConfig.tasks ?? {})) {
    verifyRef(taskKey, `turbo.json task "${taskKey}"`)
    for (const dep of taskDef.dependsOn ?? []) {
      if (dep.includes('#')) {
        verifyRef(dep, `turbo.json dependsOn of "${taskKey}"`, { allowVirtual: true })
      }
    }
  }

  // Every root Turbo entry script must reference declared tasks.
  for (const entryScript of ['check', 'typecheck', 'lint', 'test:node', 'test:ui']) {
    const command = rootManifest.scripts[entryScript] ?? ''
    for (const ref of parseTurboRefs(command)) {
      const taskName = ref.includes('#') && !ref.startsWith('//#') ? ref.split('#')[1] : ref
      assert.ok(
        ref in turboConfig.tasks || taskName in turboConfig.tasks,
        `Root script "${entryScript}" invokes undeclared turbo task "${ref}"`,
      )
    }
  }

  // Full `pnpm test` runs pure-Node suites first, then serialized UI suites.
  assert.equal(rootManifest.scripts.test, 'pnpm run test:node && pnpm run test:ui')
  assert.match(rootManifest.scripts['test:ui'], /--concurrency=1\b/)
  assert.match(rootManifest.scripts['test:web'], /--concurrency=1\b/)

  const nodeRefs = parseTurboRefs(rootManifest.scripts['test:node'])
  const uiRefs = parseTurboRefs(rootManifest.scripts['test:ui'])
  assert.deepEqual([...uiRefs].sort(), [
    '//#test:integration:run',
    '@ashore/desktop#test',
    '@ashore/web#test:browser',
    '@ashore/web#test:e2e',
  ])
  for (const ref of uiRefs) {
    assert.ok(!nodeRefs.includes(ref), `UI suite "${ref}" must not run in parallel test:node`)
  }

  // Every workspace defining a `test` script must be covered by `test:node` or `test:ui`.
  const testableWorkspaces = workspaces
    .filter((ws) => Boolean(ws.manifest.scripts?.test))
    .map((ws) => ws.manifest.name)
    .sort()
  const coveredWorkspaces = [
    ...new Set(
      [...nodeRefs, ...uiRefs]
        .filter((ref) => !ref.startsWith('//#'))
        .map((ref) => ref.slice(0, ref.indexOf('#'))),
    ),
  ].sort()
  assert.deepEqual(coveredWorkspaces, testableWorkspaces)

  // Turbo-invoked leaf test scripts must not declare `pretest` or nest `pnpm ... build`.
  for (const ref of [...nodeRefs, ...uiRefs]) {
    if (ref.startsWith('//#')) {
      const script = rootManifest.scripts[ref.slice(3)]
      assert.ok(
        !script.includes('pnpm run build'),
        `${ref} must rely on Turbo dependsOn, not nested build`,
      )
      continue
    }
    const [pkgName, taskName] = ref.split('#')
    const scripts = byName.get(pkgName).manifest.scripts
    if (taskName === 'test') {
      assert.equal(
        scripts.pretest,
        undefined,
        `${pkgName} must not define pretest alongside Turbo dependsOn`,
      )
    }
    assert.ok(
      !scripts[taskName].includes('pnpm -w run build'),
      `${ref} must rely on Turbo dependsOn, not nested build`,
    )
  }
})

test('partitioned workspace lint + root lint:root cover 100% of files linted by root oxlint', () => {
  const workspaces = listWorkspaces()
  const oxlintBin = resolveBin('oxlint')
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
