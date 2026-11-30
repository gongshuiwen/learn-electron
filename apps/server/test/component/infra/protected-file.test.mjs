import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { ProtectedFile } from '../../../src/infra/index.ts'

const runExecFile = promisify(execFile)

async function inspectWindowsDirectoryAcl(directory) {
  const script = `$acl = [System.IO.Directory]::GetAccessControl($env:APP_TEST_DIR, 'Access')
$rules = @($acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object {
  [pscustomobject]@{
    sid = $_.IdentityReference.Value
    rights = $_.FileSystemRights.ToString()
    inheritance = $_.InheritanceFlags.ToString()
    type = $_.AccessControlType.ToString()
    inherited = $_.IsInherited
  }
})
[pscustomobject]@{
  protected = $acl.AreAccessRulesProtected
  rules = $rules
} | ConvertTo-Json -Compress`
  const { stdout } = await runExecFile(
    join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, APP_TEST_DIR: directory },
    },
  )
  return JSON.parse(stdout.trim())
}

test(
  'ProtectedFile sets exact owner-only protected DACL on Windows and strips pre-existing explicit ACEs',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'learn-electron-protected-file-'))
    t.after(async () => {
      await rm(root, { recursive: true, force: true })
    })
    const directory = join(root, '凭据 目录')
    await mkdir(directory, { recursive: true })
    const icacls = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe')
    // Grant an extra explicit Everyone read ACE before load() to verify replacement strips it.
    await runExecFile(icacls, [directory, '/grant', '*S-1-1-0:(OI)(CI)R'], { windowsHide: true })

    const file = new ProtectedFile(directory, 'secrets.json', (value) => value)
    const loaded = await file.load(() => ({ version: 1 }))
    assert.deepEqual(loaded, { version: 1 })

    // Second load hits the already-protected fast path without rewriting the DACL.
    assert.deepEqual(await file.load(() => ({ version: 2 })), { version: 1 })

    const { stdout } = await runExecFile(
      join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe'),
      ['/user', '/fo', 'csv', '/nh'],
      { windowsHide: true },
    )
    const sid = /,"(S-1-\d+(?:-\d+)+)"\s*$/m.exec(stdout.trim())?.[1]
    assert.ok(sid)

    const acl = await inspectWindowsDirectoryAcl(directory)
    assert.equal(acl.protected, true)
    assert.deepEqual(acl.rules, [
      {
        sid,
        rights: 'FullControl',
        inheritance: 'ContainerInherit, ObjectInherit',
        type: 'Allow',
        inherited: false,
      },
    ])
    assert.deepEqual(await readdir(directory), ['secrets.json'])
  },
)
