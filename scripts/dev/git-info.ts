import { readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Plugin } from 'vite'

export interface DevGitInfo {
  readonly branch: string
  readonly commit: string | null
  readonly detached: boolean
  readonly worktree: string
  readonly isWorktree: boolean
}

export interface ResolvedGitPaths {
  readonly gitDir: string
  readonly commonDir: string
  readonly isWorktree: boolean
}

const VIRTUAL_MODULE_ID = 'virtual:ashore-dev-git-info'
const RESOLVED_VIRTUAL_MODULE_ID = `\0${VIRTUAL_MODULE_ID}`
const DEV_GIT_HMR_EVENT = 'ashore:dev-git-info'
const HEX_HASH_RE = /^[0-9a-f]{7,40}$/i

function readTrimmedFile(filePath: string): string | null {
  try {
    return readFileSync(filePath, 'utf8').trim()
  } catch {
    return null
  }
}

function samePath(left: string, right: string): boolean {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

export function resolveGitPaths(repoRoot: string): ResolvedGitPaths | null {
  const dotGit = join(resolve(repoRoot), '.git')
  let stats
  try {
    stats = statSync(dotGit)
  } catch {
    return null
  }
  if (stats.isDirectory()) {
    return { gitDir: dotGit, commonDir: dotGit, isWorktree: false }
  }
  if (!stats.isFile()) return null

  const pointer = readTrimmedFile(dotGit)
  const match = pointer ? /^gitdir:\s*(.+)$/m.exec(pointer) : null
  const rawGitDir = match?.[1]?.trim()
  if (!rawGitDir) return null

  const gitDir = resolve(repoRoot, rawGitDir)
  const rawCommonDir = readTrimmedFile(join(gitDir, 'commondir'))
  const commonDir = rawCommonDir ? resolve(gitDir, rawCommonDir) : gitDir
  return {
    gitDir,
    commonDir,
    isWorktree: Boolean(rawCommonDir),
  }
}

function readShortCommitForRef(paths: ResolvedGitPaths, refName: string): string | null {
  const segments = refName.split('/').filter(Boolean)
  for (const base of [paths.gitDir, paths.commonDir]) {
    const loose = readTrimmedFile(join(base, ...segments))
    if (loose && HEX_HASH_RE.test(loose)) return loose.slice(0, 7).toLowerCase()
  }

  const packed = readTrimmedFile(join(paths.commonDir, 'packed-refs'))
  if (!packed) return null
  for (const line of packed.split(/\r?\n/)) {
    if (!line || line.startsWith('#') || line.startsWith('^')) continue
    const space = line.indexOf(' ')
    if (space <= 0) continue
    const hash = line.slice(0, space)
    const target = line.slice(space + 1).trim()
    if (target === refName && HEX_HASH_RE.test(hash)) {
      return hash.slice(0, 7).toLowerCase()
    }
  }
  return null
}

export function readGitInfo(repoRoot: string): DevGitInfo | null {
  const paths = resolveGitPaths(repoRoot)
  if (!paths) return null

  const head = readTrimmedFile(join(paths.gitDir, 'HEAD'))
  if (!head) return null

  const worktree = basename(resolve(repoRoot))
  const refMatch = /^ref:\s+(.+)$/.exec(head)
  if (refMatch?.[1]) {
    const refName = refMatch[1].trim()
    const branch = refName.startsWith('refs/heads/') ? refName.slice('refs/heads/'.length) : refName
    return {
      branch,
      commit: readShortCommitForRef(paths, refName),
      detached: false,
      worktree,
      isWorktree: paths.isWorktree,
    }
  }

  if (HEX_HASH_RE.test(head)) {
    const shortHash = head.slice(0, 7).toLowerCase()
    return {
      branch: `detached@${shortHash}`,
      commit: shortHash,
      detached: true,
      worktree,
      isWorktree: paths.isWorktree,
    }
  }

  return null
}

export function devGitInfoPlugin(repoRoot: string): Plugin {
  let enabled = false

  return {
    name: 'ashore-dev-git-info',
    configResolved(config) {
      enabled = config.command === 'serve' && config.mode !== 'test'
    },
    resolveId(id) {
      return id === VIRTUAL_MODULE_ID ? RESOLVED_VIRTUAL_MODULE_ID : undefined
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_MODULE_ID) return
      const info = enabled ? readGitInfo(repoRoot) : null
      return `export const initialGitInfo = ${JSON.stringify(info)}\n`
    },
    configureServer(server) {
      if (!enabled) return
      const paths = resolveGitPaths(repoRoot)
      if (!paths) return

      const headPath = join(paths.gitDir, 'HEAD')
      let lastSerialized = JSON.stringify(readGitInfo(repoRoot))
      let debounceTimer: ReturnType<typeof setTimeout> | undefined

      const notify = () => {
        const next = readGitInfo(repoRoot)
        const serialized = JSON.stringify(next)
        if (serialized === lastSerialized) return
        lastSerialized = serialized
        const virtualModule = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODULE_ID)
        if (virtualModule) server.moduleGraph.invalidateModule(virtualModule)
        server.ws.send({ type: 'custom', event: DEV_GIT_HMR_EVENT, data: next })
      }

      const scheduleNotify = (changedPath: string) => {
        if (!samePath(changedPath, headPath)) return
        clearTimeout(debounceTimer)
        debounceTimer = setTimeout(notify, 80)
      }

      server.watcher.add(headPath)
      server.watcher.on('change', scheduleNotify)
      server.watcher.on('add', scheduleNotify)
      server.httpServer?.once('close', () => {
        clearTimeout(debounceTimer)
        server.watcher.off('change', scheduleNotify)
        server.watcher.off('add', scheduleNotify)
      })
    },
  }
}
