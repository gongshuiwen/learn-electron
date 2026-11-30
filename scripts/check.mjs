import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { dirname, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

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

export function defaultConcurrency(cpus = availableParallelism()) {
  return Math.max(1, Math.min(5, cpus - 1))
}

export function oxlintThreadLimit(concurrency, cpus = availableParallelism()) {
  if (concurrency <= 1) return null
  return Math.max(1, Math.min(4, Math.floor(cpus / 2)))
}

export function parseCliArgs(argv, cpus = availableParallelism()) {
  let group = 'all'
  let groupSpecified = false
  let concurrency = defaultConcurrency(cpus)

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

  return { group, concurrency }
}

/**
 * Build static check tasks ordered longest-processing-time (LPT) first to minimize tail latency.
 * Task arguments stay aligned with the leaf scripts in root package.json.
 */
export function createCheckTasks(group = 'all', { concurrency, cpus } = {}) {
  const cpuCount = cpus ?? availableParallelism()
  const effectiveConcurrency = concurrency ?? defaultConcurrency(cpuCount)
  const tscBin = resolvePackageBin('typescript', 'tsc')

  const typecheckTasks = [
    {
      name: 'typecheck:integration',
      command: process.execPath,
      args: [tscBin, '--noEmit', '-p', 'test/integration/tsconfig.json'],
    },
    {
      name: 'typecheck:server',
      command: process.execPath,
      args: [tscBin, '--noEmit', '-p', 'apps/server/tsconfig.json'],
    },
    {
      name: 'typecheck:web-test',
      command: process.execPath,
      args: [tscBin, '--noEmit', '-p', 'apps/web/test/tsconfig.json'],
    },
    {
      name: 'typecheck:desktop',
      command: process.execPath,
      args: [tscBin, '--noEmit', '-p', 'tsconfig.node.json'],
    },
    {
      name: 'typecheck:web',
      command: process.execPath,
      args: [tscBin, '--noEmit', '-p', 'tsconfig.web.json'],
    },
  ]

  if (group === 'typecheck') return typecheckTasks
  if (group !== 'all') {
    throw new Error(`Unknown check group: ${group}`)
  }

  const spectralBin = resolvePackageBin('@stoplight/spectral-cli', 'spectral')
  const oxlintBin = resolvePackageBin('oxlint')
  const oxfmtBin = resolvePackageBin('oxfmt')
  const threads = oxlintThreadLimit(effectiveConcurrency, cpuCount)

  return [
    typecheckTasks[0],
    typecheckTasks[1],
    {
      name: 'lint',
      command: process.execPath,
      args: [oxlintBin, '.', '--max-warnings', '0', ...(threads ? [`--threads=${threads}`] : [])],
    },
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
    typecheckTasks[2],
    {
      name: 'check:client',
      command: process.execPath,
      args: ['scripts/generate-client.mjs', '--check'],
    },
    typecheckTasks[3],
    typecheckTasks[4],
    {
      name: 'check:web-modules',
      command: process.execPath,
      args: ['scripts/check-web-modules.mjs'],
    },
    {
      name: 'check:server-api',
      command: process.execPath,
      args: ['scripts/generate-server-api.mjs', '--check'],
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
  { concurrency, execute = runProcess, onResult, signal } = {},
) {
  const limit = Math.max(1, Math.min(concurrency ?? defaultConcurrency(), tasks.length || 1))
  let nextIndex = 0
  const results = new Array(tasks.length)

  async function worker() {
    while (nextIndex < tasks.length && !signal?.aborted) {
      const current = nextIndex
      nextIndex += 1
      const result = await execute(tasks[current])
      results[current] = result
      onResult?.(result)
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()))
  return results.filter(Boolean)
}

function formatDuration(ms) {
  return `${(ms / 1000).toFixed(2)}s`
}

async function main() {
  const { group, concurrency } = parseCliArgs(process.argv.slice(2))
  const tasks = createCheckTasks(group, { concurrency })
  const activeChildren = new Set()
  const controller = new AbortController()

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
      signal: controller.signal,
      execute: (task) => runProcess(task, { cwd: repoRoot, activeChildren }),
      onResult(result) {
        if (controller.signal.aborted) return
        const tag = result.ok ? '[ok]  ' : '[fail]'
        console.log(`${tag} ${result.name.padEnd(22)} (${formatDuration(result.durationMs)})`)
      },
    })

    if (controller.signal.aborted) return

    const failed = results.filter((result) => !result.ok)
    const elapsed = formatDuration(performance.now() - start)
    const effectiveConcurrency = Math.min(concurrency, tasks.length)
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
    console.log(
      `All ${results.length} checks passed in ${elapsed} (concurrency=${effectiveConcurrency})`,
    )
  } finally {
    process.off('SIGINT', handleSignal)
    process.off('SIGTERM', handleSignal)
  }
}

if (import.meta.main) {
  await main()
}
