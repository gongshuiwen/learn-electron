import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const executeFile = promisify(execFile)

export const ASSERT_LOCAL_PATH = `
function Assert-LocalPath($path) {
  for ($part = $path; $part; $part = [IO.Path]::GetDirectoryName($part)) {
    if ([IO.File]::GetAttributes($part) -band [IO.FileAttributes]::ReparsePoint) {
      throw [IO.InvalidDataException]::new('Reparse point')
    }
  }
}
`

export interface FileScriptOptions {
  bytes?: Buffer
  env?: Record<string, string>
  signal?: AbortSignal
}

export function runWindowsFileScript(
  script: string,
  path: string,
  { bytes, env, signal }: FileScriptOptions,
): Promise<string> {
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
  const execution = executeFile(
    join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
      signal,
      env: {
        SystemRoot: systemRoot,
        APP_WRITE_TARGET: path,
        ...env,
      },
    },
  )
  execution.child?.stdin?.on('error', () => {})
  execution.child?.stdin?.end(bytes && bytes.toString('base64') + '\n')
  return execution.then(({ stdout }) => stdout.trim())
}

export async function runWindowsFileAction(
  script: string,
  path: string,
  options: Omit<FileScriptOptions, 'signal'>,
): Promise<'applied' | 'conflict' | 'failed' | 'uncertain'> {
  try {
    const result = await runWindowsFileScript(script, path, options)
    if (result === 'applied' || result === 'conflict' || result === 'failed') return result
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'failed'
  }
  return 'uncertain'
}
