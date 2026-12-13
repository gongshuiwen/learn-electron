import { spawn } from 'node:child_process'
import { buildIsolatedEnv, terminateProcessTree } from '../process/index.ts'
import { readWorkspaceFileContent } from './browse.ts'
import { isWorkspacePath, WorkspaceError } from './guard.ts'

const GIT_TIMEOUT_MS = 5_000
const GIT_STATUS_MAX_BYTES = 256 * 1024
const GIT_DIFF_MAX_BYTES = 64 * 1024
const MAX_GIT_STATUS_ENTRIES = 500
const BINARY_DIFF_PATTERN = /^Binary files .* differ$/m

export type WorkspaceGitUnavailableReason = 'not_git_repo' | 'git_not_found'
export type WorkspaceGitFileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
export type WorkspaceGitDiffScope = 'unstaged' | 'staged'

export interface WorkspaceGitEntry {
  path: string
  status: WorkspaceGitFileStatus
  staged: boolean
  unstaged: boolean
  originalPath?: string
}

export interface WorkspaceGitStatusResult {
  available: boolean
  reason?: WorkspaceGitUnavailableReason
  branch?: string
  headShort?: string
  entries: WorkspaceGitEntry[]
  truncated: boolean
}

export interface WorkspaceGitDiffResult {
  path: string
  scope: WorkspaceGitDiffScope
  status: WorkspaceGitFileStatus
  diff: string
  truncated: boolean
  binary: boolean
}

interface GitExecResult {
  ok: boolean
  exitCode: number | null
  stdout: Buffer
  stderr: string
  truncated: boolean
  unavailable?: WorkspaceGitUnavailableReason
}

function gitEnv(): Record<string, string> {
  return buildIsolatedEnv({
    includeProxyAndCerts: false,
    extraEnv: {
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      LC_ALL: 'C',
      LANG: 'C',
    },
  })
}

async function runReadOnlyGit(
  root: string,
  args: readonly string[],
  signal: AbortSignal,
  maxStdoutBytes: number,
): Promise<GitExecResult> {
  signal.throwIfAborted()

  return new Promise<GitExecResult>((resolve, reject) => {
    const child = spawn('git', [...args], {
      cwd: root,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: gitEnv(),
    })

    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let truncated = false
    let settled = false
    let aborted = false
    let timedOut = false

    const killChild = () => {
      if (child.pid) void terminateProcessTree(child.pid)
      else child.kill()
    }

    const onAbort = () => {
      aborted = true
      killChild()
    }

    signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      killChild()
    }, GIT_TIMEOUT_MS)

    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }

    child.stdout.on('data', (chunk: Buffer) => {
      if (truncated) return
      const remaining = maxStdoutBytes - stdoutBytes
      if (chunk.length > remaining) {
        if (remaining > 0) stdoutChunks.push(chunk.subarray(0, remaining))
        stdoutBytes = maxStdoutBytes
        truncated = true
        killChild()
        return
      }
      stdoutChunks.push(chunk)
      stdoutBytes += chunk.length
    })

    child.stderr.on('data', (chunk: Buffer) => {
      const remaining = 8 * 1024 - stderrBytes
      if (remaining <= 0) return
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stderrChunks.push(slice)
      stderrBytes += slice.length
    })

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (settled) return
      settled = true
      cleanup()
      if (error.code === 'ENOENT') {
        resolve({
          ok: false,
          exitCode: null,
          stdout: Buffer.alloc(0),
          stderr: '',
          truncated: false,
          unavailable: 'git_not_found',
        })
        return
      }
      reject(new WorkspaceError('读取 Git 状态失败'))
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      cleanup()
      if (aborted) {
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new DOMException('Aborted', 'AbortError'),
        )
        return
      }
      const stdout = Buffer.concat(stdoutChunks)
      const stderr = Buffer.concat(stderrChunks).toString('utf8')
      if (truncated) {
        resolve({ ok: true, exitCode: 0, stdout, stderr, truncated: true })
        return
      }
      if (timedOut) {
        reject(new WorkspaceError('读取 Git 信息超时'))
        return
      }
      if (code !== 0 && /not a git repository/i.test(stderr)) {
        resolve({
          ok: false,
          exitCode: code,
          stdout,
          stderr,
          truncated: false,
          unavailable: 'not_git_repo',
        })
        return
      }
      resolve({ ok: code === 0, exitCode: code, stdout, stderr, truncated: false })
    })
  })
}

function mapPorcelainStatus(xy: string): {
  status: WorkspaceGitFileStatus
  staged: boolean
  unstaged: boolean
} {
  const x = xy[0] ?? '.'
  const y = xy[1] ?? '.'
  const staged = x !== '.' && x !== '?'
  const unstaged = y !== '.'
  const primary = y !== '.' ? y : x
  if (primary === 'A') return { status: 'added', staged, unstaged }
  if (primary === 'D') return { status: 'deleted', staged, unstaged }
  if (primary === 'R' || primary === 'C') return { status: 'renamed', staged, unstaged }
  return { status: 'modified', staged, unstaged }
}

function normalizeGitPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '')
}

export async function readWorkspaceGitStatus(
  root: string,
  signal: AbortSignal,
): Promise<WorkspaceGitStatusResult> {
  const result = await runReadOnlyGit(
    root,
    ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'],
    signal,
    GIT_STATUS_MAX_BYTES,
  )
  if (result.unavailable) {
    return {
      available: false,
      reason: result.unavailable,
      entries: [],
      truncated: false,
    }
  }
  if (!result.ok) {
    throw new WorkspaceError('读取 Git 状态失败')
  }

  const tokens = result.stdout.toString('utf8').split('\0')
  let branch: string | undefined
  let headShort: string | undefined
  const entries: WorkspaceGitEntry[] = []
  let truncated = result.truncated

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (!token) continue
    if (token.startsWith('# branch.head ')) {
      const head = token.slice('# branch.head '.length).trim()
      if (head && head !== '(detached)') branch = head
      continue
    }
    if (token.startsWith('# branch.oid ')) {
      const oid = token.slice('# branch.oid '.length).trim()
      if (oid && oid !== '(initial)') headShort = oid.slice(0, 7)
      continue
    }
    if (token.startsWith('# ')) continue

    if (entries.length >= MAX_GIT_STATUS_ENTRIES) {
      truncated = true
      break
    }

    if (token.startsWith('? ')) {
      const path = normalizeGitPath(token.slice(2))
      if (!isWorkspacePath(path)) continue
      entries.push({ path, status: 'untracked', staged: false, unstaged: true })
      continue
    }

    if (token.startsWith('1 ')) {
      // Format: 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const parts = token.split(' ')
      if (parts.length < 9) continue
      const xy = parts[1]!
      const path = normalizeGitPath(parts.slice(8).join(' '))
      if (!isWorkspacePath(path)) continue
      const mapped = mapPorcelainStatus(xy)
      entries.push({ path, ...mapped })
      continue
    }

    if (token.startsWith('2 ')) {
      // Format: 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>
      const parts = token.split(' ')
      const originalRaw = tokens[index + 1]
      if (originalRaw !== undefined) index++
      if (parts.length < 10) continue
      const xy = parts[1]!
      const path = normalizeGitPath(parts.slice(9).join(' '))
      const originalPath = originalRaw ? normalizeGitPath(originalRaw) : undefined
      if (!isWorkspacePath(path)) continue
      const mapped = mapPorcelainStatus(xy)
      entries.push({
        path,
        ...mapped,
        status: 'renamed',
        ...(originalPath && isWorkspacePath(originalPath) ? { originalPath } : {}),
      })
      continue
    }

    if (token.startsWith('u ')) {
      // Format: u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const parts = token.split(' ')
      if (parts.length < 11) continue
      const path = normalizeGitPath(parts.slice(10).join(' '))
      if (!isWorkspacePath(path)) continue
      entries.push({ path, status: 'modified', staged: false, unstaged: true })
    }
  }

  return {
    available: true,
    ...(branch ? { branch } : {}),
    ...(headShort ? { headShort } : {}),
    entries,
    truncated,
  }
}

function buildUntrackedDiff(
  relPath: string,
  content: string,
): { diff: string; truncated: boolean } {
  const header = `--- /dev/null\n+++ ${relPath}\n`
  if (!content) {
    return { diff: header, truncated: false }
  }
  const normalized = content.replace(/\r\n/g, '\n')
  const hasTrailingNewline = normalized.endsWith('\n')
  const lines = (hasTrailingNewline ? normalized.slice(0, -1) : normalized).split('\n')
  let diff = `${header}@@ -0,0 +1,${lines.length} @@\n`
  let bytes = Buffer.byteLength(diff)
  let truncated = false
  for (const line of lines) {
    const added = `+${line}\n`
    const size = Buffer.byteLength(added)
    if (bytes + size > GIT_DIFF_MAX_BYTES) {
      truncated = true
      break
    }
    diff += added
    bytes += size
  }
  if (!hasTrailingNewline && !truncated) {
    const marker = '\\ No newline at end of file\n'
    if (bytes + Buffer.byteLength(marker) <= GIT_DIFF_MAX_BYTES) {
      diff += marker
    }
  }
  return { diff, truncated }
}

function inferDiffStatus(diff: string): WorkspaceGitFileStatus {
  if (/^--- \/dev\/null$/m.test(diff)) return 'added'
  if (/^\+\+\+ \/dev\/null$/m.test(diff)) return 'deleted'
  if (/^rename from /m.test(diff)) return 'renamed'
  return 'modified'
}

export async function readWorkspaceGitDiff(
  root: string,
  relPath: string,
  scope: WorkspaceGitDiffScope,
  signal: AbortSignal,
): Promise<WorkspaceGitDiffResult> {
  if (!isWorkspacePath(relPath) || relPath === '.') {
    throw new WorkspaceError('路径不在可读取的工作区范围内')
  }

  const args = [
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--unified=3',
    ...(scope === 'staged' ? ['--cached'] : []),
    '--',
    relPath,
  ]
  const diffResult = await runReadOnlyGit(root, args, signal, GIT_DIFF_MAX_BYTES)
  if (diffResult.unavailable) {
    throw new WorkspaceError('当前目录不是可用的 Git 仓库')
  }
  if (!diffResult.ok) {
    throw new WorkspaceError('读取 Git 差异失败')
  }

  const rawText = diffResult.stdout.toString('utf8')
  if (rawText) {
    const binary = BINARY_DIFF_PATTERN.test(rawText)
    return {
      path: relPath,
      scope,
      status: inferDiffStatus(rawText),
      diff: binary ? '' : rawText,
      truncated: diffResult.truncated,
      binary,
    }
  }

  if (scope === 'unstaged') {
    const probe = await runReadOnlyGit(
      root,
      ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--', relPath],
      signal,
      8 * 1024,
    )
    const statusText = probe.stdout.toString('utf8')
    if (probe.ok && statusText.startsWith('? ')) {
      const file = await readWorkspaceFileContent(root, relPath, signal)
      if (file.binary) {
        return {
          path: relPath,
          scope,
          status: 'untracked',
          diff: '',
          truncated: false,
          binary: true,
        }
      }
      const synthetic = buildUntrackedDiff(relPath, file.content)
      return {
        path: relPath,
        scope,
        status: 'untracked',
        diff: synthetic.diff,
        truncated: synthetic.truncated,
        binary: false,
      }
    }
  }

  return {
    path: relPath,
    scope,
    status: 'modified',
    diff: '',
    truncated: false,
    binary: false,
  }
}
