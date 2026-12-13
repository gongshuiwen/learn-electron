import type { BigIntStats } from 'node:fs'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { delimiter, dirname, join, resolve } from 'node:path'

const WINDOWS_LOCAL_PATH = /^[a-z]:[\\/]/i
const WINDOWS_EXE_EXT = /\.exe$/i
const WINDOWS_ALLOWED_EXT = /\.(?:exe|cmd|bat)$/i
const NODE_SCRIPT_EXT = /\.(?:js|cjs|mjs)$/i
const SHIM_MAX_BYTES = 16 * 1024

export interface WindowsFileStamp {
  absolute: string
  info: BigIntStats
}

export type ParsedWindowsShim =
  | { kind: 'exe'; binary: WindowsFileStamp; shim: WindowsFileStamp }
  | {
      kind: 'node_shim'
      shim: WindowsFileStamp
      runtime: WindowsFileStamp
      entryScript: WindowsFileStamp
      nodePath?: string
    }

export interface ResolvedSpawnTarget {
  command: string
  args: string[]
  extraNodePath?: string
  via: 'direct' | 'exe' | 'node_shim'
}

export interface ResolveSpawnOptions {
  env?: Readonly<Record<string, string | undefined>>
  signal?: AbortSignal
  platform?: NodeJS.Platform
}

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return true
  }
  return false
}

function windowsPathDirectories(env: Readonly<Record<string, string | undefined>>): string[] {
  return (env.Path ?? env.PATH ?? '')
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^"(.+)"$/, '$1'))
    .filter((entry) => WINDOWS_LOCAL_PATH.test(entry))
}

export async function inspectWindowsFile(
  path: string,
  extPattern?: RegExp,
): Promise<WindowsFileStamp | undefined> {
  try {
    const absolute = await realpath(path)
    if (!WINDOWS_LOCAL_PATH.test(absolute) || (extPattern && !extPattern.test(absolute))) {
      return undefined
    }
    const info = await lstat(absolute, { bigint: true })
    if (info.isFile()) return { absolute, info }
  } catch {
    // Missing or unreadable candidates are skipped without exposing raw filesystem errors.
  }
  return undefined
}

function resolveDp0Target(shimDir: string, relativeTarget: string): string | undefined {
  const cleaned = relativeTarget.replace(/^[/\\]+/, '')
  if (!cleaned || /[\0\r\n"<>|&^%!]/.test(cleaned)) return undefined
  const resolved = resolve(shimDir, cleaned)
  return WINDOWS_LOCAL_PATH.test(resolved) ? resolved : undefined
}

async function isNodeEntryScript(path: string): Promise<WindowsFileStamp | undefined> {
  const stamp = await inspectWindowsFile(path)
  if (!stamp) return undefined
  if (NODE_SCRIPT_EXT.test(stamp.absolute)) return stamp
  try {
    if (/^#!.*\bnode\b/i.test((await readFile(stamp.absolute, 'utf8')).slice(0, 128))) return stamp
  } catch {
    // Unreadable shebang target falls back to non-shim handling.
  }
  return undefined
}

function extractStaticNodePath(content: string): string | undefined {
  const match = /@?SET\s+"NODE_PATH=([^"\r\n%]+)"/i.exec(content)
  const segments = match?.[1]
    ?.split(';')
    .map((item) => item.trim())
    .filter((item) => WINDOWS_LOCAL_PATH.test(item))
  return segments?.length ? segments.join(';') : undefined
}

async function buildNodeShim(
  shim: WindowsFileStamp,
  shimDir: string,
  relativeTarget: string,
  nodePath?: string,
): Promise<ParsedWindowsShim | undefined> {
  const target = resolveDp0Target(shimDir, relativeTarget)
  const entryScript = target ? await isNodeEntryScript(target) : undefined
  if (!entryScript) return undefined
  const runtime =
    (await inspectWindowsFile(join(shimDir, 'node.exe'), WINDOWS_EXE_EXT)) ??
    (await inspectWindowsFile(process.execPath, WINDOWS_EXE_EXT))
  if (!runtime) return undefined
  return { kind: 'node_shim', shim, runtime, entryScript, ...(nodePath ? { nodePath } : {}) }
}

/** Parses standard npm/npx/pnpm `.cmd` shims into direct `.exe` or `node.exe` targets without a shell. */
export async function parseWindowsShim(
  shim: WindowsFileStamp,
  signal?: AbortSignal,
): Promise<ParsedWindowsShim | undefined> {
  if (shim.info.size > BigInt(SHIM_MAX_BYTES)) return undefined
  let content: string
  try {
    const raw = await readFile(shim.absolute)
    signal?.throwIfAborted()
    if (raw.length > SHIM_MAX_BYTES || raw.includes(0)) return undefined
    content = new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    signal?.throwIfAborted()
    return undefined
  }

  const shimDir = dirname(shim.absolute)
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('::') && !/^@?REM\b/i.test(line))

  // 1. Official npm.cmd / npx.cmd wrapper template
  const npmVarMatch = /^\s*SET\s+"(NPM|NPX)_CLI_JS=(?:%~dp0|%dp0%)[\\/]([^"<>|&^%!]+)"\s*$/im.exec(
    content,
  )
  if (npmVarMatch) {
    const varName = `${npmVarMatch[1]!.toUpperCase()}_CLI_JS`
    if (new RegExp(`^"%NODE_EXE%"\\s+"%${varName}%"\\s+%\\*$`, 'i').test(lines.at(-1) ?? '')) {
      return buildNodeShim(shim, shimDir, npmVarMatch[2]!)
    }
  }

  // Remaining supported wrapper templates must not chain commands or redirect I/O.
  if (/[|<>]|&&/.test(content)) return undefined

  // 2. Native .exe forwarder shim (for example modern pnpm.cmd)
  const exeMatch = /^\s*"(?:%~dp0|%dp0%)[\\/]([^"<>|&^%!]+?\.exe)"\s+%\*\s*$/im.exec(content)
  if (exeMatch) {
    const target = resolveDp0Target(shimDir, exeMatch[1]!)
    const binary = target ? await inspectWindowsFile(target, WINDOWS_EXE_EXT) : undefined
    if (binary) return { kind: 'exe', binary, shim }
  }

  // 3. Standard npm / pnpm Node cmd-shim
  const nodeShimMatch =
    /^\s*(?:"%_prog%"|"(?:%~dp0|%dp0%)[\\/]node\.exe"|node)\s+"(?:%~dp0|%dp0%)[\\/]([^"<>|&^%!]+)"\s+%\*\s*$/im.exec(
      content,
    )
  if (nodeShimMatch) {
    return buildNodeShim(shim, shimDir, nodeShimMatch[1]!, extractStaticNodePath(content))
  }

  return undefined
}

/** Resolves a CLI executable for direct `spawn(..., { shell: false })`, unwrapping supported Windows `.cmd` shims. */
export async function resolveExecutableForSpawn(
  command: string,
  args: readonly string[],
  options: ResolveSpawnOptions = {},
): Promise<ResolvedSpawnTarget> {
  const trimmed = command.trim()
  if (!trimmed || hasControlChars(trimmed)) throw new Error('启动命令无效或包含控制字符')
  if (args.some((arg) => arg.includes('\0'))) throw new Error('启动参数包含无效空字符')

  if ((options.platform ?? process.platform) !== 'win32') {
    return { command: trimmed, args: [...args], via: 'direct' }
  }

  const local = WINDOWS_LOCAL_PATH.test(trimmed)
  if ((!local && /[\\/]/.test(trimmed)) || /[:<>|"?*]/.test(local ? trimmed.slice(2) : trimmed)) {
    throw new Error(`Windows 启动命令格式无效：${trimmed}`)
  }

  const candidates: string[] = []
  if (local) {
    candidates.push(
      ...(WINDOWS_ALLOWED_EXT.test(trimmed)
        ? [trimmed]
        : [`${trimmed}.exe`, `${trimmed}.cmd`, `${trimmed}.bat`]),
    )
  } else {
    const lower = trimmed.toLowerCase()
    if (lower === 'node' || lower === 'node.exe') candidates.push(process.execPath)
    const extensions = WINDOWS_ALLOWED_EXT.test(trimmed) ? [''] : ['.exe', '.cmd', '.bat']
    for (const dir of windowsPathDirectories(options.env ?? process.env)) {
      for (const ext of extensions) candidates.push(join(dir, `${trimmed}${ext}`))
    }
  }

  for (const candidate of candidates) {
    options.signal?.throwIfAborted()
    const stamp = await inspectWindowsFile(candidate, WINDOWS_ALLOWED_EXT)
    if (!stamp) continue
    if (WINDOWS_EXE_EXT.test(stamp.absolute)) {
      return { command: stamp.absolute, args: [...args], via: 'exe' }
    }
    const unwrapped = await parseWindowsShim(stamp, options.signal)
    if (unwrapped?.kind === 'exe') {
      return { command: unwrapped.binary.absolute, args: [...args], via: 'exe' }
    }
    if (unwrapped?.kind === 'node_shim') {
      return {
        command: unwrapped.runtime.absolute,
        args: [unwrapped.entryScript.absolute, ...args],
        ...(unwrapped.nodePath ? { extraNodePath: unwrapped.nodePath } : {}),
        via: 'node_shim',
      }
    }
    throw new Error(
      `不支持直接启动批处理脚本 ${stamp.absolute}，请配置原生可执行文件或受支持的 Node/EXE 包装脚本`,
    )
  }

  throw new Error(`未找到可执行程序：${trimmed}`)
}
