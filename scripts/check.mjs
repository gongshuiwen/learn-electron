import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism, freemem } from 'node:os'
import { dirname, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { createCachedExecutor } from './lib/check-cache.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const MIB = 1024 * 1024

const TYPECHECK_PROJECTS = [
  ['typecheck:integration', 'test/integration/tsconfig.json'],
  ['typecheck:server', 'apps/server/tsconfig.json'],
  ['typecheck:web-test', 'apps/web/test/tsconfig.json'],
  ['typecheck:web', 'tsconfig.web.json'],
  ['typecheck:desktop', 'tsconfig.node.json'],
]

/** Resolve a Node CLI entry from a dependency's package.json bin field (works under pnpm and npm). */
export function resolvePackageBin(packageName, binName = packageName) {
  const packageJsonPath = require.resolve(`${packageName}/package.json`)
  const manifest = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  const entry = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[binName]
  if (!entry) {
    throw new Error(`Package "${packageName}" does not declare bin "${binName}"`)
  }
  return resolve(dirname(packageJsonPath), entry)
}

export function defaultConcurrency(cpus = availableParallelism(), freeMemBytes = freemem()) {
  const cpuLimit = Math.max(1, Math.min(5, cpus - 1))
  if (!Number.isFinite(freeMemBytes)) return cpuLimit
  return Math.min(cpuLimit, Math.max(1, Math.floor(freeMemBytes / (512 * MIB))))
}

/**
 * Cap simultaneous heavy native compiler / type-aware linter processes so low-RAM hosts
 * avoid paging and CPU oversubscription while lighter tasks fill remaining slots.
 */
export function defaultHeavyConcurrency(concurrency, freeMemBytes = freemem()) {
  const memLimit = Number.isFinite(freeMemBytes)
    ? Math.max(1, Math.min(3, Math.floor(freeMemBytes / (768 * MIB))))
    : 3
  return Math.min(Math.max(1, concurrency), memLimit)
}

export function oxlintThreadLimit(concurrency, cpus = availableParallelism()) {
  if (concurrency <= 1) return null
  return Math.max(1, Math.min(6, Math.floor(cpus / 2)))
}

export function tscThreadLimit(concurrency, cpus = availableParallelism()) {
  if (concurrency <= 1) return null
  return Math.max(1, Math.min(4, Math.floor(cpus / 3)))
}

function isCiEnvironment(env = process.env) {
  const value = env?.CI
  return Boolean(value && value !== '0' && value !== 'false')
}

export function parseCliArgs(
  argv,
  { cpus = availableParallelism(), freeMemBytes = freemem(), env = process.env } = {},
) {
  let group = 'all'
  let groupSpecified = false
  let concurrency = defaultConcurrency(cpus, freeMemBytes)
  let useCache = !isCiEnvironment(env)

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--concurrency' || arg.startsWith('--concurrency=')) {
      const rawValue = arg === '--concurrency' ? argv[++index] : arg.slice('--concurrency='.length)
      const parsed = Number(rawValue)
      if (!rawValue || !Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid --concurrency value: ${rawValue ?? '(missing)'}`)
      }
      concurrency = parsed
      continue
    }
    if (arg === '--no-cache') {
      useCache = false
      continue
    }
    if (arg === 'all' || arg === 'typecheck') {
      if (groupSpecified) {
        throw new Error(`Unexpected extra target: ${arg}`)
      }
      group = arg
      groupSpecified = true
      continue
    }
    throw new Error(`Unknown argument: ${arg}`)
  }

  return { group, concurrency, useCache }
}

/**
 * Build static check tasks ordered longest-processing-time (LPT) first to minimize tail latency.
 * Heavy compiler/type-aware tasks are tagged so the scheduler caps peak memory usage
 * while filling remaining worker slots with lighter checks.
 * Task arguments stay aligned with the leaf scripts in root package.json.
 */
export function createCheckTasks(group = 'all', { concurrency, cpus, freeMemBytes } = {}) {
  const cpuCount = cpus ?? availableParallelism()
  const effectiveConcurrency = concurrency ?? defaultConcurrency(cpuCount, freeMemBytes)
  const tscBin = resolvePackageBin('typescript', 'tsc')
  const tscThreads = tscThreadLimit(effectiveConcurrency, cpuCount)

  const typecheckTasks = TYPECHECK_PROJECTS.map(([name, project]) => ({
    name,
    command: process.execPath,
    args: [tscBin, '--noEmit', '-p', project],
    ...(tscThreads ? { env: { GOMAXPROCS: String(tscThreads) } } : {}),
    heavy: true,
  }))

  if (group === 'typecheck') return typecheckTasks
  if (group !== 'all') {
    throw new Error(`Unknown check group: ${group}`)
  }

  const spectralBin = resolvePackageBin('@stoplight/spectral-cli', 'spectral')
  const oxlintBin = resolvePackageBin('oxlint')
  const oxfmtBin = resolvePackageBin('oxfmt')
  const threads = oxlintThreadLimit(effectiveConcurrency, cpuCount)

  return [
    {
      name: 'lint',
      command: process.execPath,
      args: [oxlintBin, '.', '--max-warnings', '0', ...(threads ? [`--threads=${threads}`] : [])],
      ...(threads ? { env: { GOMAXPROCS: String(threads) } } : {}),
      heavy: true,
    },
    typecheckTasks[0],
    typecheckTasks[1],
    {
      name: 'lint:api',
      command: process.execPath,
      args: [
        spectralBin,
        'lint',
        'api/openapi.yaml',
        '--ruleset',
        'api/.spectral.yaml',
        '--fail-severity',
        'warn',
      ],
    },
    {
      name: 'check:client',
      command: process.execPath,
      args: ['scripts/generate-client.mjs', '--check'],
    },
    typecheckTasks[2],
    typecheckTasks[3],
    typecheckTasks[4],
    {
      name: 'check:server-api',
      command: process.execPath,
      args: ['scripts/generate-server-api.mjs', '--check'],
    },
    {
      name: 'check:web-modules',
      command: process.execPath,
      args: ['scripts/check-web-modules.mjs'],
    },
    {
      name: 'check:server-modules',
      command: process.execPath,
      args: ['scripts/check-server-modules.mjs'],
    },
    {
      name: 'format:check',
      command: process.execPath,
      args: [oxfmtBin, '--check', '.'],
    },
  ]
}

export function runProcess(task, { cwd = repoRoot, activeChildren } = {}) {
  return new Promise((resolveResult) => {
    const start = performance.now()
    const chunks = []
    let settled = false
    const finish = (code, extraError) => {
      if (settled) return
      settled = true
      if (extraError) chunks.push(extraError)
      resolveResult({
        name: task.name,
        ok: code === 0,
        code,
        durationMs: performance.now() - start,
        output: chunks.join(''),
      })
    }

    const child = spawn(task.command, task.args, {
      cwd,
      env: task.env ? { ...process.env, ...task.env } : process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    activeChildren?.add(child)

    child.stdout.on('data', (chunk) => {
      chunks.push(chunk.toString())
    })
    child.stderr.on('data', (chunk) => {
      chunks.push(chunk.toString())
    })
    child.on('error', (error) => {
      activeChildren?.delete(child)
      finish(1, `${error.message}\n`)
    })
    child.on('close', (code, signal) => {
      activeChildren?.delete(child)
      const exitCode = code ?? (signal ? 1 : 0)
      finish(exitCode, signal ? `Terminated by signal ${signal}\n` : '')
    })
  })
}

export async function runTasks(
  tasks,
  { concurrency, maxHeavy, execute = runProcess, onResult, signal } = {},
) {
  const limit = Math.max(1, Math.min(concurrency ?? defaultConcurrency(), tasks.length || 1))
  const heavyLimit = Math.max(1, Math.min(maxHeavy ?? limit, limit))
  const started = new Array(tasks.length).fill(false)
  const results = new Array(tasks.length)
  let activeHeavy = 0
  let remaining = tasks.length
  const waiters = []

  function notifyWaiters() {
    while (waiters.length > 0) {
      waiters.shift()()
    }
  }

  function pickNextIndex() {
    for (let index = 0; index < tasks.length; index += 1) {
      if (started[index]) continue
      if (tasks[index].heavy && activeHeavy >= heavyLimit) continue
      started[index] = true
      return index
    }
    return -1
  }

  async function worker() {
    while (remaining > 0 && !signal?.aborted) {
      const current = pickNextIndex()
      if (current === -1) {
        if (activeHeavy === 0) break
        await new Promise((wake) => waiters.push(wake))
        continue
      }
      const task = tasks[current]
      if (task.heavy) activeHeavy += 1
      let result
      try {
        result = await execute(task)
      } finally {
        if (task.heavy) activeHeavy -= 1
        remaining -= 1
        notifyWaiters()
      }
      results[current] = result
      onResult?.(result)
    }
  }

  const onAbort = () => notifyWaiters()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await Promise.all(Array.from({ length: limit }, () => worker()))
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  return results.filter(Boolean)
}

function formatDuration(ms) {
  return `${(ms / 1000).toFixed(2)}s`
}

async function main() {
  const freeMemBytes = freemem()
  const { group, concurrency, useCache } = parseCliArgs(process.argv.slice(2), { freeMemBytes })
  const tasks = createCheckTasks(group, { concurrency, freeMemBytes })
  const maxHeavy = defaultHeavyConcurrency(concurrency, freeMemBytes)
  const activeChildren = new Set()
  const controller = new AbortController()
  const cachedExecutor = createCachedExecutor({
    root: repoRoot,
    useCache,
    execute: (task) => runProcess(task, { cwd: repoRoot, activeChildren }),
  })

  const handleSignal = (signal) => {
    controller.abort()
    for (const child of activeChildren) {
      child.kill()
    }
    process.exitCode = signal === 'SIGINT' ? 130 : 143
  }
  process.on('SIGINT', handleSignal)
  process.on('SIGTERM', handleSignal)

  const start = performance.now()
  try {
    const results = await runTasks(tasks, {
      concurrency,
      maxHeavy,
      signal: controller.signal,
      execute: cachedExecutor.execute,
      onResult(result) {
        if (controller.signal.aborted) return
        const tag = result.ok ? '[ok]  ' : '[fail]'
        const suffix = result.cached ? ', cached' : ''
        console.log(
          `${tag} ${result.name.padEnd(22)} (${formatDuration(result.durationMs)}${suffix})`,
        )
      },
    })

    if (controller.signal.aborted) return

    cachedExecutor.flush()

    const failed = results.filter((result) => !result.ok)
    const cachedCount = results.filter((result) => result.cached).length
    const elapsed = formatDuration(performance.now() - start)
    const effectiveConcurrency = Math.min(concurrency, tasks.length)
    const effectiveHeavy = Math.min(maxHeavy, tasks.filter((task) => task.heavy).length || maxHeavy)
    if (failed.length) {
      for (const item of failed) {
        if (item.output.trim()) {
          process.stderr.write(`\n--- ${item.name} ---\n${item.output.trimEnd()}\n`)
        }
      }
      console.error(
        `\n${failed.length}/${results.length} checks failed in ${elapsed}: ${failed.map((item) => item.name).join(', ')}`,
      )
      process.exitCode = 1
      return
    }
    const details = [
      `concurrency=${effectiveConcurrency}`,
      `heavy=${effectiveHeavy}`,
      ...(cachedCount > 0 ? [`cached=${cachedCount}`] : []),
    ].join(', ')
    console.log(`All ${results.length} checks passed in ${elapsed} (${details})`)
  } finally {
    process.off('SIGINT', handleSignal)
    process.off('SIGTERM', handleSignal)
  }
}

if (import.meta.main) {
  await main()
}
