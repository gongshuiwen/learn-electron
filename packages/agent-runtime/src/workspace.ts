import { constants } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'

export const FILE_BYTES = 256 * 1024
export const RESULT_BYTES = 16 * 1024
const SCAN_BYTES = 8 * 1024 * 1024
const SCAN_ENTRIES = 2000
const PATH_LENGTH = 1024
const TRUNCATED = '\n[结果已截断]'
const INCOMPLETE = '\n[结果不完整]'
const PRIVATE_FILE =
  /(?:\.(?:pem|key|p8|p12|pfx|ppk|jks|keystore)$|^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$)/i
const DEVICE_NAME = /^(?:con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i
const statOptions = { bigint: true } as const

export class WorkspaceError extends Error {}

function within(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

export async function authorizeWorkspace(
  path: string,
  protectedDirectory: string,
): Promise<string> {
  const local = (value: string) =>
    isAbsolute(value) &&
    !/^[\\/]{2}/.test(value) &&
    (process.platform !== 'win32' || /^[a-z]:[\\/]/i.test(value))
  if (!local(path)) throw new WorkspaceError('请选择本机项目目录')
  const selected = resolve(path)
  if (!relative(homedir(), selected)) throw new WorkspaceError('请选择本机项目目录')
  const [root, profile] = await Promise.all([realpath(selected), realpath(protectedDirectory)])
  if (
    !local(root) ||
    relative(selected, root) ||
    root === parse(root).root ||
    within(profile, root) ||
    within(root, profile) ||
    root
      .slice(parse(root).root.length)
      .split(/[\\/]/)
      .some((part) => part.startsWith('.')) ||
    !(await lstat(root)).isDirectory()
  ) {
    throw new WorkspaceError('请选择本机项目目录')
  }
  return root
}

function allowedName(name: string): boolean {
  return (
    Boolean(name) &&
    !name.startsWith('.') &&
    !/[ .]$/.test(name) &&
    !/[\\:<>|"?*]/.test(name) &&
    !Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) &&
    name.toLowerCase() !== 'node_modules' &&
    !DEVICE_NAME.test(name) &&
    !PRIVATE_FILE.test(name)
  )
}

export function isWorkspacePath(path: string): boolean {
  return path === '.' || (path.length <= PATH_LENGTH && path.split('/').every(allowedName))
}

async function checkedPath(root: string, path: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!isWorkspacePath(path)) throw new WorkspaceError('路径不在可读取的工作区范围内')
  const rootInfo = await lstat(root, statOptions)
  if (!rootInfo.isDirectory() || relative(root, await realpath(root)))
    throw new WorkspaceError('工作区目录已失效，请重新选择并新建会话')
  let absolute = root
  let info = rootInfo
  for (const name of path === '.' ? [] : path.split('/')) {
    signal.throwIfAborted()
    if (!info.isDirectory()) throw new WorkspaceError('需要目录路径')
    absolute = join(absolute, name)
    info = await lstat(absolute, statOptions)
    if (info.dev !== rootInfo.dev || (!info.isDirectory() && (!info.isFile() || info.nlink !== 1n)))
      throw new WorkspaceError('路径不在可读取的工作区范围内')
  }
  if (absolute !== root && relative(absolute, await realpath(absolute)))
    throw new WorkspaceError('路径不在可读取的工作区范围内')
  return { absolute, info }
}

export function sameEntry(left: { dev: bigint; ino: bigint }, right: typeof left): boolean {
  return left.dev === right.dev && left.ino === right.ino
}

export async function workspaceDirectory(root: string, path: string, signal: AbortSignal) {
  const entry = await checkedPath(root, path, signal)
  if (!entry.info.isDirectory()) throw new WorkspaceError('需要目录路径')
  return entry
}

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

interface ScanBudget {
  remaining: number
}

export async function workspaceFile(root: string, path: string, signal: AbortSignal) {
  const entry = await checkedPath(root, path, signal)
  if (!entry.info.isFile()) throw new WorkspaceError('需要普通文本文件')
  return entry
}

export async function readWorkspaceFile(
  root: string,
  path: string,
  signal: AbortSignal,
  budget?: ScanBudget,
) {
  const { absolute, info } = await workspaceFile(root, path, signal)
  if (info.size > FILE_BYTES) throw new WorkspaceError('文件超过 256 KiB 上限')
  if (budget && info.size > budget.remaining) return null
  const file = await open(
    absolute,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  )
  try {
    const opened = await file.stat(statOptions)
    const current = await checkedPath(root, path, signal)
    if (
      !opened.isFile() ||
      opened.nlink !== 1n ||
      !sameEntry(info, opened) ||
      !sameEntry(opened, current.info)
    )
      throw new WorkspaceError('文件已变化，请重试')
    if (opened.size > FILE_BYTES) throw new WorkspaceError('文件超过 256 KiB 上限')
    if (budget && opened.size > budget.remaining) return null
    const buffer = Buffer.alloc(Number(opened.size))
    let offset = 0
    while (offset < buffer.length) {
      signal.throwIfAborted()
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
      if (budget) budget.remaining -= bytesRead
    }
    signal.throwIfAborted()
    return { absolute, info: opened, bytes: buffer.subarray(0, offset) }
  } finally {
    await file.close()
  }
}

export function decodeWorkspaceText(bytes: Buffer, { preserveBom = false } = {}): string {
  try {
    if (bytes.includes(0)) throw new Error()
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: preserveBom }).decode(bytes)
  } catch {
    throw new WorkspaceError('文件不是 UTF-8 文本')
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
