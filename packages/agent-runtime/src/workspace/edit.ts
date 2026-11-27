import { createHash } from 'node:crypto'
import {
  decodeWorkspaceText,
  FILE_BYTES,
  readWorkspaceFile,
  RESULT_BYTES,
  sameEntry,
  withFileMutationQueue,
  WorkspaceError,
  type FileWriteOutcome,
} from './guard.ts'
import { createUnifiedPatch } from './patch.ts'
import { replaceWindowsFile } from './win32/write.ts'

const BOM = Buffer.from([0xef, 0xbb, 0xbf])

function digest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function normalizeLines(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n')
  if (normalized.includes('\r') || (text.includes('\r\n') && /(?<!\r)\n/.test(text)))
    throw new WorkspaceError('补丁和文件需各自使用一致的 LF 或 CRLF 换行')
  return normalized
}

export async function prepareWorkspaceEdit(
  root: string,
  path: string,
  oldText: string,
  newText: string,
  signal: AbortSignal,
) {
  if (Buffer.byteLength(oldText) > RESULT_BYTES || Buffer.byteLength(newText) > RESULT_BYTES)
    throw new WorkspaceError('单段替换文本超过 16 KiB 上限，请缩小补丁范围')
  const file = await readWorkspaceFile(root, path, signal)
  if (!file) throw new WorkspaceError('无法读取待修改文件')
  const original = decodeWorkspaceText(file.bytes)
  const content = normalizeLines(original)
  const before = normalizeLines(oldText)
  const after = normalizeLines(newText)
  const index = content.indexOf(before)
  if (!before || index < 0 || content.indexOf(before, index + 1) >= 0)
    throw new WorkspaceError('待替换文本必须恰好匹配一次')
  if (before === after) throw new WorkspaceError('补丁没有改动')

  const updated = content.slice(0, index) + after + content.slice(index + before.length)
  const hasBom = file.bytes.subarray(0, BOM.length).equals(BOM)
  const replacement =
    (hasBom ? '\ufeff' : '') +
    (original.includes('\r\n') ? updated.replace(/\n/g, '\r\n') : updated)
  const bytes = Buffer.from(replacement)
  if (
    bytes.includes(0) ||
    bytes.toString('utf8') !== replacement ||
    (!hasBom && bytes.subarray(0, BOM.length).equals(BOM))
  )
    throw new WorkspaceError('补丁必须保留 UTF-8 编码和原有 BOM')
  if (bytes.length > FILE_BYTES) throw new WorkspaceError('修改后的文件超过 256 KiB 上限')
  const diff = createUnifiedPatch(path, content, updated, 'edit')
  if (Buffer.byteLength(diff) > RESULT_BYTES)
    throw new WorkspaceError('补丁预览超过 16 KiB 上限，请缩小补丁范围')
  return {
    root,
    path,
    diff,
    absolute: file.absolute,
    info: file.info,
    hash: digest(file.bytes),
    bytes,
  }
}

export async function applyWorkspaceEdit(
  edit: Awaited<ReturnType<typeof prepareWorkspaceEdit>>,
  signal: AbortSignal,
): Promise<FileWriteOutcome> {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  signal.throwIfAborted()
  return withFileMutationQueue<FileWriteOutcome>(edit.absolute, async () => {
    let current
    try {
      current = await readWorkspaceFile(edit.root, edit.path, signal)
    } catch (error) {
      signal.throwIfAborted()
      return error instanceof WorkspaceError ? 'conflict' : 'failed'
    }
    signal.throwIfAborted()
    if (!current) return 'failed'
    if (!sameEntry(current.info, edit.info) || digest(current.bytes) !== edit.hash)
      return 'conflict'
    // Once the helper starts, wait for its actual outcome even if the run is stopped.
    return replaceWindowsFile(current.absolute, edit.hash, edit.bytes, FILE_BYTES)
  })
}
