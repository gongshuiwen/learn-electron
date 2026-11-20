import { generateUnifiedPatch } from '@earendil-works/pi-coding-agent'
import { lstat } from 'node:fs/promises'
import { join, posix } from 'node:path'
import {
  isWorkspacePath,
  RESULT_BYTES,
  sameEntry,
  workspaceDirectory,
  WorkspaceError,
} from './workspace.ts'
import { createWindowsFile, type FileWriteOutcome } from './windows-write.ts'

export const CREATE_CONFLICT = '目标已存在，无法创建文件'

async function targetExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export async function prepareWorkspaceCreate(
  root: string,
  path: string,
  content: string,
  signal: AbortSignal,
) {
  if (path === '.' || !isWorkspacePath(path)) throw new WorkspaceError('请使用工作区内的文件路径')
  const bytes = Buffer.from(content)
  if (bytes.includes(0) || bytes.toString('utf8') !== content)
    throw new WorkspaceError('文件内容必须是 UTF-8 文本')
  if (bytes.length > RESULT_BYTES) throw new WorkspaceError('文件内容超过 16 KiB 上限')

  const parent = await workspaceDirectory(root, posix.dirname(path), signal)
  const absolute = join(parent.absolute, posix.basename(path))
  if (await targetExists(absolute)) throw new WorkspaceError(CREATE_CONFLICT)
  const diff = generateUnifiedPatch(path, '', content).replace(/^--- [^\n]+/, '--- /dev/null')
  if (Buffer.byteLength(diff) > RESULT_BYTES)
    throw new WorkspaceError('补丁预览超过 16 KiB 上限，请缩小文件内容')
  return { root, path, absolute, parentInfo: parent.info, bytes, diff }
}

export async function applyWorkspaceCreate(
  candidate: Awaited<ReturnType<typeof prepareWorkspaceCreate>>,
  signal: AbortSignal,
): Promise<FileWriteOutcome> {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  const { root, path, absolute, parentInfo, bytes } = candidate
  const parent = await workspaceDirectory(root, posix.dirname(path), signal)
  if (!sameEntry(parentInfo, parent.info)) throw new WorkspaceError('父目录已变化，请重新审批')
  const exists = await targetExists(absolute)
  signal.throwIfAborted()
  if (exists) return 'conflict'
  return createWindowsFile(absolute, bytes)
}
