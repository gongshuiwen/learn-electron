import { execFile } from 'node:child_process'
import { join } from 'node:path'

// Stage approved bytes under the target DACL. Replace preserves file metadata.
// Any backup is kept when the replacement outcome is unknown.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$target = $env:APP_EDIT_TARGET
$name = [IO.Path]::Combine([IO.Path]::GetDirectoryName($target), '.learn-electron-edit-' + [guid]::NewGuid())
$draft = $name + '.tmp'
$backup = $name + '.bak'
$owned = $false
$outcome = 'failed'
function Assert-LocalPath {
  for ($part = $target; $part; $part = [IO.Path]::GetDirectoryName($part)) {
    if ([IO.File]::GetAttributes($part) -band [IO.FileAttributes]::ReparsePoint) {
      throw 'Reparse point'
    }
  }
}
try {
  Assert-LocalPath
  $bytes = [Convert]::FromBase64String([Console]::ReadLine())
  $acl = [IO.File]::GetAccessControl($target, 'Access')
  $file = [IO.FileStream]::new($draft, 'CreateNew', 'Write', 'None', 4096, 'None', $acl)
  $owned = $true
  try {
    $file.Write($bytes, 0, $bytes.Length)
    $file.Flush($true)
  } finally {
    $file.Dispose()
  }
  Assert-LocalPath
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

export type ReplaceOutcome = 'applied' | 'conflict' | 'failed' | 'uncertain'

export function replaceWindowsFile(
  path: string,
  baseHash: string,
  bytes: Buffer,
  maxBytes: number,
): Promise<ReplaceOutcome> {
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
  return new Promise((resolve) => {
    const child = execFile(
      join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
      {
        windowsHide: true,
        timeout: 15_000,
        env: {
          SystemRoot: systemRoot,
          APP_EDIT_TARGET: path,
          APP_EDIT_HASH: baseHash,
          APP_EDIT_LIMIT: String(maxBytes),
        },
      },
      (error, stdout) => {
        const result = stdout.trim()
        if (error?.code === 'ENOENT') resolve('failed')
        else if (!error && (result === 'applied' || result === 'conflict' || result === 'failed'))
          resolve(result)
        else resolve('uncertain')
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(bytes.toString('base64') + '\n')
  })
}
