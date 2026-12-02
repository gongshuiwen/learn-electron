import { compileGlob, loadExploreIgnore, matchesRelative } from './glob.ts'
import {
  allowedName,
  checkedPath,
  DEFAULT_IGNORED_DIRS,
  PATH_LENGTH,
  WorkspaceError,
} from './guard.ts'
import { childPath, directoryEntries, finalizeScan, INCOMPLETE, resultLines } from './read.ts'

const FIND_SCAN_ENTRIES = 5_000
const DEFAULT_MAX_DEPTH = 12
const MAX_DEPTH_LIMIT = 20
const DEFAULT_MAX_RESULTS = 100
const MAX_RESULTS_LIMIT = 200

export interface FindFilesOptions {
  pattern?: string
  maxDepth?: number
  maxResults?: number
}

export async function findFiles(
  root: string,
  path: string,
  options: FindFilesOptions,
  signal: AbortSignal,
) {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH
  const maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > MAX_DEPTH_LIMIT)
    throw new WorkspaceError('目录遍历深度无效')
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_RESULTS_LIMIT)
    throw new WorkspaceError('返回条目上限无效')
  const matcher = options.pattern ? compileGlob(options.pattern) : undefined
  const isIgnored = await loadExploreIgnore(root, path, signal)
  const output = resultLines(Buffer.byteLength(INCOMPLETE))
  const pending: Array<{ dir: string; depth: number }> = [{ dir: path, depth: 0 }]
  let scanned = 0
  let matched = 0
  let incomplete = false
  const finish = (limited = false) => finalizeScan(output, '项', limited, incomplete)

  for (const current of pending) {
    try {
      for await (const entry of directoryEntries(root, current.dir, signal)) {
        if (++scanned > FIND_SCAN_ENTRIES) return finish(true)
        if (!allowedName(entry.name) || (!entry.isDirectory() && !entry.isFile())) continue
        const child = childPath(current.dir, entry.name)
        if (child.length > PATH_LENGTH) continue
        const isDirectory = entry.isDirectory()
        if (isDirectory && DEFAULT_IGNORED_DIRS.has(entry.name.toLowerCase())) continue
        if (isIgnored(child, isDirectory)) continue
        try {
          await checkedPath(root, child, signal)
        } catch {
          signal.throwIfAborted()
          continue
        }
        if (isDirectory && current.depth + 1 < maxDepth) {
          pending.push({ dir: child, depth: current.depth + 1 })
        }
        if (matcher && (isDirectory || !matchesRelative(matcher, path, child))) continue
        if (matched >= maxResults) return finish(true)
        if (!output.add(child + (isDirectory ? '/' : ''))) return finish()
        matched++
      }
    } catch (error) {
      signal.throwIfAborted()
      if (current.dir === path) throw error
      incomplete = true
    }
  }
  return finish()
}
