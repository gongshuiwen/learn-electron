import { availableParallelism } from 'node:os'
import { dirname, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import {
  defaultConcurrency,
  defaultHeavyConcurrency,
  resolvePackageBin,
  runProcess,
  runTasks,
} from './lib/task-runner.mjs'
import { createCachedExecutor } from './lib/check-cache.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function isCiEnvironment(env = process.env) {
  const value = env?.CI
  return Boolean(value && value !== '0' && value !== 'false')
}

export function parseCliArgs(argv) {
  let serial = false
  for (const arg of argv) {
    if (arg === '--serial') {
      serial = true
      continue
    }
    throw new Error(`Unknown argument: ${arg}`)
  }
  return { serial }
}

/**
 * Deduplicated preparation steps and two test lanes for full `pnpm test`.
 * All browser/Electron suites stay serialized in `browser` to avoid focus/GPU contention,
 * while pure-Node suites run concurrently in `node`.
 */
export function createTestPlan() {
  const tscBin = resolvePackageBin('typescript', 'tsc')
  const spectralBin = resolvePackageBin('@stoplight/spectral-cli', 'spectral')
  const viteBin = resolvePackageBin('vite')
  const electronViteBin = resolvePackageBin('electron-vite')
  const installElectronBin = resolvePackageBin('electron', 'install-electron')
  const vitestBin = resolvePackageBin('vitest')
  const playwrightBin = resolvePackageBin('@playwright/test', 'playwright')

  return {
    prepareBase: [
      {
        name: 'build:node',
        command: process.execPath,
        args: ['scripts/build-node.mjs'],
      },
      {
        name: 'install-electron',
        command: process.execPath,
        args: [installElectronBin],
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
      {
        name: 'check:server-api',
        command: process.execPath,
        args: ['scripts/generate-server-api.mjs', '--check'],
      },
      {
        name: 'typecheck:server',
        command: process.execPath,
        args: [tscBin, '--noEmit', '-p', 'apps/server/tsconfig.json'],
        heavy: true,
      },
      {
        name: 'typecheck:web',
        command: process.execPath,
        args: [tscBin, '--noEmit', '-p', 'apps/web/tsconfig.json'],
        heavy: true,
      },
      {
        name: 'typecheck:desktop',
        command: process.execPath,
        args: [tscBin, '--noEmit', '-p', 'apps/desktop/tsconfig.json'],
        heavy: true,
      },
      {
        name: 'typecheck:runtime',
        command: process.execPath,
        args: [tscBin, '--noEmit', '-p', 'packages/agent-runtime/tsconfig.json'],
        heavy: true,
      },
    ],
    prepareBundles: [
      {
        name: 'build:desktop',
        command: process.execPath,
        args: [electronViteBin, 'build'],
        heavy: true,
      },
      {
        name: 'build:web',
        command: process.execPath,
        args: [viteBin, 'build', '--config', 'vite.web.config.ts'],
        heavy: true,
      },
    ],
    lanes: {
      browser: [
        {
          name: 'test:desktop',
          workspace: '@ashore/desktop',
          cwd: resolve(repoRoot, 'apps/desktop'),
          command: process.execPath,
          args: ['--test', '--test-concurrency=1', 'test/!(packaged|window-state).test.mjs'],
        },
        {
          name: 'test:web:e2e',
          workspace: '@ashore/web',
          cwd: resolve(repoRoot, 'apps/web'),
          command: process.execPath,
          args: [playwrightBin, 'test', '--config', 'playwright.config.ts'],
        },
        {
          name: 'test:integration',
          cwd: repoRoot,
          command: process.execPath,
          args: [
            '--conditions=development',
            playwrightBin,
            'test',
            '--config',
            'test/integration/playwright.config.ts',
          ],
        },
        {
          name: 'test:web:vitest',
          workspace: '@ashore/web',
          cwd: resolve(repoRoot, 'apps/web'),
          command: process.execPath,
          args: [vitestBin, 'run', '--config', 'vitest.config.ts'],
        },
      ],
      node: [
        {
          name: 'test:server',
          workspace: '@ashore/server',
          cwd: resolve(repoRoot, 'apps/server'),
          command: process.execPath,
          args: [
            '--conditions=development',
            '--import',
            'tsx',
            '--test',
            '--test-concurrency=2',
            'test/**/*.test.mjs',
          ],
        },
        {
          name: 'test:runtime',
          workspace: '@ashore/agent-runtime',
          cwd: resolve(repoRoot, 'packages/agent-runtime'),
          command: process.execPath,
          args: ['--test', 'test/*.test.mjs'],
        },
        {
          name: 'test:boundaries',
          cwd: repoRoot,
          command: process.execPath,
          args: ['--test', 'scripts/test/*.test.mjs'],
        },
        {
          name: 'test:chatgpt-auth',
          workspace: '@ashore/chatgpt-auth',
          cwd: resolve(repoRoot, 'packages/chatgpt-auth'),
          command: process.execPath,
          args: ['--conditions=development', '--import', 'tsx', '--test', 'test/*.test.mjs'],
        },
      ],
    },
  }
}

export async function runLanes(lanes, { serial = false, execute, onStart, onResult, signal } = {}) {
  async function runLane(tasks) {
    const results = []
    for (const task of tasks) {
      if (signal?.aborted) break
      onStart?.(task)
      const result = await execute(task)
      results.push(result)
      onResult?.(result)
    }
    return results
  }

  if (serial) {
    return runLane(lanes.flat())
  }
  return (await Promise.all(lanes.map((lane) => runLane(lane)))).flat()
}

function formatDuration(ms) {
  return `${(ms / 1000).toFixed(2)}s`
}

function printFailures(failed, elapsed, label) {
  for (const item of failed) {
    if (item.output.trim()) {
      process.stderr.write(`\n--- ${item.name} ---\n${item.output.trimEnd()}\n`)
    }
  }
  console.error(
    `\n${failed.length} ${label} failed in ${elapsed}: ${failed.map((item) => item.name).join(', ')}`,
  )
}

async function main() {
  const { serial } = parseCliArgs(process.argv.slice(2))
  const plan = createTestPlan()
  const activeChildren = new Set()
  const controller = new AbortController()
  const useCache = !isCiEnvironment()
  const cachedExecutor = createCachedExecutor({
    root: repoRoot,
    useCache,
    execute: (task) => runProcess(task, { cwd: task.cwd ?? repoRoot, activeChildren }),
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

  const report = (result) => {
    if (controller.signal.aborted) return
    const tag = result.ok ? '[ok]  ' : '[fail]'
    const suffix = result.cached ? ', cached' : ''
    console.log(`${tag} ${result.name.padEnd(20)} (${formatDuration(result.durationMs)}${suffix})`)
  }

  const start = performance.now()
  try {
    const prepConcurrency = serial ? 1 : defaultConcurrency()
    const prepHeavy = serial ? 1 : defaultHeavyConcurrency(prepConcurrency)

    for (const step of [plan.prepareBase, plan.prepareBundles]) {
      const results = await runTasks(step, {
        concurrency: prepConcurrency,
        maxHeavy: prepHeavy,
        signal: controller.signal,
        execute: cachedExecutor.execute,
        onResult: report,
      })
      if (controller.signal.aborted) return
      cachedExecutor.flush()
      const failed = results.filter((item) => !item.ok)
      if (failed.length) {
        printFailures(failed, formatDuration(performance.now() - start), 'preparation steps')
        process.exitCode = 1
        return
      }
    }

    const runSerial = serial || availableParallelism() < 2
    const suiteResults = await runLanes([plan.lanes.browser, plan.lanes.node], {
      serial: runSerial,
      signal: controller.signal,
      execute: (task) => runProcess(task, { cwd: task.cwd ?? repoRoot, activeChildren }),
      onStart(task) {
        if (!controller.signal.aborted) console.log(`[run]  ${task.name}`)
      },
      onResult: report,
    })
    if (controller.signal.aborted) return

    const failed = suiteResults.filter((item) => !item.ok)
    const elapsed = formatDuration(performance.now() - start)
    if (failed.length) {
      printFailures(failed, elapsed, 'test suites')
      process.exitCode = 1
      return
    }
    const mode = runSerial ? 'serial' : '2 lanes: browser + node'
    console.log(`All ${suiteResults.length} test suites passed in ${elapsed} (${mode})`)
  } finally {
    process.off('SIGINT', handleSignal)
    process.off('SIGTERM', handleSignal)
  }
}

if (import.meta.main) {
  await main()
}
