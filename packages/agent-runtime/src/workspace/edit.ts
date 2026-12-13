import { createHash } from 'node:crypto'
import { formatBoundedPatch } from '../diff/index.ts'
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
import { replaceWindowsFile } from './win32/write.ts'

const BOM = Buffer.from([0xef, 0xbb, 0xbf])
export const EDIT_SEGMENT_BYTES = 64 * 1024
export const MAX_EDITS_PER_CALL = 20

export interface WorkspaceEditItem {
  oldText: string
  newText: string
}

function digest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function normalizeLines(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n')
  if (normalized.includes('\r') || (text.includes('\r\n') && /(?<!\r)\n/.test(text)))
    throw new WorkspaceError('补丁和文件需各自使用一致的 LF 或 CRLF 换行')
  return normalized
}

export async function prepareWorkspaceEdits(
  root: string,
  path: string,
  edits: readonly WorkspaceEditItem[],
  signal: AbortSignal,
) {
  if (!edits.length || edits.length > MAX_EDITS_PER_CALL)
    throw new WorkspaceError(`单次编辑需包含 1 至 ${MAX_EDITS_PER_CALL} 处替换`)
  for (const { oldText, newText } of edits) {
    if (
      Buffer.byteLength(oldText) > EDIT_SEGMENT_BYTES ||
      Buffer.byteLength(newText) > EDIT_SEGMENT_BYTES
    )
      throw new WorkspaceError('单段替换文本超过 64 KiB 上限，请缩小补丁范围')
  }
  const file = await readWorkspaceFile(root, path, signal)
  if (!file) throw new WorkspaceError('无法读取待修改文件')
  const original = decodeWorkspaceText(file.bytes)
  const content = normalizeLines(original)

  const located: Array<{ start: number; end: number; after: string }> = []
  for (const { oldText, newText } of edits) {
    const before = normalizeLines(oldText)
    const after = normalizeLines(newText)
    const index = content.indexOf(before)
    if (!before || index < 0 || content.indexOf(before, index + 1) >= 0)
      throw new WorkspaceError('待替换文本必须恰好匹配一次')
    if (before === after) throw new WorkspaceError('补丁没有改动')
    located.push({ start: index, end: index + before.length, after })
  }

  located.sort((left, right) => left.start - right.start)
  for (let index = 1; index < located.length; index++) {
    if (located[index - 1]!.end > located[index]!.start)
      throw new WorkspaceError('多处替换存在重叠区域，请合并后重试')
  }

  let updated = content
  for (let index = located.length - 1; index >= 0; index--) {
    const { start, end, after } = located[index]!
    updated = updated.slice(0, start) + after + updated.slice(end)
  }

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
  const { diff, truncated } = formatBoundedPatch(path, content, updated, 'edit', RESULT_BYTES)
  return {
    root,
    path,
    diff,
    truncated,
    absolute: file.absolute,
    info: file.info,
    hash: digest(file.bytes),
    bytes,
  }
}

export function prepareWorkspaceEdit(
  root: string,
  path: string,
  oldText: string,
  newText: string,
  signal: AbortSignal,
) {
  return prepareWorkspaceEdits(root, path, [{ oldText, newText }], signal)
}

export async function applyWorkspaceEdit(
  edit: Awaited<ReturnType<typeof prepareWorkspaceEdits>>,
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
