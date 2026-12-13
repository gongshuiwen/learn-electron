import { basename, extname } from 'node:path'
import {
  allowedName,
  checkedPath,
  decodeWorkspaceText,
  DEFAULT_IGNORED_DIRS,
  PATH_LENGTH,
  readWorkspaceFile,
  WorkspaceError,
} from './guard.ts'
import {
  childPath,
  directoryEntries,
  SCAN_ENTRIES,
  scanWorkspaceTextMatches,
  textLines,
  type LineHit,
} from './read.ts'

const MAX_TREE_ENTRIES = 500
const DEFAULT_MAX_MATCHES = 100
const MAX_MATCHES_LIMIT = 200
const MAX_MATCH_LINE_CHARS = 400

export interface WorkspaceTreeEntry {
  name: string
  path: string
  kind: 'dir' | 'file'
  size?: number
  locked?: boolean
  lockedReason?: string
}

export interface WorkspaceTreeResult {
  path: string
  entries: WorkspaceTreeEntry[]
  truncated: boolean
}

export type WorkspaceFileEol = 'lf' | 'crlf' | 'mixed' | 'none'

export interface WorkspaceFileResult {
  path: string
  content: string
  language: string
  lineCount: number
  bytes: number
  truncated: boolean
  eol: WorkspaceFileEol
  binary: boolean
}

export interface WorkspaceSearchMatch {
  path: string
  line: number
  text: string
  matchStart: number
  matchEnd: number
}

export interface WorkspaceSearchOptions {
  caseSensitive?: boolean
  regex?: boolean
  include?: string
  maxMatches?: number
}

export interface WorkspaceSearchResult {
  query: string
  path: string
  matches: WorkspaceSearchMatch[]
  truncated: boolean
  incomplete: boolean
}

function isInternalTempName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.startsWith('.ashore-edit-') || lower.startsWith('.ashore-create-')
}

function isDisplayableLockedName(name: string): boolean {
  if (!name || name === '.' || name === '..' || isInternalTempName(name)) return false
  if (/[\\:<>|"?*]/.test(name)) return false
  if (Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
    return false
  return true
}

function lockedReasonFor(name: string, isDirectory: boolean): string {
  const lower = name.toLowerCase()
  if (lower === '.git' || lower === '.svn' || lower === '.hg') {
    return '版本库目录受安全边界保护，仅通过只读 Git 视图访问'
  }
  if (lower === 'node_modules') {
    return '依赖目录默认受限，避免海量文件扫描'
  }
  if (lower === '.env' || lower.startsWith('.env.')) {
    return '环境变量凭据文件受安全黑名单保护，禁止读取'
  }
  return isDirectory ? '敏感目录受工作区安全黑名单保护' : '敏感凭据文件受工作区安全黑名单保护'
}

export function inferWorkspaceLanguage(filePath: string): string {
  const base = basename(filePath).toLowerCase()
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'dockerfile'
  if (base === '.gitignore' || base === '.editorconfig' || base === '.gitattributes') return 'ini'
  if (base.startsWith('.env')) return 'env'
  const ext = extname(base).slice(1)
  if (!ext) return 'plaintext'
  return ext
}

function detectEol(text: string): WorkspaceFileEol {
  const hasCrlf = text.includes('\r\n')
  const withoutCrlf = hasCrlf ? text.replace(/\r\n/g, '') : text
  const hasLf = withoutCrlf.includes('\n')
  if (hasCrlf && hasLf) return 'mixed'
  if (hasCrlf) return 'crlf'
  if (hasLf) return 'lf'
  return 'none'
}

export async function readWorkspaceTree(
  root: string,
  relPath: string,
  signal: AbortSignal,
  options: { includeIgnored?: boolean } = {},
): Promise<WorkspaceTreeResult> {
  const includeIgnored = Boolean(options.includeIgnored)
  const entries: WorkspaceTreeEntry[] = []
  let scanned = 0
  let truncated = false

  for await (const entry of directoryEntries(root, relPath, signal)) {
    if (++scanned > SCAN_ENTRIES) {
      truncated = true
      break
    }
    const isDirectory = entry.isDirectory()
    const isFile = entry.isFile()
    if (!isDirectory && !isFile) continue
    if (isInternalTempName(entry.name)) continue

    const child = childPath(relPath, entry.name)
    if (child.length > PATH_LENGTH) continue

    if (!allowedName(entry.name)) {
      if (!isDisplayableLockedName(entry.name)) continue
      if (entry.name.toLowerCase() === 'node_modules' && !includeIgnored) continue
      entries.push({
        name: entry.name,
        path: child,
        kind: isDirectory ? 'dir' : 'file',
        locked: true,
        lockedReason: lockedReasonFor(entry.name, isDirectory),
      })
      continue
    }

    if (isDirectory && !includeIgnored && DEFAULT_IGNORED_DIRS.has(entry.name.toLowerCase())) {
      continue
    }

    let size: number | undefined
    try {
      const checked = await checkedPath(root, child, signal)
      if (!isDirectory) size = Number(checked.info.size)
    } catch {
      signal.throwIfAborted()
      continue
    }

    entries.push({
      name: entry.name,
      path: child,
      kind: isDirectory ? 'dir' : 'file',
      ...(size !== undefined ? { size } : {}),
    })
  }

  entries.sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === 'dir' ? -1 : 1
    if (Boolean(left.locked) !== Boolean(right.locked)) return left.locked ? 1 : -1
    return (
      left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) ||
      left.name.localeCompare(right.name)
    )
  })

  if (entries.length > MAX_TREE_ENTRIES) {
    entries.length = MAX_TREE_ENTRIES
    truncated = true
  }

  return { path: relPath, entries, truncated }
}

export async function readWorkspaceFileContent(
  root: string,
  relPath: string,
  signal: AbortSignal,
): Promise<WorkspaceFileResult> {
  const file = await readWorkspaceFile(root, relPath, signal)
  if (!file) throw new WorkspaceError('无法读取文件内容')
  const language = inferWorkspaceLanguage(relPath)
  let content: string
  try {
    content = decodeWorkspaceText(file.bytes)
  } catch {
    return {
      path: relPath,
      content: '',
      language,
      lineCount: 0,
      bytes: file.bytes.length,
      truncated: false,
      eol: 'none',
      binary: true,
    }
  }
  return {
    path: relPath,
    content,
    language,
    lineCount: textLines(content).length,
    bytes: file.bytes.length,
    truncated: false,
    eol: detectEol(content),
    binary: false,
  }
}

function clipMatchLine(line: string, hit: LineHit): { text: string; start: number; end: number } {
  if (line.length <= MAX_MATCH_LINE_CHARS) {
    return { text: line, start: hit.start, end: hit.end }
  }
  const contextBefore = 80
  const sliceStart = Math.max(0, hit.start - contextBefore)
  const sliceEnd = Math.min(line.length, sliceStart + MAX_MATCH_LINE_CHARS)
  const prefix = sliceStart > 0 ? '…' : ''
  const suffix = sliceEnd < line.length ? '…' : ''
  const offset = prefix.length - sliceStart
  return {
    text: `${prefix}${line.slice(sliceStart, sliceEnd)}${suffix}`,
    start: Math.max(0, hit.start + offset),
    end: Math.min(
      prefix.length + (sliceEnd - sliceStart),
      Math.max(hit.start + offset, hit.end + offset),
    ),
  }
}

export async function searchWorkspaceText(
  root: string,
  relPath: string,
  query: string,
  signal: AbortSignal,
  options: WorkspaceSearchOptions = {},
): Promise<WorkspaceSearchResult> {
  if (!query || query.length > 256) throw new WorkspaceError('搜索关键词长度无效')
  const maxMatches = options.maxMatches ?? DEFAULT_MAX_MATCHES
  if (!Number.isInteger(maxMatches) || maxMatches < 1 || maxMatches > MAX_MATCHES_LIMIT) {
    throw new WorkspaceError('返回条目上限无效')
  }
  const matches: WorkspaceSearchMatch[] = []
  const outcome = await scanWorkspaceTextMatches(
    root,
    relPath,
    query,
    signal,
    {
      regex: options.regex,
      caseSensitive: options.caseSensitive ?? false,
      include: options.include,
    },
    (child, lineNumber, line, hit) => {
      const clipped = clipMatchLine(line, hit)
      matches.push({
        path: child,
        line: lineNumber,
        text: clipped.text,
        matchStart: clipped.start,
        matchEnd: clipped.end,
      })
      return matches.length < maxMatches
    },
  )

  return {
    query,
    path: relPath,
    matches,
    truncated: outcome.budgetExhausted || outcome.stopped,
    incomplete: outcome.incomplete,
  }
}
