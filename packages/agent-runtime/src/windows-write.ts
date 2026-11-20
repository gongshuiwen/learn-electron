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

const FILE_HELPERS = `
${ASSERT_LOCAL_PATH}
function Write-Draft($file, $bytes) {
  try {
    $file.Write($bytes, 0, $bytes.Length)
    $file.Flush($true)
  } finally {
    $file.Dispose()
  }
}
`

// Stage approved bytes under the target DACL. Replace preserves file metadata.
// Any backup is kept when the replacement outcome is unknown.
const REPLACE_SCRIPT = `
$ErrorActionPreference = 'Stop'
$target = $env:APP_WRITE_TARGET
$name = [IO.Path]::Combine([IO.Path]::GetDirectoryName($target), '.learn-electron-edit-' + [guid]::NewGuid())
$draft = $name + '.tmp'
$backup = $name + '.bak'
$owned = $false
$outcome = 'failed'
${FILE_HELPERS}
try {
  Assert-LocalPath $target
  $bytes = [Convert]::FromBase64String([Console]::ReadLine())
  $acl = [IO.File]::GetAccessControl($target, 'Access')
  $file = [IO.FileStream]::new($draft, 'CreateNew', 'Write', 'None', 4096, 'None', $acl)
  $owned = $true
  Write-Draft $file $bytes
  Assert-LocalPath $target
  $original = [IO.File]::Open($target, 'Open', 'Read', 'Read, Delete')
  try {
    $sameContent = $false
    if ($original.Length -le [int]$env:APP_EDIT_LIMIT) {
      $hash = [Security.Cryptography.SHA256]::Create()
      try {
        $actual = [BitConverter]::ToString($hash.ComputeHash($original)).Replace('-', '')
      } finally {
        $hash.Dispose()
      }
      $sameContent = $actual -eq $env:APP_EDIT_HASH
    }
    if ($sameContent) {
      $outcome = 'uncertain'
      [IO.File]::Replace($draft, $target, $backup, $false)
      $outcome = 'applied'
    } else {
      $outcome = 'conflict'
    }
  } finally {
    $original.Dispose()
  }
} catch {
  # Replace can fail after renaming the original. Keep the backup in that case.
} finally {
  if ($owned -and $outcome -ne 'uncertain') { try { [IO.File]::Delete($draft) } catch {} }
  if ($outcome -eq 'applied') { try { [IO.File]::Delete($backup) } catch {} }
}
[Console]::WriteLine($outcome)
`

const CREATE_SCRIPT = `
$ErrorActionPreference = 'Stop'
$target = $env:APP_WRITE_TARGET
$parent = [IO.Path]::GetDirectoryName($target)
$draft = [IO.Path]::Combine($parent, '.learn-electron-create-' + [guid]::NewGuid() + '.tmp')
$owned = $false
$outcome = 'failed'
${FILE_HELPERS}
try {
  Assert-LocalPath $parent
  $bytes = [Convert]::FromBase64String([Console]::ReadLine())
  $file = [IO.File]::Open($draft, 'CreateNew', 'Write', 'None')
  $owned = $true
  Write-Draft $file $bytes
  Assert-LocalPath $parent
  try {
    [IO.File]::Move($draft, $target)
    $outcome = 'applied'
  } catch {
    # ERROR_FILE_EXISTS / ERROR_ALREADY_EXISTS
    $code = $_.Exception.GetBaseException().HResult -band 0xffff
    if ($code -in 80, 183) { $outcome = 'conflict' }
  }
} catch {
  # An invalid parent or failure preparing the draft is an access error.
} finally {
  if ($owned -and $outcome -ne 'applied') {
    try {
      Assert-LocalPath $parent
      [IO.File]::Delete($draft)
    } catch {}
  }
}
[Console]::WriteLine($outcome)
`

export type FileWriteOutcome = 'applied' | 'conflict' | 'failed' | 'uncertain'

interface FileScriptOptions {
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
): Promise<FileWriteOutcome> {
  try {
    const result = await runWindowsFileScript(script, path, options)
    if (result === 'applied' || result === 'conflict' || result === 'failed') return result
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'failed'
  }
  return 'uncertain'
}

export function replaceWindowsFile(
  path: string,
  baseHash: string,
  bytes: Buffer,
  maxBytes: number,
) {
  return runWindowsFileAction(REPLACE_SCRIPT, path, {
    bytes,
    env: { APP_EDIT_HASH: baseHash, APP_EDIT_LIMIT: String(maxBytes) },
  })
}

export function createWindowsFile(path: string, bytes: Buffer) {
  return runWindowsFileAction(CREATE_SCRIPT, path, { bytes })
}
