import { spawn } from 'node:child_process'
import { once } from 'node:events'
import type { BigIntStats } from 'node:fs'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { delimiter, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { ToolCommand, ToolCommandVia } from '../contracts/index.ts'
import { buildIsolatedEnv, terminateProcessTree } from '../process/index.ts'
import { RESULT_BYTES, sameEntry, workspaceDirectory, WorkspaceError } from './guard.ts'

const LOCAL_PATH = /^[a-z]:[\\/]/i
const EXE_EXT = /\.exe$/i
const SCRIPT_EXT = /\.(?:cmd|bat)$/i
const ALLOWED_EXT = /\.(?:exe|cmd|bat)$/i
const NODE_SCRIPT_EXT = /\.(?:js|cjs|mjs)$/i
const CMD_UNSAFE_CHARS = /[&|<>^%!"\r\n\0]/
const SHIM_MAX_BYTES = 16 * 1024
const DEFAULT_TIMEOUT_MS = 120_000
const MAX_TIMEOUT_MS = 600_000
const HEAD_CAPTURE_BYTES = 4 * 1024
const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'

interface FileStamp {
  absolute: string
  info: BigIntStats
}

type ResolvedExecution =
  | { kind: 'exe'; binary: FileStamp; shim?: FileStamp }
  | {
      kind: 'node_shim'
      shim: FileStamp
      runtime: FileStamp
      entryScript: FileStamp
      nodePath?: string
    }
  | { kind: 'cmd_script'; script: FileStamp }

function programDirectories(): string[] {
  return (process.env.Path ?? '')
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^"(.+)"$/, '$1'))
    .filter((entry) => LOCAL_PATH.test(entry))
}

export function buildCommandEnv(extraNodePath?: string): Record<string, string> {
  return buildIsolatedEnv({
    baseEnv: process.env,
    platform: 'win32',
    includeProxyAndCerts: false,
    extraEnv: {
      Path: programDirectories().join(delimiter),
      ...(extraNodePath ? { NODE_PATH: extraNodePath } : {}),
    },
  })
}

async function inspectLocalFile(path: string, extPattern?: RegExp): Promise<FileStamp | undefined> {
  try {
    const absolute = await realpath(path)
    if (!LOCAL_PATH.test(absolute) || (extPattern && !extPattern.test(absolute))) return undefined
    const info = await lstat(absolute, { bigint: true })
    if (info.isFile()) return { absolute, info }
  } catch {
    // Lookup failures are reported without exposing raw filesystem errors.
  }
  return undefined
}

function sameFileStamp(left: FileStamp, right: FileStamp | undefined): boolean {
  return Boolean(
    right &&
    right.absolute === left.absolute &&
    sameEntry(left.info, right.info) &&
    left.info.size === right.info.size &&
    left.info.mtimeNs === right.info.mtimeNs &&
    left.info.ctimeNs === right.info.ctimeNs,
  )
}

function resolveDp0Target(shimDir: string, relativeTarget: string): string | undefined {
  const cleaned = relativeTarget.replace(/^[/\\]+/, '')
  if (!cleaned || /[\0\r\n"<>|&^%!]/.test(cleaned)) return undefined
  const resolved = resolve(shimDir, cleaned)
  return LOCAL_PATH.test(resolved) ? resolved : undefined
}

async function isNodeEntryFile(path: string): Promise<FileStamp | undefined> {
  const stamp = await inspectLocalFile(path)
  if (!stamp) return undefined
  if (NODE_SCRIPT_EXT.test(stamp.absolute)) return stamp
  try {
    if (/^#!.*\bnode\b/i.test((await readFile(stamp.absolute, 'utf8')).slice(0, 128))) return stamp
  } catch {
    // Unreadable shebang target falls back to non-shim execution.
  }
  return undefined
}

function extractStaticNodePath(content: string): string | undefined {
  const match = /@?SET\s+"NODE_PATH=([^"\r\n%]+)"/i.exec(content)
  const segments = match?.[1]
    ?.split(';')
    .map((item) => item.trim())
    .filter((item) => LOCAL_PATH.test(item))
  return segments?.length ? segments.join(';') : undefined
}

async function buildNodeShim(
  shim: FileStamp,
  shimDir: string,
  relativeTarget: string,
  nodePath?: string,
): Promise<ResolvedExecution | undefined> {
  const target = resolveDp0Target(shimDir, relativeTarget)
  const entryScript = target ? await isNodeEntryFile(target) : undefined
  if (!entryScript) return undefined
  const runtime =
    (await inspectLocalFile(join(shimDir, 'node.exe'), EXE_EXT)) ??
    (await inspectLocalFile(process.execPath, EXE_EXT))
  if (!runtime) return undefined
  return { kind: 'node_shim', shim, runtime, entryScript, ...(nodePath ? { nodePath } : {}) }
}

async function tryParseShim(
  shim: FileStamp,
  signal: AbortSignal,
): Promise<ResolvedExecution | undefined> {
  if (shim.info.size > BigInt(SHIM_MAX_BYTES)) return undefined
  let content: string
  try {
    const raw = await readFile(shim.absolute)
    signal.throwIfAborted()
    if (raw.length > SHIM_MAX_BYTES || raw.includes(0)) return undefined
    content = new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    signal.throwIfAborted()
    return undefined
  }

  const shimDir = dirname(shim.absolute)
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('::') && !/^@?REM\b/i.test(line))

  // 1. Official npm.cmd / npx.cmd template
  const npmVarMatch = /^\s*SET\s+"(NPM|NPX)_CLI_JS=(?:%~dp0|%dp0%)[\\/]([^"<>|&^%!]+)"\s*$/im.exec(
    content,
  )
  if (npmVarMatch) {
    const varName = npmVarMatch[1]!.toUpperCase() + '_CLI_JS'
    if (new RegExp(`^"%NODE_EXE%"\\s+"%${varName}%"\\s+%\\*$`, 'i').test(lines.at(-1) ?? '')) {
      return buildNodeShim(shim, shimDir, npmVarMatch[2]!)
    }
  }

  // Remaining templates must not contain shell chaining or redirection operators.
  if (/[|<>]|&&/.test(content)) return undefined

  // 2. Native .exe forwarder shim (e.g. modern pnpm.cmd)
  const exeMatch = /^\s*"(?:%~dp0|%dp0%)[\\/]([^"<>|&^%!]+?\.exe)"\s+%\*\s*$/im.exec(content)
  if (exeMatch) {
    const target = resolveDp0Target(shimDir, exeMatch[1]!)
    const binary = target ? await inspectLocalFile(target, EXE_EXT) : undefined
    if (binary) return { kind: 'exe', binary, shim }
  }

  // 3. Standard Node cmd-shim / pnpm node_modules/.bin shim
  const nodeShimMatch =
    /^\s*(?:"%_prog%"|"(?:%~dp0|%dp0%)[\\/]node\.exe"|node)\s+"(?:%~dp0|%dp0%)[\\/]([^"<>|&^%!]+)"\s+%\*\s*$/im.exec(
      content,
    )
  if (nodeShimMatch) {
    return buildNodeShim(shim, shimDir, nodeShimMatch[1]!, extractStaticNodePath(content))
  }

  return undefined
}

async function resolveProgram(program: string, signal: AbortSignal): Promise<ResolvedExecution> {
  const local = LOCAL_PATH.test(program)
  if (
    (!local && /[\\/]/.test(program)) ||
    /[:<>|"?*]/.test(local ? program.slice(2) : program) ||
    Array.from(program).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    (local && !ALLOWED_EXT.test(program))
  )
    throw new WorkspaceError('请输入本机 .exe、.cmd 或 .bat 程序名或绝对路径')

  const candidates: string[] = []
  if (local) {
    candidates.push(program)
  } else {
    const lower = program.toLowerCase()
    if (lower === 'node' || lower === 'node.exe') candidates.push(process.execPath)
    const extensions = ALLOWED_EXT.test(program) ? [''] : ['.exe', '.cmd', '.bat']
    for (const dir of programDirectories()) {
      for (const ext of extensions) candidates.push(join(dir, program + ext))
    }
  }

  for (const path of candidates) {
    signal.throwIfAborted()
    const entry = await inspectLocalFile(path, ALLOWED_EXT)
    if (!entry) continue
    if (EXE_EXT.test(entry.absolute)) return { kind: 'exe', binary: entry }
    return (await tryParseShim(entry, signal)) ?? { kind: 'cmd_script', script: entry }
  }
  throw new WorkspaceError('未找到本机可执行程序（.exe / .cmd / .bat）')
}

function assertSafeCmdArg(value: string, label: string): void {
  if (CMD_UNSAFE_CHARS.test(value))
    throw new WorkspaceError(`${label}包含批处理脚本禁止使用的元字符（& | < > ^ % ! " 或换行）`)
  if (/\s/.test(value) && value.endsWith('\\'))
    throw new WorkspaceError(`${label}不能同时包含空白并以反斜杠结尾`)
}

function buildCmdInvocation(scriptPath: string, args: readonly string[]): string[] {
  assertSafeCmdArg(scriptPath, '批处理脚本路径')
  const parts = [scriptPath, ...args].map((value, index) => {
    if (index > 0) assertSafeCmdArg(value, '批处理脚本参数')
    return !value || /\s/.test(value) ? `"${value}"` : value
  })
  return ['/d', '/s', '/c', `"${parts.join(' ')}"`]
}

export async function prepareWorkspaceCommand(
  root: string,
  cwd: string,
  program: string,
  args: string[],
  signal: AbortSignal,
) {
  if (process.platform !== 'win32') throw new WorkspaceError('当前平台仅支持读取工作区')
  if (args.some((arg) => arg.includes('\0'))) throw new WorkspaceError('命令参数包含无效字符')
  const { info: directoryInfo } = await workspaceDirectory(root, cwd, signal)
  const execution = await resolveProgram(program, signal)
  const displayProgram =
    execution.kind === 'exe'
      ? execution.binary.absolute
      : execution.kind === 'node_shim'
        ? execution.shim.absolute
        : execution.script.absolute
  if (displayProgram.length > 4096) throw new WorkspaceError('程序路径过长')
  if (execution.kind === 'cmd_script') buildCmdInvocation(execution.script.absolute, args)
  const via: ToolCommandVia = execution.kind
  const preview: ToolCommand = { program: displayProgram, args: [...args], via }
  if (Buffer.byteLength(JSON.stringify({ ...preview, cwd })) > RESULT_BYTES)
    throw new WorkspaceError('命令预览超过 16 KiB 上限，请缩短参数')
  return { root, cwd, directoryInfo, execution, preview }
}

function decodeHeadUtf8(buffer: Buffer, maxBytes: number): string {
  return maxBytes > 0 && buffer.length
    ? new TextDecoder().decode(buffer.subarray(0, maxBytes), { stream: true })
    : ''
}

function decodeTailUtf8(buffer: Buffer, maxBytes: number): string {
  if (maxBytes <= 0 || !buffer.length) return ''
  let start = Math.max(0, buffer.length - maxBytes)
  // Skip orphaned UTF-8 continuation bytes (10xxxxxx) at the left boundary.
  while (start < buffer.length && (buffer[start]! & 0xc0) === 0x80) start++
  return new TextDecoder().decode(buffer.subarray(start)).replace(/^\uFFFD+/, '')
}

class HeadTailStream {
  private readonly head: Buffer[] = []
  private headBytes = 0
  private readonly tail: Buffer[] = []
  private tailBytes = 0
  totalBytes = 0

  append(chunk: Buffer): void {
    if (!chunk.length) return
    this.totalBytes += chunk.length
    if (this.headBytes < HEAD_CAPTURE_BYTES) {
      const need = Math.min(chunk.length, HEAD_CAPTURE_BYTES - this.headBytes)
      this.head.push(chunk.subarray(0, need))
      this.headBytes += need
    }
    this.tail.push(chunk)
    this.tailBytes += chunk.length
    while (this.tailBytes > RESULT_BYTES) {
      const first = this.tail[0]!
      const excess = this.tailBytes - RESULT_BYTES
      if (first.length <= excess) {
        this.tail.shift()
        this.tailBytes -= first.length
      } else {
        this.tail[0] = first.subarray(excess)
        this.tailBytes = RESULT_BYTES
      }
    }
  }

  render(budgetBytes: number): { text: string; truncated: boolean } {
    if (!this.totalBytes || budgetBytes <= 0) return { text: '', truncated: this.totalBytes > 0 }
    const tailBuf = Buffer.concat(this.tail)
    if (this.totalBytes <= budgetBytes) {
      return { text: tailBuf.toString('utf8'), truncated: false }
    }
    const marker = `\n... [已省略中间输出，总计 ${this.totalBytes} 字节] ...\n`
    const markerBytes = Buffer.byteLength(marker, 'utf8')
    if (budgetBytes <= markerBytes + 32) {
      return { text: decodeTailUtf8(tailBuf, budgetBytes), truncated: true }
    }
    const headBuf = Buffer.concat(this.head)
    const contentBudget = budgetBytes - markerBytes
    const headBudget = Math.min(Math.floor(contentBudget * 0.25), headBuf.length)
    const tailBudget = contentBudget - headBudget
    return {
      text: decodeHeadUtf8(headBuf, headBudget) + marker + decodeTailUtf8(tailBuf, tailBudget),
      truncated: true,
    }
  }
}

function collectOutput() {
  const stdout = new HeadTailStream()
  const stderr = new HeadTailStream()
  return {
    stdout: (chunk: Buffer) => stdout.append(chunk),
    stderr: (chunk: Buffer) => stderr.append(chunk),
    result() {
      const total = stdout.totalBytes + stderr.totalBytes
      if (total <= RESULT_BYTES) {
        return {
          stdout: stdout.render(RESULT_BYTES).text,
          stderr: stderr.render(RESULT_BYTES).text,
          truncated: false,
        }
      }
      const stderrBudget = !stderr.totalBytes
        ? 0
        : !stdout.totalBytes
          ? RESULT_BYTES
          : Math.min(
              stderr.totalBytes,
              Math.max(Math.floor(RESULT_BYTES * 0.4), RESULT_BYTES - stdout.totalBytes),
            )
      const renderedOut = stdout.render(RESULT_BYTES - stderrBudget)
      const renderedErr = stderr.render(stderrBudget)
      return { stdout: renderedOut.text, stderr: renderedErr.text, truncated: true }
    },
  }
}

function executionStamps(execution: ResolvedExecution): Array<[FileStamp, RegExp?]> {
  if (execution.kind === 'exe') {
    return execution.shim
      ? [
          [execution.binary, EXE_EXT],
          [execution.shim, SCRIPT_EXT],
        ]
      : [[execution.binary, EXE_EXT]]
  }
  if (execution.kind === 'node_shim') {
    return [[execution.shim, SCRIPT_EXT], [execution.runtime, EXE_EXT], [execution.entryScript]]
  }
  return [[execution.script, SCRIPT_EXT]]
}

async function verifyExecutionUnchanged(execution: ResolvedExecution): Promise<void> {
  const checks = executionStamps(execution)
  const current = await Promise.all(
    checks.map(([stamp, ext]) => inspectLocalFile(stamp.absolute, ext)),
  )
  if (checks.some(([stamp], index) => !sameFileStamp(stamp, current[index]))) {
    throw new WorkspaceError('程序或工作目录已变化，请重新审批')
  }
}

const LIVE_TAIL_MAX_CHARS = 2048
const LIVE_TAIL_MAX_LINES = 12
const LIVE_TAIL_THROTTLE_MS = 180

function createLiveTailEmitter(onOutput: (tail: string) => void) {
  let buffer = ''
  let lastSent = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastEmitAt = 0

  const renderTail = (): string => {
    const lines = buffer.replace(/\r\n/gu, '\n').split('\n')
    const trimmed = lines.slice(-LIVE_TAIL_MAX_LINES).join('\n').trimEnd()
    return trimmed.length > LIVE_TAIL_MAX_CHARS ? trimmed.slice(-LIVE_TAIL_MAX_CHARS) : trimmed
  }

  const flush = () => {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    const next = renderTail()
    if (!next || next === lastSent) return
    lastSent = next
    lastEmitAt = Date.now()
    onOutput(next)
  }

  return {
    push(chunk: Buffer) {
      buffer += chunk.toString('utf8')
      if (buffer.length > LIVE_TAIL_MAX_CHARS * 4) {
        buffer = buffer.slice(-LIVE_TAIL_MAX_CHARS * 2)
      }
      const elapsed = Date.now() - lastEmitAt
      if (elapsed >= LIVE_TAIL_THROTTLE_MS) {
        flush()
      } else if (!timer) {
        timer = setTimeout(flush, LIVE_TAIL_THROTTLE_MS - elapsed)
        timer.unref()
      }
    },
    stop() {
      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }
    },
  }
}

export async function runWorkspaceCommand(
  candidate: Awaited<ReturnType<typeof prepareWorkspaceCommand>>,
  signal: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onOutput?: (tail: string) => void,
) {
  signal.throwIfAborted()
  const boundedTimeout = Math.min(MAX_TIMEOUT_MS, Math.max(1, timeoutMs))
  const { root, cwd, directoryInfo, execution, preview } = candidate
  const current = await workspaceDirectory(root, cwd, signal)
  await verifyExecutionUnchanged(execution)
  signal.throwIfAborted()
  if (!sameEntry(directoryInfo, current.info))
    throw new WorkspaceError('程序或工作目录已变化，请重新审批')

  let spawnProgram: string
  let spawnArgs: string[]
  let verbatim = false
  let extraNodePath: string | undefined

  if (execution.kind === 'exe') {
    spawnProgram = execution.binary.absolute
    spawnArgs = preview.args
  } else if (execution.kind === 'node_shim') {
    spawnProgram = execution.runtime.absolute
    spawnArgs = [execution.entryScript.absolute, ...preview.args]
    extraNodePath = execution.nodePath
  } else {
    spawnProgram = join(systemRoot, 'System32', 'cmd.exe')
    spawnArgs = buildCmdInvocation(execution.script.absolute, preview.args)
    verbatim = true
  }

  const child = spawn(spawnProgram, spawnArgs, {
    cwd: current.absolute,
    shell: false,
    windowsHide: true,
    ...(verbatim ? { windowsVerbatimArguments: true } : {}),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: buildCommandEnv(extraNodePath),
  })
  const output = collectOutput()
  const tailEmitter = onOutput ? createLiveTailEmitter(onOutput) : undefined
  child.stdout.on('data', (chunk: Buffer) => {
    output.stdout(chunk)
    tailEmitter?.push(chunk)
  })
  child.stderr.on('data', (chunk: Buffer) => {
    output.stderr(chunk)
    tailEmitter?.push(chunk)
  })
  const closed = once(child, 'close').then(
    ([code]) => code as number | null,
    () => 'spawn_failed' as const,
  )
  const stopSignal = AbortSignal.any([signal, AbortSignal.timeout(boundedTimeout)])
  let onStop: () => void
  const stopping = new Promise<'cancelled' | 'timed_out'>((resolveStop) => {
    onStop = () => resolveStop(signal.aborted ? 'cancelled' : 'timed_out')
    stopSignal.addEventListener('abort', onStop, { once: true })
    if (stopSignal.aborted) onStop()
  })
  let outcome: number | null | 'spawn_failed' | 'cancelled' | 'timed_out' | 'uncertain'
  try {
    outcome = await Promise.race([closed, stopping])
    if (outcome === 'cancelled' || outcome === 'timed_out') {
      const stoppingTree =
        child.pid && child.exitCode === null && child.signalCode === null
          ? terminateProcessTree(child.pid)
          : false
      const confirmed = await Promise.race([
        Promise.all([stoppingTree, closed]).then(([stopped]) => stopped),
        delay(2500, false, { ref: false }),
      ])
      if (!confirmed) {
        child.stdout.destroy()
        child.stderr.destroy()
        child.unref()
        outcome = 'uncertain'
      }
    }
  } finally {
    tailEmitter?.stop()
    stopSignal.removeEventListener('abort', onStop!)
  }
  const summary =
    typeof outcome === 'number'
      ? '退出码 ' + outcome
      : {
          spawn_failed: '无法启动命令',
          cancelled: '命令已停止',
          timed_out: '命令执行超时',
          uncertain: '命令结果待核对',
        }[outcome ?? 'cancelled']
  const status =
    outcome === 0
      ? 'completed'
      : typeof outcome === 'number' || outcome === 'spawn_failed'
        ? 'failed'
        : 'interrupted'
  return { status, summary, ...output.result() } as const
}
