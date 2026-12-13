import { createHash } from 'node:crypto'
import { formatBoundedPatch } from '../diff/index.ts'
import {
  decodeWorkspaceText,
  FILE_BYTES,
  RESULT_BYTES,
  withFileMutationQueue,
  WorkspaceError,
  workspaceFile,
  type FileWriteOutcome,
} from './guard.ts'
import { deleteWindowsFile, readWindowsDeleteSnapshot } from './win32/delete.ts'

export const DELETE_CONFLICT = '文件已变化或不存在，请重新审批'

export async function prepareWorkspaceDelete(root: string, path: string, signal: AbortSignal) {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  const { absolute, info } = await workspaceFile(root, path, signal)
  if (info.size > FILE_BYTES) throw new WorkspaceError('文件超过 256 KiB 上限')
  const snapshot = await readWindowsDeleteSnapshot(absolute, FILE_BYTES, signal)
  signal.throwIfAborted()
  if (!snapshot) throw new WorkspaceError('无法读取待删除文件')
  const content = decodeWorkspaceText(snapshot.bytes, { preserveBom: true })
  const { diff, truncated } = formatBoundedPatch(path, content, '', 'delete', RESULT_BYTES)
  const hash = createHash('sha256').update(snapshot.bytes).digest('hex')
  return { root, path, absolute, id: snapshot.id, hash, diff, truncated }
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
    return deleteWindowsFile(current.absolute, id, hash, FILE_BYTES)
  })
}
