import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const runExecFile = promisify(execFile)
let currentUserSidPromise: Promise<string> | undefined

const SDDL_SID_ALIASES: Record<string, string> = {
  AN: 'S-1-5-7',
  AU: 'S-1-5-11',
  BA: 'S-1-5-32-544',
  BG: 'S-1-5-32-546',
  BO: 'S-1-5-32-551',
  BU: 'S-1-5-32-545',
  CG: 'S-1-3-1',
  CO: 'S-1-3-0',
  IU: 'S-1-5-4',
  LS: 'S-1-5-19',
  NS: 'S-1-5-20',
  NU: 'S-1-5-2',
  OW: 'S-1-3-4',
  PS: 'S-1-5-10',
  PU: 'S-1-5-32-547',
  RC: 'S-1-5-12',
  RD: 'S-1-5-32-555',
  SY: 'S-1-5-18',
  WD: 'S-1-1-0',
}

export type DirectoryAclPlan =
  | { action: 'noop' }
  | { action: 'icacls'; foreignSids: string[] }
  | { action: 'fallback' }

function windowsSystemTool(...segments: string[]): string {
  return join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...segments)
}

function getCurrentWindowsUserSid(): Promise<string> {
  currentUserSidPromise ??= (async () => {
    const { stdout } = await runExecFile(
      windowsSystemTool('whoami.exe'),
      ['/user', '/fo', 'csv', '/nh'],
      { windowsHide: true, timeout: 15_000 },
    )
    const match = /,"(S-1-\d+(?:-\d+)+)"\s*$/m.exec(stdout.trim())
    if (!match?.[1]) throw new Error('无法解析当前 Windows 用户 SID')
    return match[1]
  })().catch((error: unknown) => {
    currentUserSidPromise = undefined
    throw error
  })
  return currentUserSidPromise
}

export function resolveSddlTrustee(trustee: string, currentSid: string): string | undefined {
  if (trustee.startsWith('S-1-')) return trustee
  if (trustee === 'LA' && currentSid.endsWith('-500')) return currentSid
  if (trustee === 'LG' && currentSid.endsWith('-501')) return currentSid
  return SDDL_SID_ALIASES[trustee]
}

export function extractDaclSddl(saveOutput: string): string {
  const line = saveOutput
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => /^(?:O:|G:|D:)/.test(entry) && entry.includes('D:'))
  if (!line) return ''
  return line.slice(line.indexOf('D:')).replace(/S:.*$/, '')
}

export function planWindowsDirectoryAcl(saveOutput: string, currentSid: string): DirectoryAclPlan {
  const dacl = extractDaclSddl(saveOutput)
  // Require a well-formed non-empty DACL with flat ACE tuples; empty/malformed/conditional DACLs fall back.
  if (!/^D:[A-Z]*(?:\([^()]+\))+$/.test(dacl)) return { action: 'fallback' }

  const singleAce = /^D:P(?:AI)?\(A;OICI;FA;;;([^()]+)\)$/.exec(dacl)
  if (singleAce?.[1] && resolveSddlTrustee(singleAce[1], currentSid) === currentSid) {
    return { action: 'noop' }
  }

  // Parse non-inherited explicit ACE trustees so a single icacls call can remove every foreign ACE.
  const foreignSids = new Set<string>()
  for (const match of dacl.matchAll(/\(([^()]+)\)/g)) {
    const parts = match[1]?.split(';')
    if (!parts || parts.length !== 6) return { action: 'fallback' }
    const [type, flags, , , , trustee] = parts
    if (!type || flags === undefined || !trustee) return { action: 'fallback' }
    if (flags.includes('ID')) continue
    const resolved = resolveSddlTrustee(trustee, currentSid)
    if (!resolved || (resolved === currentSid && type !== 'A')) return { action: 'fallback' }
    if (resolved !== currentSid) foreignSids.add(resolved)
  }

  return { action: 'icacls', foreignSids: [...foreignSids] }
}

export function isWindowsFileAclRestricted(saveOutput: string, currentSid: string): boolean {
  const dacl = extractDaclSddl(saveOutput)
  // Either purely inherited from our already-restricted parent directory, or explicitly protected owner-only.
  const match = /^D:(?:(?:AI)?\(A;ID;FA;;;([^()]+)\)|P(?:AI)?\(A;;FA;;;([^()]+)\))$/.exec(dacl)
  const trustee = match?.[1] ?? match?.[2]
  return Boolean(trustee && resolveSddlTrustee(trustee, currentSid) === currentSid)
}

async function readWindowsDaclSaveOutput(target: string): Promise<string> {
  // Store the temporary ACL metadata outside the credential directory so an abrupt kill leaves no stray files there.
  const aclFile = join(tmpdir(), `protected-file-acl-${randomUUID()}.acl`)
  try {
    await runExecFile(windowsSystemTool('icacls.exe'), [target, '/save', aclFile], {
      windowsHide: true,
      timeout: 15_000,
    })
    return await readFile(aclFile, 'utf16le')
  } finally {
    await unlink(aclFile).catch(() => {})
  }
}

async function restrictWindowsDirectoryWithPowerShell(directory: string): Promise<void> {
  const script = `$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [System.Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
[System.IO.Directory]::SetAccessControl($env:APP_CREDENTIAL_DIRECTORY, $acl)`
  await runExecFile(
    windowsSystemTool('WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, APP_CREDENTIAL_DIRECTORY: directory },
    },
  )
}

export async function restrictWindowsDirectory(directory: string): Promise<void> {
  const [sid, saveOutput] = await Promise.all([
    getCurrentWindowsUserSid(),
    readWindowsDaclSaveOutput(directory),
  ])
  const plan = planWindowsDirectoryAcl(saveOutput, sid)
  if (plan.action === 'noop') return
  if (plan.action === 'fallback') {
    await restrictWindowsDirectoryWithPowerShell(directory)
    return
  }

  const args = [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`]
  for (const foreign of plan.foreignSids) args.push('/remove', `*${foreign}`)
  await runExecFile(windowsSystemTool('icacls.exe'), args, {
    windowsHide: true,
    timeout: 15_000,
  })
}

export async function restrictWindowsFile(filePath: string): Promise<void> {
  const [sid, saveOutput] = await Promise.all([
    getCurrentWindowsUserSid(),
    readWindowsDaclSaveOutput(filePath),
  ])
  if (isWindowsFileAclRestricted(saveOutput, sid)) return

  // Parent directory is already restricted to owner-only; /reset strips any explicit file ACEs and re-inherits it.
  await runExecFile(windowsSystemTool('icacls.exe'), [filePath, '/reset'], {
    windowsHide: true,
    timeout: 15_000,
  })
}
