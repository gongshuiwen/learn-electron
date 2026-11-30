import { randomUUID } from 'node:crypto'
import { chmod, mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { restrictWindowsDirectory, restrictWindowsFile } from './windows-acl.ts'

const WINDOWS_RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])
const DEFAULT_RENAME_DELAYS_MS = [15, 30, 60, 120]

function isErrorWithCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}

export async function renameWithRetry(
  from: string,
  to: string,
  options: {
    renameFile?: (source: string, target: string) => Promise<void>
    delaysMs?: readonly number[]
    retryable?: boolean
  } = {},
): Promise<void> {
  const renameFile = options.renameFile ?? rename
  const delaysMs = options.delaysMs ?? DEFAULT_RENAME_DELAYS_MS
  const retryable = options.retryable ?? process.platform === 'win32'

  for (let attempt = 0; ; attempt++) {
    try {
      await renameFile(from, to)
      return
    } catch (error) {
      const code =
        error instanceof Error && 'code' in error && typeof error.code === 'string'
          ? error.code
          : undefined
      const delayMs = delaysMs[attempt]
      if (!retryable || !code || !WINDOWS_RETRYABLE_RENAME_CODES.has(code) || delayMs === undefined)
        throw error
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
}

/** Owner-only directory and atomic replacement, under the server's data-directory lease. */
export class ProtectedFile<T> {
  private readonly path: string
  constructor(
    private readonly directory: string,
    name: string,
    private readonly decode: (value: unknown) => T,
    private readonly label = '受保护文件',
  ) {
    this.path = join(directory, name)
  }

  async load(initial: () => T): Promise<T> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    if (process.platform === 'win32') await restrictWindowsDirectory(this.directory)
    else await chmod(this.directory, 0o700)

    let raw: string
    try {
      raw = await readFile(this.path, 'utf8')
    } catch (error) {
      if (isErrorWithCode(error, 'ENOENT')) {
        const state = initial()
        await this.save(state)
        return state
      }
      throw new Error(`${this.label}文件无法读取或版本不受支持，请检查格式和访问权限`, {
        cause: error,
      })
    }

    if (process.platform === 'win32') await restrictWindowsFile(this.path)
    else await chmod(this.path, 0o600)

    try {
      return this.decode(JSON.parse(raw))
    } catch (error) {
      throw new Error(`${this.label}文件无法读取或版本不受支持，请检查格式和访问权限`, {
        cause: error,
      })
    }
  }

  async save(state: T): Promise<void> {
    const temporary = join(this.directory, `${randomUUID()}.tmp`)
    try {
      const handle = await open(temporary, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify(state), 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      await renameWithRetry(temporary, this.path)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw new Error(`无法保存${this.label}，请检查磁盘和访问权限`, { cause: error })
    }
  }
}
