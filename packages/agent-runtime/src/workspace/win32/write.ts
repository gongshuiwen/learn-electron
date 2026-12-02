import { ASSERT_LOCAL_PATH, runWindowsFileAction } from './powershell.ts'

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
$name = [IO.Path]::Combine([IO.Path]::GetDirectoryName($target), '.ashore-edit-' + [guid]::NewGuid())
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
$ancestor = if ($env:APP_WRITE_ANCESTOR) { $env:APP_WRITE_ANCESTOR } else { $parent }
$draft = [IO.Path]::Combine($parent, '.ashore-create-' + [guid]::NewGuid() + '.tmp')
$owned = $false
$outcome = 'failed'
${FILE_HELPERS}
function Ensure-WorkspaceDirectories($baseDir, $targetDir) {
  Assert-LocalPath $baseDir
  $baseNorm = $baseDir.TrimEnd('\\')
  $targetNorm = $targetDir.TrimEnd('\\')
  if ([String]::Equals($baseNorm, $targetNorm, [StringComparison]::OrdinalIgnoreCase)) { return }
  $prefix = $baseNorm + '\\'
  if (-not $targetNorm.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw [IO.InvalidDataException]::new('Parent outside ancestor')
  }
  $current = $baseNorm
  foreach ($part in $targetNorm.Substring($prefix.Length).Split('\\')) {
    if (-not $part) { continue }
    $current = [IO.Path]::Combine($current, $part)
    if ([IO.Directory]::Exists($current)) {
      $attrs = [IO.File]::GetAttributes($current)
      if (($attrs -band [IO.FileAttributes]::ReparsePoint) -or -not ($attrs -band [IO.FileAttributes]::Directory)) {
        throw [IO.InvalidDataException]::new('Invalid parent directory')
      }
    } elseif ([IO.File]::Exists($current)) {
      throw [IO.InvalidDataException]::new('Parent path is a file')
    } else {
      [void][IO.Directory]::CreateDirectory($current)
    }
  }
}
try {
  Ensure-WorkspaceDirectories $ancestor $parent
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

export function createWindowsFile(path: string, bytes: Buffer, ancestor?: string) {
  return runWindowsFileAction(CREATE_SCRIPT, path, {
    bytes,
    ...(ancestor ? { env: { APP_WRITE_ANCESTOR: ancestor } } : {}),
  })
}
