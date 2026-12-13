import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'

export const FILE_BYTES = 256 * 1024
export const RESULT_BYTES = 16 * 1024
export const PATH_LENGTH = 1024
const PRIVATE_FILE =
  /(?:\.(?:pem|key|p8|p12|pfx|ppk|jks|keystore)$|^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$)/i
const DEVICE_NAME = /^(?:con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i
const BLOCKED_NAMES: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.gcloud',
  '.kube',
  '.docker',
  '.npmrc',
  '.yarnrc',
  '.pypirc',
  '.netrc',
  '_netrc',
  '.git-credentials',
  '.htpasswd',
  '.pgpass',
])
const ALLOWED_ENV_TEMPLATES: ReadonlySet<string> = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
])
export const DEFAULT_IGNORED_DIRS: ReadonlySet<string> = new Set([
  'dist',
  'out',
  'build',
  'target',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.svelte-kit',
  '.vite',
  '__pycache__',
  '.venv',
  'venv',
  '.agent-tmp',
])
const statOptions = { bigint: true } as const

export class WorkspaceError extends Error {
  readonly code: 'protected_overlap' | undefined

  constructor(message: string, code?: 'protected_overlap') {
    super(message)
    this.code = code
  }
}

export type FileWriteOutcome = 'applied' | 'conflict' | 'failed' | 'uncertain'

export interface ScanBudget {
  remaining: number
}

function within(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

export async function authorizeWorkspace(
  path: string,
  protectedDirectories: string | readonly string[],
): Promise<string> {
  const local = (value: string) =>
    isAbsolute(value) &&
    !/^[\\/]{2}/.test(value) &&
    (process.platform !== 'win32' || /^[a-z]:[\\/]/i.test(value))
  const protectedList =
    typeof protectedDirectories === 'string' ? [protectedDirectories] : protectedDirectories
  if (!local(path) || !protectedList.length) throw new WorkspaceError('请选择本机项目目录')
  const selected = resolve(path)
  if (!relative(homedir(), selected)) throw new WorkspaceError('请选择本机项目目录')
  const [root, ...profiles] = await Promise.all([
    realpath(selected),
    ...protectedList.map((dir) => realpath(dir)),
  ])
  if (
    !local(root) ||
    relative(selected, root) ||
    root === parse(root).root ||
    !(await lstat(root)).isDirectory()
  ) {
    throw new WorkspaceError('请选择本机项目目录')
  }
  if (profiles.some((profile) => within(profile, root) || within(root, profile))) {
    throw new WorkspaceError('项目目录不能与应用数据或配置目录重叠', 'protected_overlap')
  }
  if (
    root
      .slice(parse(root).root.length)
      .split(/[\\/]/)
      .some((part) => part.startsWith('.'))
  ) {
    throw new WorkspaceError('请选择本机项目目录')
  }
  return root
}

export function allowedName(name: string): boolean {
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    /[ .]$/.test(name) ||
    /[\\:<>|"?*]/.test(name) ||
    Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    return false
  const lower = name.toLowerCase()
  if (
    BLOCKED_NAMES.has(lower) ||
    lower === '.env' ||
    (lower.startsWith('.env.') && !ALLOWED_ENV_TEMPLATES.has(lower)) ||
    lower.startsWith('.ashore-edit-') ||
    lower.startsWith('.ashore-create-') ||
    DEVICE_NAME.test(name) ||
    PRIVATE_FILE.test(name)
  )
    return false
  return true
}

export function isWorkspacePath(path: string): boolean {
  return path === '.' || (path.length <= PATH_LENGTH && path.split('/').every(allowedName))
}

export async function checkedPath(root: string, path: string, signal: AbortSignal) {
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

const fileMutationQueues = new Map<string, Promise<void>>()
let mutationRegistrationQueue: Promise<void> = Promise.resolve()

async function mutationQueueKey(filePath: string): Promise<string> {
  const resolvedPath = resolve(filePath)
  let canonical = resolvedPath
  try {
    canonical = await realpath(resolvedPath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
  }
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical
}

/** Serialize mutations targeting the same workspace file within the current process. */
export async function withFileMutationQueue<T>(
  filePath: string,
  action: () => Promise<T>,
): Promise<T> {
  const registration = mutationRegistrationQueue.then(async () => {
    const key = await mutationQueueKey(filePath)
    const previous = fileMutationQueues.get(key) ?? Promise.resolve()
    let release = () => {}
    const current = new Promise<void>((resolveQueue) => {
      release = resolveQueue
    })
    const tail = previous.then(() => current)
    fileMutationQueues.set(key, tail)
    return { key, previous, tail, release }
  })
  mutationRegistrationQueue = registration.then(
    () => undefined,
    () => undefined,
  )
  const { key, previous, tail, release } = await registration
  await previous
  try {
    return await action()
  } finally {
    release()
    if (fileMutationQueues.get(key) === tail) fileMutationQueues.delete(key)
  }
}
