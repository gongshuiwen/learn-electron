import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, posix, resolve, win32 } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseEnv, stripVTControlCharacters } from 'node:util'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SERVER_READY_TIMEOUT_MS = 30_000
const LISTENING_URL_RE = /Agent service listening at (http:\/\/127\.0\.0\.1:\d+)/
const DEV_USER_DATA_DIR_NAME = 'ashore-dev'

export function resolveDefaultDevDataDir({
  platform = process.platform,
  env = process.env,
  homeDir = homedir(),
} = {}) {
  if (platform === 'win32') {
    const appDataRoot = env.APPDATA?.trim() || win32.join(homeDir, 'AppData', 'Roaming')
    return win32.join(appDataRoot, DEV_USER_DATA_DIR_NAME, 'agent')
  }
  if (platform === 'darwin') {
    return posix.join(homeDir, 'Library', 'Application Support', DEV_USER_DATA_DIR_NAME, 'agent')
  }
  const xdg = env.XDG_CONFIG_HOME?.trim()
  const appDataRoot = xdg && posix.isAbsolute(xdg) ? xdg : posix.join(homeDir, '.config')
  return posix.join(appDataRoot, DEV_USER_DATA_DIR_NAME, 'agent')
}

function isSamePath(left, right) {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

export function readDotEnv(repoRoot = REPO_ROOT) {
  try {
    return parseEnv(readFileSync(join(repoRoot, '.env'), 'utf8'))
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return {}
    }
    throw error
  }
}

export function resolveWebDevEnv({
  processEnv = process.env,
  dotEnv = {},
  isTTY = Boolean(process.stdout.isTTY),
  generateToken = () => randomBytes(32).toString('hex'),
  defaultDataDir = resolveDefaultDevDataDir({ env: processEnv }),
} = {}) {
  const existingToken = processEnv.APP_API_TOKEN?.trim() || dotEnv.APP_API_TOKEN?.trim() || ''
  const existingDataDir = processEnv.APP_DATA_DIR?.trim() || dotEnv.APP_DATA_DIR?.trim() || ''
  const ephemeralToken = !existingToken
  const env = {
    ...processEnv,
    APP_API_TOKEN: existingToken || generateToken(),
    ...(existingDataDir ? {} : { APP_DATA_DIR: defaultDataDir }),
    ...(isTTY && !processEnv.NO_COLOR && !processEnv.FORCE_COLOR ? { FORCE_COLOR: '1' } : {}),
  }
  return { ephemeralToken, env }
}

export function parseListeningUrl(line) {
  return LISTENING_URL_RE.exec(stripVTControlCharacters(line))?.[1] ?? null
}

export function resolveViteBin() {
  const require = createRequire(import.meta.url)
  const pkgPath = require.resolve('vite/package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.vite
  if (!rel) throw new Error('无法定位 vite CLI 入口')
  return resolve(dirname(pkgPath), rel)
}

function pipePrefixed(stream, prefix, target, onLine) {
  createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => {
    target.write(`${prefix}${line}\n`)
    onLine?.(line)
  })
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((done) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit)
      done(false)
    }, timeoutMs)
    timer.unref()
    const onExit = () => {
      clearTimeout(timer)
      done(true)
    }
    child.once('exit', onExit)
  })
}

async function stopChildTree(child, fromSigint = false) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return

  if (process.platform === 'win32') {
    if (fromSigint && (await waitForExit(child, 2500))) return
    if (child.exitCode !== null || child.signalCode !== null) return
    await new Promise((done) => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.once('error', () => {
        try {
          child.kill()
        } catch {
          /* already exited */
        }
        done()
      })
      killer.once('exit', () => done())
    })
    await waitForExit(child, 2000)
    return
  }

  try {
    child.kill('SIGTERM')
  } catch {
    return
  }
  if (await waitForExit(child, 4000)) return
  try {
    child.kill('SIGKILL')
  } catch {
    /* already exited */
  }
  await waitForExit(child, 1000)
}

async function runWebDev(viteArgs = process.argv.slice(2), repoRoot = REPO_ROOT) {
  const { ephemeralToken, env } = resolveWebDevEnv({
    processEnv: process.env,
    dotEnv: readDotEnv(repoRoot),
  })
  const viteBin = resolveViteBin()
  if (ephemeralToken) {
    process.stdout.write('[dev:web] 未配置 APP_API_TOKEN，已生成本次会话临时令牌（不写入 .env）\n')
  }

  let serverChild
  let webChild
  let shuttingDown = false
  let shutdownPromise

  const shutdown = (exitCode, fromSigint = false) => {
    if (shuttingDown) return shutdownPromise
    shuttingDown = true
    process.exitCode = exitCode
    shutdownPromise = Promise.all([
      stopChildTree(webChild, fromSigint),
      stopChildTree(serverChild, fromSigint),
    ]).then(() => undefined)
    return shutdownPromise
  }

  const onSigint = () => void shutdown(0, true)
  const onSigterm = () => void shutdown(0, false)
  process.once('SIGINT', onSigint)
  process.once('SIGTERM', onSigterm)

  try {
    serverChild = spawn(
      process.execPath,
      ['--conditions=development', '--import', 'tsx', '--watch', 'apps/server/src/entry/cli.ts'],
      { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    )

    const readyUrl = await new Promise((resolveReady, rejectReady) => {
      let settled = false
      const settle = (fn, value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        fn(value)
      }
      const timer = setTimeout(
        () => settle(rejectReady, new Error('后端启动超时，请检查上方 [server] 日志')),
        SERVER_READY_TIMEOUT_MS,
      )
      timer.unref()

      pipePrefixed(serverChild.stdout, '[server] ', process.stdout, (line) => {
        const url = parseListeningUrl(line)
        if (url) settle(resolveReady, url)
      })
      pipePrefixed(serverChild.stderr, '[server] ', process.stderr)
      serverChild.once('error', (error) => settle(rejectReady, error))
      serverChild.once('exit', (code, signal) =>
        settle(rejectReady, new Error(`后端在就绪前退出（${signal ?? code ?? 'unknown'}）`)),
      )
    })

    if (shuttingDown) return

    webChild = spawn(process.execPath, [viteBin, '--config', 'vite.web.config.ts', ...viteArgs], {
      cwd: repoRoot,
      env: { ...env, APP_SERVER_URL: readyUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    pipePrefixed(webChild.stdout, '[web] ', process.stdout)
    pipePrefixed(webChild.stderr, '[web] ', process.stderr)

    await new Promise((resolveRun, rejectRun) => {
      const done = (fn, value) => {
        serverChild.removeAllListeners('exit')
        webChild.removeAllListeners('exit')
        webChild.removeAllListeners('error')
        fn(value)
      }
      serverChild.once(
        'exit',
        (code) =>
          void shutdown(shuttingDown ? (process.exitCode ?? 0) : code || 1).then(() =>
            done(resolveRun),
          ),
      )
      webChild.once('error', (error) => void shutdown(1).then(() => done(rejectRun, error)))
      webChild.once(
        'exit',
        (code) =>
          void shutdown(shuttingDown ? (process.exitCode ?? 0) : (code ?? 0)).then(() =>
            done(resolveRun),
          ),
      )
    })
  } catch (error) {
    await shutdown(1)
    throw error
  } finally {
    process.off('SIGINT', onSigint)
    process.off('SIGTERM', onSigterm)
  }
}

if (process.argv[1] && isSamePath(process.argv[1], fileURLToPath(import.meta.url))) {
  runWebDev().catch((error) => {
    process.stderr.write(`[dev:web] ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
