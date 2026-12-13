import { opendir } from 'node:fs/promises'
import { compileGlob, loadExploreIgnore, matchesRelative } from './glob.ts'
import {
  allowedName,
  checkedPath,
  decodeWorkspaceText,
  DEFAULT_IGNORED_DIRS,
  PATH_LENGTH,
  readWorkspaceFile,
  RESULT_BYTES,
  sameEntry,
  workspaceDirectory,
  WorkspaceError,
  type ScanBudget,
} from './guard.ts'

const SCAN_BYTES = 16 * 1024 * 1024
export const SCAN_ENTRIES = 5_000
const TRUNCATED = '\n[结果已截断]'
export const INCOMPLETE = '\n[结果不完整]'

export async function* directoryEntries(root: string, path: string, signal: AbortSignal) {
  const { absolute, info } = await workspaceDirectory(root, path, signal)
  const dir = await opendir(absolute)
  try {
    const current = await checkedPath(root, path, signal)
    if (!sameEntry(info, current.info)) throw new WorkspaceError('目录已变化，请重试')
    for (;;) {
      signal.throwIfAborted()
      const entry = await dir.read()
      if (!entry) return
      yield entry
    }
  } finally {
    await dir.close()
  }
}

async function readText(root: string, path: string, signal: AbortSignal, budget?: ScanBudget) {
  const file = await readWorkspaceFile(root, path, signal, budget)
  return file && decodeWorkspaceText(file.bytes)
}

export function resultLines(reservedBytes = 0) {
  const contentBytes = RESULT_BYTES - Buffer.byteLength(TRUNCATED) - reservedBytes
  let text = ''
  let bytes = 0
  let count = 0
  let truncated = false
  return {
    add(line: string) {
      const value = count ? '\n' + line : line
      const length = Buffer.byteLength(value)
      const remaining = contentBytes - bytes
      if (length > remaining) {
        if (remaining > (count ? 1 : 0)) {
          text += new TextDecoder().decode(Buffer.from(value).subarray(0, remaining), {
            stream: true,
          })
          count++
        }
        truncated = true
        return false
      }
      bytes += length
      text += value
      count++
      return true
    },
    result(unit: string, limited = false) {
      const cut = limited || truncated
      return {
        text: (text || '没有结果') + (cut ? TRUNCATED : ''),
        summary: count + ' ' + unit + (cut ? '（已截断）' : ''),
      }
    },
  }
}

export function finalizeScan(
  output: ReturnType<typeof resultLines>,
  unit: string,
  limited: boolean,
  incomplete: boolean,
) {
  const result = output.result(unit, limited)
  if (incomplete) {
    result.text += INCOMPLETE
    result.summary += '（结果不完整）'
  }
  return result
}

export function childPath(parent: string, name: string): string {
  return parent === '.' ? name : parent + '/' + name
}

export function textLines(text: string): string[] {
  return text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : []
}

export async function listFiles(root: string, path: string, signal: AbortSignal) {
  const output = resultLines()
  let scanned = 0
  for await (const entry of directoryEntries(root, path, signal)) {
    if (++scanned > SCAN_ENTRIES) return output.result('项', true)
    if (!allowedName(entry.name) || (!entry.isDirectory() && !entry.isFile())) continue
    const child = childPath(path, entry.name)
    if (child.length > PATH_LENGTH) continue
    try {
      await checkedPath(root, child, signal)
    } catch {
      signal.throwIfAborted()
      continue
    }
    if (!output.add(child + (entry.isDirectory() ? '/' : ''))) break
  }
  return output.result('项')
}

export interface SearchTextOptions {
  regex?: boolean
  caseSensitive?: boolean
  include?: string
}

export interface LineHit {
  start: number
  end: number
}

export interface WorkspaceScanOutcome {
  budgetExhausted: boolean
  stopped: boolean
  incomplete: boolean
}

function buildLineHitMatcher(
  query: string,
  options: { regex?: boolean | undefined; caseSensitive: boolean },
): (line: string) => LineHit | null {
  if (options.regex) {
    if (query.length > 256) throw new WorkspaceError('搜索正则表达式过长')
    let compiled: RegExp
    try {
      compiled = new RegExp(query, options.caseSensitive ? 'u' : 'iu')
    } catch {
      throw new WorkspaceError('搜索正则表达式无效')
    }
    return (line) => {
      const match = compiled.exec(line)
      return match ? { start: match.index, end: match.index + match[0].length } : null
    }
  }
  if (options.caseSensitive) {
    return (line) => {
      const index = line.indexOf(query)
      return index === -1 ? null : { start: index, end: index + query.length }
    }
  }
  const needle = query.toLowerCase()
  return (line) => {
    const index = line.toLowerCase().indexOf(needle)
    return index === -1 ? null : { start: index, end: index + query.length }
  }
}

export async function scanWorkspaceTextMatches(
  root: string,
  path: string,
  query: string,
  signal: AbortSignal,
  options: { regex?: boolean | undefined; caseSensitive: boolean; include?: string | undefined },
  onMatch: (filePath: string, lineNumber: number, line: string, hit: LineHit) => boolean,
): Promise<WorkspaceScanOutcome> {
  const findHit = buildLineHitMatcher(query, options)
  const includeMatcher = options.include ? compileGlob(options.include) : undefined
  const isIgnored = await loadExploreIgnore(root, path, signal)
  const pending = [path]
  const budget: ScanBudget = { remaining: SCAN_BYTES }
  let scanned = 0
  let incomplete = false

  for (const directory of pending) {
    try {
      for await (const entry of directoryEntries(root, directory, signal)) {
        if (++scanned > SCAN_ENTRIES || budget.remaining <= 0) {
          return { budgetExhausted: true, stopped: false, incomplete }
        }
        if (!allowedName(entry.name)) continue
        const child = childPath(directory, entry.name)
        if (child.length > PATH_LENGTH) continue
        const isDirectory = entry.isDirectory()
        if (isDirectory && DEFAULT_IGNORED_DIRS.has(entry.name.toLowerCase())) continue
        if (isIgnored(child, isDirectory)) continue
        if (isDirectory) pending.push(child)
        if (!entry.isFile()) continue
        if (includeMatcher && !matchesRelative(includeMatcher, path, child)) continue
        let text: string | null
        try {
          text = await readText(root, child, signal, budget)
        } catch {
          signal.throwIfAborted()
          continue
        }
        if (text === null) {
          return { budgetExhausted: true, stopped: false, incomplete }
        }
        const lines = textLines(text)
        for (const [index, line] of lines.entries()) {
          const hit = findHit(line)
          if (hit && !onMatch(child, index + 1, line, hit)) {
            return { budgetExhausted: false, stopped: true, incomplete }
          }
        }
      }
    } catch (error) {
      signal.throwIfAborted()
      if (directory === path) throw error
      incomplete = true
    }
  }

  return { budgetExhausted: false, stopped: false, incomplete }
}

export async function searchText(
  root: string,
  path: string,
  query: string,
  signal: AbortSignal,
  options: SearchTextOptions = {},
) {
  const output = resultLines(Buffer.byteLength(INCOMPLETE))
  const outcome = await scanWorkspaceTextMatches(
    root,
    path,
    query,
    signal,
    {
      regex: options.regex,
      caseSensitive: options.caseSensitive ?? true,
      include: options.include,
    },
    (child, lineNumber, line) => output.add(child + ':' + lineNumber + ': ' + line),
  )
  return finalizeScan(output, '处匹配', outcome.budgetExhausted, outcome.incomplete)
}

export async function readFileLines(
  root: string,
  path: string,
  startLine: number,
  lineCount: number,
  signal: AbortSignal,
) {
  const output = resultLines()
  const lines = textLines((await readText(root, path, signal)) ?? '')
  for (const [index, line] of lines.slice(startLine - 1, startLine - 1 + lineCount).entries()) {
    if (!output.add(path + ':' + (startLine + index) + ': ' + line)) break
  }
  return output.result('行', startLine - 1 + lineCount < lines.length)
}
