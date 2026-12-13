import { lstat } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { formatBoundedPatch } from '../diff/index.ts'
import {
  checkedPath,
  FILE_BYTES,
  isWorkspacePath,
  RESULT_BYTES,
  sameEntry,
  withFileMutationQueue,
  workspaceDirectory,
  WorkspaceError,
  type FileWriteOutcome,
} from './guard.ts'
import { createWindowsFile } from './win32/write.ts'

export const CREATE_CONFLICT = '目标已存在，无法创建文件'
const MAX_CREATE_DIRS = 32

async function targetExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function resolveCreateParent(root: string, path: string, signal: AbortSignal) {
  const parentDir = posix.dirname(path)
  if (parentDir === '.') {
    const ancestor = await workspaceDirectory(root, '.', signal)
    return {
      ancestorPath: '.',
      ancestorAbsolute: ancestor.absolute,
      ancestorInfo: ancestor.info,
      createDirs: [] as string[],
      parentAbsolute: ancestor.absolute,
    }
  }

  let ancestorPath = '.'
  let ancestor = await workspaceDirectory(root, '.', signal)
  const createDirs: string[] = []
  const missingSegments: string[] = []
  const segments = parentDir.split('/')
  let currentRel = ''

  for (const segment of segments) {
    currentRel = currentRel ? `${currentRel}/${segment}` : segment
    if (createDirs.length) {
      createDirs.push(currentRel)
      missingSegments.push(segment)
      continue
    }
    try {
      const entry = await checkedPath(root, currentRel, signal)
      if (!entry.info.isDirectory()) throw new WorkspaceError('父路径不是目录')
      ancestorPath = currentRel
      ancestor = entry
    } catch (error) {
      signal.throwIfAborted()
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        createDirs.push(currentRel)
        missingSegments.push(segment)
      } else {
        throw error
      }
    }
  }

  if (createDirs.length > MAX_CREATE_DIRS)
    throw new WorkspaceError(`待新建父目录层级超过 ${MAX_CREATE_DIRS} 层上限`)

  return {
    ancestorPath,
    ancestorAbsolute: ancestor.absolute,
    ancestorInfo: ancestor.info,
    createDirs,
    parentAbsolute: join(ancestor.absolute, ...missingSegments),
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
  if (bytes.length > FILE_BYTES) throw new WorkspaceError('文件内容超过 256 KiB 上限')

  const parent = await resolveCreateParent(root, path, signal)
  const absolute = join(parent.parentAbsolute, posix.basename(path))
  if (!parent.createDirs.length && (await targetExists(absolute)))
    throw new WorkspaceError(CREATE_CONFLICT)
  const { diff, truncated } = formatBoundedPatch(path, '', content, 'create', RESULT_BYTES)
  return {
    root,
    path,
    absolute,
    ancestorPath: parent.ancestorPath,
    ancestorAbsolute: parent.ancestorAbsolute,
    ancestorInfo: parent.ancestorInfo,
    createDirs: parent.createDirs,
    bytes,
    diff,
    truncated,
  }
}

export async function applyWorkspaceCreate(
  candidate: Awaited<ReturnType<typeof prepareWorkspaceCreate>>,
  signal: AbortSignal,
): Promise<FileWriteOutcome> {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  signal.throwIfAborted()
  const { root, absolute, ancestorPath, ancestorAbsolute, ancestorInfo, createDirs, bytes } =
    candidate
  return withFileMutationQueue<FileWriteOutcome>(absolute, async () => {
    const ancestor = await workspaceDirectory(root, ancestorPath, signal)
    if (!sameEntry(ancestorInfo, ancestor.info))
      throw new WorkspaceError('父目录已变化，请重新审批')
    for (const dir of createDirs) {
      try {
        const entry = await checkedPath(root, dir, signal)
        if (!entry.info.isDirectory()) throw new WorkspaceError('父路径不是目录')
      } catch (error) {
        signal.throwIfAborted()
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') break
        throw error
      }
    }
    const exists = await targetExists(absolute)
    signal.throwIfAborted()
    if (exists) return 'conflict'
    return createWindowsFile(absolute, bytes, ancestorAbsolute)
  })
}
