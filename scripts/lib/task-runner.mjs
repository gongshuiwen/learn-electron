import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism, freemem } from 'node:os'
import { dirname, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)

const MIB = 1024 * 1024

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
