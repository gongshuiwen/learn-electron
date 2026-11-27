import { opendir } from 'node:fs/promises'
import {
  allowedName,
  checkedPath,
  decodeWorkspaceText,
  PATH_LENGTH,
  readWorkspaceFile,
  RESULT_BYTES,
  sameEntry,
  workspaceDirectory,
  WorkspaceError,
  type ScanBudget,
} from './guard.ts'

const SCAN_BYTES = 8 * 1024 * 1024
const SCAN_ENTRIES = 2000
const TRUNCATED = '\n[结果已截断]'
const INCOMPLETE = '\n[结果不完整]'

async function* entries(root: string, path: string, signal: AbortSignal) {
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

function resultLines(reservedBytes = 0) {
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

function childPath(parent: string, name: string): string {
  return parent === '.' ? name : parent + '/' + name
}

function textLines(text: string): string[] {
  return text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : []
}

export async function listFiles(root: string, path: string, signal: AbortSignal) {
  const output = resultLines()
  let scanned = 0
  for await (const entry of entries(root, path, signal)) {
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

export async function searchText(root: string, path: string, query: string, signal: AbortSignal) {
  const output = resultLines(Buffer.byteLength(INCOMPLETE))
  const pending = [path]
  const budget = { remaining: SCAN_BYTES }
  let scanned = 0
  let incomplete = false
  const finish = (limited = false) => {
    const result = output.result('处匹配', limited)
    if (incomplete) {
      result.text += INCOMPLETE
      result.summary += '（结果不完整）'
    }
    return result
  }
  for (const directory of pending) {
    try {
      for await (const entry of entries(root, directory, signal)) {
        if (++scanned > SCAN_ENTRIES || !budget.remaining) return finish(true)
        if (!allowedName(entry.name)) continue
        const child = childPath(directory, entry.name)
        if (child.length > PATH_LENGTH) continue
        if (entry.isDirectory()) pending.push(child)
        if (!entry.isFile()) continue
        let text: string | null
        try {
          text = await readText(root, child, signal, budget)
        } catch {
          signal.throwIfAborted()
          continue
        }
        if (text === null) return finish(true)
        const lines = textLines(text)
        for (const [index, line] of lines.entries()) {
          if (line.includes(query) && !output.add(child + ':' + (index + 1) + ': ' + line))
            return finish()
        }
      }
    } catch (error) {
      signal.throwIfAborted()
      if (directory === path) throw error
      incomplete = true
    }
  }
  return finish()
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
