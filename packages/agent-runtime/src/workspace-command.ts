import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { lstat, realpath } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { RESULT_BYTES, sameEntry, workspaceDirectory, WorkspaceError } from './workspace.ts'

const LOCAL_PATH = /^[a-z]:[\\/]/i
const EXE = /\.exe$/i
const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
const exec = promisify(execFile)

function programDirectories(): string[] {
  return (process.env.Path ?? '')
    .split(delimiter)
    .map((path) => path.trim().replace(/^"(.+)"$/, '$1'))
    .filter((path) => LOCAL_PATH.test(path))
}

async function executable(path: string) {
  try {
    const absolute = await realpath(path)
    if (!LOCAL_PATH.test(absolute) || !EXE.test(absolute)) return
    const info = await lstat(absolute, { bigint: true })
    if (info.isFile()) return { absolute, info }
  } catch {
    // Lookup failures are reported without exposing raw filesystem errors.
  }
}

async function resolveProgram(program: string, signal: AbortSignal) {
  const local = LOCAL_PATH.test(program)
  const name = EXE.test(program) ? program : program + '.exe'
  if (
    (!local && /[\\/]/.test(program)) ||
    /[:<>|"?*]/.test(local ? program.slice(2) : program) ||
    Array.from(program).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    (local && !EXE.test(program))
  )
    throw new WorkspaceError('请输入本机 .exe 程序名或绝对路径')
  const paths = local
    ? [program]
    : name.toLowerCase() === 'node.exe'
      ? [process.execPath]
      : programDirectories().map((directory) => join(directory, name))
  for (const path of paths) {
    signal.throwIfAborted()
    const entry = await executable(path)
    if (entry) return entry
  }
  throw new WorkspaceError('未找到本机 .exe 程序')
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
  const { absolute, info: programInfo } = await resolveProgram(program, signal)
  if (absolute.length > 4096) throw new WorkspaceError('程序路径过长')
  const preview = { program: absolute, args: [...args] }
  if (Buffer.byteLength(JSON.stringify({ ...preview, cwd })) > RESULT_BYTES)
    throw new WorkspaceError('命令预览超过 16 KiB 上限，请缩短参数')
  return { root, cwd, directoryInfo, programInfo, preview }
}

async function stopTree(pid: number): Promise<boolean> {
  return exec(join(systemRoot, 'System32', 'taskkill.exe'), ['/F', '/T', '/PID', String(pid)], {
    env: { SystemRoot: systemRoot },
    windowsHide: true,
    timeout: 2000,
  }).then(
    () => true,
    () => false,
  )
}

function collectOutput() {
  const stdout: Buffer[] = []
  const stderr: Buffer[] = []
  let remaining = RESULT_BYTES
  let truncated = false
  function append(output: Buffer[], chunk: Buffer) {
    if (remaining) output.push(chunk.subarray(0, remaining))
    if (chunk.length > remaining) truncated = true
    remaining = Math.max(0, remaining - chunk.length)
  }
  return {
    stdout: (chunk: Buffer) => append(stdout, chunk),
    stderr: (chunk: Buffer) => append(stderr, chunk),
    result: () => ({
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
      truncated,
    }),
  }
}

export async function runWorkspaceCommand(
  candidate: Awaited<ReturnType<typeof prepareWorkspaceCommand>>,
  signal: AbortSignal,
  timeoutMs = 60_000,
) {
  signal.throwIfAborted()
  const { root, cwd, directoryInfo, programInfo, preview } = candidate
  const current = await workspaceDirectory(root, cwd, signal)
  const program = await executable(preview.program)
  signal.throwIfAborted()
  if (
    !sameEntry(directoryInfo, current.info) ||
    !program ||
    program.absolute !== preview.program ||
    !sameEntry(programInfo, program.info) ||
    programInfo.size !== program.info.size ||
    programInfo.mtimeNs !== program.info.mtimeNs ||
    programInfo.ctimeNs !== program.info.ctimeNs
  )
    throw new WorkspaceError('程序或工作目录已变化，请重新审批')

  const child = spawn(preview.program, preview.args, {
    cwd: current.absolute,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      SystemRoot: systemRoot,
      Path: programDirectories().join(delimiter),
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
    },
  })
  const output = collectOutput()
  child.stdout.on('data', output.stdout)
  child.stderr.on('data', output.stderr)
  const closed = once(child, 'close').then(
    ([code]) => code as number | null,
    () => 'spawn_failed' as const,
  )
  const stopSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
  let onStop: () => void
  const stopping = new Promise<'cancelled' | 'timed_out'>((resolve) => {
    onStop = () => resolve(signal.aborted ? 'cancelled' : 'timed_out')
    stopSignal.addEventListener('abort', onStop, { once: true })
    if (stopSignal.aborted) onStop()
  })
  let outcome: number | null | 'spawn_failed' | 'cancelled' | 'timed_out' | 'uncertain'
  try {
    outcome = await Promise.race([closed, stopping])
    if (outcome === 'cancelled' || outcome === 'timed_out') {
      const stoppingTree =
        child.pid && child.exitCode === null && child.signalCode === null
          ? stopTree(child.pid)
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
