import { generateUnifiedPatch, withFileMutationQueue } from '@earendil-works/pi-coding-agent'
import { createHash } from 'node:crypto'
import { decodeWorkspaceText, RESULT_BYTES, WorkspaceError, workspaceFile } from './workspace.ts'
import { deleteWindowsFile, readWindowsDeleteSnapshot } from './windows-delete.ts'
import type { FileWriteOutcome } from './windows-write.ts'

export const DELETE_CONFLICT = '文件已变化或不存在，请重新审批'
const PREVIEW_LIMIT = '补丁预览超过 16 KiB 上限'

export async function prepareWorkspaceDelete(root: string, path: string, signal: AbortSignal) {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  const { absolute, info } = await workspaceFile(root, path, signal)
  if (info.size > RESULT_BYTES) throw new WorkspaceError(PREVIEW_LIMIT)
  const snapshot = await readWindowsDeleteSnapshot(absolute, RESULT_BYTES, signal)
  signal.throwIfAborted()
  if (!snapshot) throw new WorkspaceError('无法读取待删除文件')
  const content = decodeWorkspaceText(snapshot.bytes, { preserveBom: true })
  const diff = generateUnifiedPatch(path, content, '').replace(/^\+\+\+ [^\n]+/m, '+++ /dev/null')
  if (Buffer.byteLength(diff) > RESULT_BYTES) throw new WorkspaceError(PREVIEW_LIMIT)
  const hash = createHash('sha256').update(snapshot.bytes).digest('hex')
  return { root, path, absolute, id: snapshot.id, hash, diff }
}

export async function applyWorkspaceDelete(
  candidate: Awaited<ReturnType<typeof prepareWorkspaceDelete>>,
  signal: AbortSignal,
): Promise<FileWriteOutcome> {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  signal.throwIfAborted()
  const { root, path, absolute, id, hash } = candidate
  return withFileMutationQueue<FileWriteOutcome>(absolute, async () => {
    let current
    try {
      current = await workspaceFile(root, path, signal)
    } catch (error) {
      signal.throwIfAborted()
      const code = (error as NodeJS.ErrnoException).code
      return error instanceof WorkspaceError || code === 'ENOENT' || code === 'ENOTDIR'
        ? 'conflict'
        : 'failed'
    }
    signal.throwIfAborted()
    return deleteWindowsFile(current.absolute, id, hash, RESULT_BYTES)
  })
}
