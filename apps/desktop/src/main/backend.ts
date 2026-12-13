import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import type { ProjectRegistration, ProjectSelection } from '@ashore/native-bridge'
import { app, session } from 'electron'
import log from 'electron-log/main'
import { resolveDesktopStoragePaths } from './paths'

export interface Backend {
  readonly url: string | undefined
  readonly token: string
  close: () => Promise<void>
  inspectProject: (path: string) => Promise<Omit<ProjectSelection, 'selectionId'>>
  createProject: (path: string, name: string) => Promise<ProjectRegistration>
  projectDirectory: (id: string) => Promise<string>
}

interface ProjectRequests {
  'inspect-project': { input: { path: string }; result: Omit<ProjectSelection, 'selectionId'> }
  'create-project': { input: { path: string; name: string }; result: ProjectRegistration }
  'project-directory': { input: { id: string }; result: string }
}

const RESTART_DELAYS = [500, 1500, 4000]
const HEALTHY_INTERVAL = 60_000

async function resolveSystemProxy(rawUrl: string): Promise<string> {
  let target: URL
  try {
    target = new URL(rawUrl)
  } catch {
    return 'DIRECT'
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return 'DIRECT'
  try {
    return (await session.defaultSession.resolveProxy(`${target.origin}/`)) || 'DIRECT'
  } catch (error) {
    log.warn('Unable to resolve system proxy:', error)
    return 'DIRECT'
  }
}

function requestProject<K extends keyof ProjectRequests>(
  child: ChildProcess,
  type: K,
  input: ProjectRequests[K]['input'],
): Promise<ProjectRequests[K]['result']> {
  const requestId = randomUUID()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(unavailable, 10_000)
    function finish(): void {
      clearTimeout(timeout)
      child.off('message', onMessage)
      child.off('disconnect', unavailable)
    }
    function unavailable(): void {
      finish()
      reject(new Error('桌面后端暂不可用，请稍后重试'))
    }
    function onMessage(value: unknown): void {
      if (
        typeof value !== 'object' ||
        !value ||
        !('type' in value) ||
        value.type !== 'project-result' ||
        !('requestId' in value) ||
        value.requestId !== requestId
      )
        return
      finish()
      if ('error' in value && typeof value.error === 'string') reject(new Error(value.error))
      else if ('result' in value) resolve(value.result as ProjectRequests[K]['result'])
      else unavailable()
    }
    child.on('message', onMessage)
    child.once('disconnect', unavailable)
    child.send({ ...input, type, requestId }, (error) => {
      if (error) unavailable()
    })
  })
}

export async function startBackend(): Promise<Backend> {
  const repoRoot = resolve(import.meta.dirname, '../..')
  if (!app.isPackaged) {
    try {
      process.loadEnvFile(join(repoRoot, '.env'))
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }
  const profileDir = app.getPath('userData')
  const { dataDir } = resolveDesktopStoragePaths({
    isPackaged: app.isPackaged,
    hasCustomUserDataDir: app.commandLine.hasSwitch('user-data-dir'),
    appData: app.getPath('appData'),
    currentUserData: profileDir,
    repoRoot,
    appDataDirEnv: process.env.APP_DATA_DIR,
  })
  const node = app.isPackaged
    ? join(process.resourcesPath, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node')
    : process.env.APP_NODE_EXECUTABLE || process.env.npm_node_execpath || 'node'
  const entry = app.isPackaged
    ? join(process.resourcesPath, 'server/out/entry/desktop-child.js')
    : join(import.meta.dirname, '../../apps/server/out/entry/desktop-child.js')
  const token = randomBytes(32).toString('hex')
  let child: ChildProcess | undefined
  let url: string | undefined
  let closing = false
  let closePromise: Promise<void> | undefined
  let restarting: Promise<void> | undefined
  let restartTimer: ReturnType<typeof setTimeout> | undefined
  let restartAttempts = 0
  let readyAt = 0

  function scheduleRestart(): void {
    if (closing) return
    const delay = RESTART_DELAYS[restartAttempts]
    if (delay === undefined) {
      log.error('Local server restart limit reached; restart the application to retry')
      return
    }
    restartAttempts++
    log.warn('Restarting local server:', restartAttempts, `in ${delay}ms`)
    restartTimer = setTimeout(() => {
      restartTimer = undefined
      restarting = launch()
        .catch((error: unknown) => {
          if (!closing) log.error('Unable to restart local server:', error)
          scheduleRestart()
        })
        .finally(() => {
          restarting = undefined
        })
    }, delay)
  }

  async function launch(): Promise<void> {
    if (closing) return
    const processChild = spawn(node, [entry], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
    })
    child = processChild
    log.info('Starting local server:', processChild.pid)
    processChild.stdout?.on('data', (chunk: Buffer) =>
      log.info('[server]', chunk.toString().trim()),
    )
    processChild.stderr?.on('data', (chunk: Buffer) =>
      log.warn('[server]', chunk.toString().trim()),
    )
    processChild.on('error', (error) => log.error('Local server process error:', error))
    processChild.on('message', (value: unknown) => {
      if (
        typeof value !== 'object' ||
        value === null ||
        !('type' in value) ||
        value.type !== 'resolve-proxy' ||
        !('requestId' in value) ||
        typeof value.requestId !== 'string' ||
        !('url' in value) ||
        typeof value.url !== 'string'
      )
        return
      const { requestId, url } = value
      void resolveSystemProxy(url).then((proxy) => {
        if (processChild.connected) {
          processChild.send({ type: 'proxy-resolved', requestId, proxy }, () => undefined)
        }
      })
    })
    processChild.once('exit', (code, signal) => {
      if (child !== processChild) return
      child = undefined
      const wasReady = url !== undefined
      url = undefined
      if (closing) return
      log.error('Local server exited:', code, signal)
      // Startup failures are retried by the caller, after the old child is reaped.
      if (wasReady) {
        if (Date.now() - readyAt >= HEALTHY_INTERVAL) restartAttempts = 0
        scheduleRestart()
      }
    })

    try {
      const address = await new Promise<string>((resolve, reject) => {
        let settled = false
        const timeout = setTimeout(
          () => finish(new Error('Local server startup timed out')),
          15_000,
        )
        const onError = (error: Error): void => finish(error)
        const onExit = (): void => finish(new Error('Local server exited during startup'))
        const onMessage = (value: unknown): void => {
          if (typeof value !== 'object' || value === null || !('type' in value)) return
          if (value.type === 'ready' && 'url' in value && typeof value.url === 'string') {
            try {
              const address = new URL(value.url)
              if (address.protocol !== 'http:' || address.hostname !== '127.0.0.1') {
                finish(new Error('Invalid local server address'))
              } else finish(undefined, address.origin)
            } catch (error) {
              finish(error instanceof Error ? error : new Error('Invalid local server address'))
            }
          } else if (value.type === 'error') {
            finish(new Error('Local server could not start; see the application log'))
          }
        }
        function finish(error?: Error, address?: string): void {
          if (settled) return
          settled = true
          clearTimeout(timeout)
          processChild.off('error', onError)
          processChild.off('exit', onExit)
          processChild.off('message', onMessage)
          if (error) reject(error)
          else if (address) resolve(address)
        }
        processChild.once('error', onError)
        processChild.once('exit', onExit)
        processChild.on('message', onMessage)
        processChild.send({ type: 'start', token, dataDir, profileDir, port: 0 }, (error) => {
          if (error) finish(error)
        })
      })
      if (!closing && child === processChild) {
        url = address
        readyAt = Date.now()
        log.info('Local server ready:', processChild.pid)
      }
    } catch (error) {
      await stopChild(processChild, true)
      throw error
    }
  }

  try {
    await launch()
  } catch (error) {
    closing = true
    throw error
  }
  return {
    get url() {
      return url
    },
    token,
    inspectProject(path) {
      if (!url || !child?.connected) return Promise.reject(new Error('桌面后端暂不可用'))
      return requestProject(child, 'inspect-project', { path })
    },
    createProject(path, name) {
      if (!url || !child?.connected) return Promise.reject(new Error('桌面后端暂不可用'))
      return requestProject(child, 'create-project', { path, name })
    },
    projectDirectory(id) {
      if (!url || !child?.connected) return Promise.reject(new Error('桌面后端暂不可用'))
      return requestProject(child, 'project-directory', { id })
    },
    close() {
      closing = true
      url = undefined
      clearTimeout(restartTimer)
      closePromise ??= (async () => {
        if (child) await stopChild(child)
        await restarting
      })()
      return closePromise
    },
  }
}

async function stopChild(child: ChildProcess, force = false): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  await new Promise<void>((resolve) => {
    // Allow bounded OAuth refresh, discovery and revocation to finish before the fallback.
    const grace = 60_000
    const timer = setTimeout(() => child.kill('SIGKILL'), grace)
    timer.unref()
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    if (force) child.kill('SIGKILL')
    else if (child.connected)
      child.send({ type: 'shutdown' }, (error) => {
        if (error) child.kill('SIGKILL')
      })
    else child.kill()
  })
}
