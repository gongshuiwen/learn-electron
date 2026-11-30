import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { ProtectedFile } from '../../../src/infra/index.ts'
import { renameWithRetry } from '../../../src/infra/protected-file.ts'
import {
  extractDaclSddl,
  isWindowsFileAclRestricted,
  planWindowsDirectoryAcl,
} from '../../../src/infra/windows-acl.ts'

const runExecFile = promisify(execFile)

async function inspectWindowsAcls(directory, filePath) {
  const script = `function Read-Acl([System.Security.AccessControl.FileSystemSecurity]$acl) {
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
  }
}
[pscustomobject]@{
  directory = Read-Acl ([System.IO.Directory]::GetAccessControl($env:APP_TEST_DIR, 'Access'))
  file = Read-Acl ([System.IO.File]::GetAccessControl($env:APP_TEST_FILE, 'Access'))
} | ConvertTo-Json -Depth 5 -Compress`
  const { stdout } = await runExecFile(
    join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, APP_TEST_DIR: directory, APP_TEST_FILE: filePath },
    },
  )
  return JSON.parse(stdout.trim())
}

test('planWindowsDirectoryAcl and isWindowsFileAclRestricted handle SACL, foreign ACEs and unsafe fallbacks', () => {
  const adminSid = 'S-1-5-21-100-200-300-500'
  const userSid = 'S-1-5-21-100-200-300-1001'

  assert.equal(
    extractDaclSddl('\uFEFF凭据 目录\r\nD:PAI(A;OICI;FA;;;LA)S:AI(ML;;NW;;;ME)\r\n'),
    'D:PAI(A;OICI;FA;;;LA)',
  )
  assert.deepEqual(
    planWindowsDirectoryAcl('dir\r\nD:PAI(A;OICI;FA;;;LA)S:AI(ML;;NW;;;ME)\r\n', adminSid),
    { action: 'noop' },
  )
  assert.deepEqual(
    planWindowsDirectoryAcl(
      `dir\r\nD:AI(A;OICIID;FA;;;SY)(A;OICI;FA;;;${userSid})(A;OICI;FR;;;WD)(A;OICI;FR;;;S-1-5-21-100-200-300-1002)\r\n`,
      userSid,
    ),
    { action: 'icacls', foreignSids: ['S-1-1-0', 'S-1-5-21-100-200-300-1002'] },
  )

  // Missing/empty/malformed DACLs, unknown aliases, conditional ACEs and current-user Deny rules must fall back.
  for (const unsafe of [
    'dir\r\n',
    'dir\r\nD:NO_ACCESS_CONTROL\r\n',
    'dir\r\nD:P\r\n',
    `dir\r\nD:PAI(A;OICI;FA;;;${userSid})(A;OICI;FR;;;ZZ)\r\n`,
    `dir\r\nD:PAI(D;OICI;FA;;;${userSid})(A;OICI;FA;;;${userSid})\r\n`,
    `dir\r\nD:PAI(XA;OICI;FA;;;${userSid};(@USER.x == 1))\r\n`,
  ]) {
    assert.deepEqual(planWindowsDirectoryAcl(unsafe, userSid), { action: 'fallback' })
  }

  assert.equal(
    isWindowsFileAclRestricted('secrets.json\r\nD:AI(A;ID;FA;;;LA)S:AI(ML;;NW;;;ME)\r\n', adminSid),
    true,
  )
  assert.equal(
    isWindowsFileAclRestricted(`secrets.json\r\nD:P(A;;FA;;;${userSid})\r\n`, userSid),
    true,
  )
  assert.equal(
    isWindowsFileAclRestricted(
      `secrets.json\r\nD:AI(A;;FR;;;WD)(A;ID;FA;;;${userSid})\r\n`,
      userSid,
    ),
    false,
  )
  assert.equal(isWindowsFileAclRestricted('secrets.json\r\n', userSid), false)
})

test('renameWithRetry retries transient Windows lock errors and fails fast on non-retryable errors', async () => {
  const transient = [
    Object.assign(new Error('busy'), { code: 'EBUSY' }),
    Object.assign(new Error('perm'), { code: 'EPERM' }),
  ]
  let attempts = 0
  await renameWithRetry('a.tmp', 'a.json', {
    retryable: true,
    delaysMs: [0, 0, 0],
    renameFile: async () => {
      const next = transient[attempts++]
      if (next) throw next
    },
  })
  assert.equal(attempts, 3)

  let nonRetryableAttempts = 0
  await assert.rejects(
    renameWithRetry('a.tmp', 'a.json', {
      retryable: true,
      delaysMs: [0, 0],
      renameFile: async () => {
        nonRetryableAttempts++
        throw Object.assign(new Error('cross-device'), { code: 'EXDEV' })
      },
    }),
    { code: 'EXDEV' },
  )
  assert.equal(nonRetryableAttempts, 1)

  let exhaustedAttempts = 0
  await assert.rejects(
    renameWithRetry('a.tmp', 'a.json', {
      retryable: true,
      delaysMs: [0, 0],
      renameFile: async () => {
        exhaustedAttempts++
        throw Object.assign(new Error('still locked'), { code: 'EACCES' })
      },
    }),
    { code: 'EACCES' },
  )
  assert.equal(exhaustedAttempts, 3)
})

test(
  'ProtectedFile sets exact owner-only protected DACL on Windows and resets tampered existing file ACLs',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'ashore-protected-file-'))
    t.after(async () => {
      await rm(root, { recursive: true, force: true })
    })
    const directory = join(root, '凭据 目录')
    const filePath = join(directory, 'secrets.json')
    await mkdir(directory, { recursive: true })
    const icacls = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe')
    const { stdout } = await runExecFile(
      join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe'),
      ['/user', '/fo', 'csv', '/nh'],
      { windowsHide: true },
    )
    const sid = /,"(S-1-\d+(?:-\d+)+)"\s*$/m.exec(stdout.trim())?.[1]
    assert.ok(sid)

    // Grant an extra explicit Everyone read ACE before load() to verify directory replacement strips it.
    await runExecFile(icacls, [directory, '/grant', '*S-1-1-0:(OI)(CI)R'], { windowsHide: true })

    const file = new ProtectedFile(directory, 'secrets.json', (value) => value)
    const loaded = await file.load(() => ({ version: 1 }))
    assert.deepEqual(loaded, { version: 1 })

    // Tamper with the existing credential file directly (disable inheritance + grant Everyone read).
    await runExecFile(
      icacls,
      [filePath, '/inheritance:r', '/grant:r', `*${sid}:F`, '/grant', '*S-1-1-0:R'],
      { windowsHide: true },
    )

    // Reloading must keep the directory protected AND reset the tampered file back to owner-only inheritance.
    assert.deepEqual(await file.load(() => ({ version: 2 })), { version: 1 })

    // A subsequent load hits both directory and file fast paths cleanly, and save() replaces atomically.
    assert.deepEqual(await file.load(() => ({ version: 2 })), { version: 1 })
    await file.save({ version: 3 })
    assert.deepEqual(await file.load(() => ({ version: 4 })), { version: 3 })

    const acls = await inspectWindowsAcls(directory, filePath)
    assert.equal(acls.directory.protected, true)
    assert.deepEqual(acls.directory.rules, [
      {
        sid,
        rights: 'FullControl',
        inheritance: 'ContainerInherit, ObjectInherit',
        type: 'Allow',
        inherited: false,
      },
    ])
    assert.equal(acls.file.protected, false)
    assert.deepEqual(acls.file.rules, [
      {
        sid,
        rights: 'FullControl',
        inheritance: 'None',
        type: 'Allow',
        inherited: true,
      },
    ])
    assert.deepEqual(await readdir(directory), ['secrets.json'])
  },
)

test(
  'ProtectedFile tightens pre-existing directory and file permissions on POSIX',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'ashore-protected-file-'))
    t.after(async () => {
      await rm(root, { recursive: true, force: true })
    })
    const directory = join(root, 'credentials')
    const filePath = join(directory, 'secrets.json')
    await mkdir(directory, { recursive: true, mode: 0o755 })
    await writeFile(filePath, JSON.stringify({ version: 1 }), { mode: 0o644 })
    await chmod(directory, 0o755)
    await chmod(filePath, 0o644)

    const file = new ProtectedFile(directory, 'secrets.json', (value) => value)
    assert.deepEqual(await file.load(() => ({ version: 2 })), { version: 1 })
    assert.equal((await stat(directory)).mode & 0o777, 0o700)
    assert.equal((await stat(filePath)).mode & 0o777, 0o600)
  },
)
