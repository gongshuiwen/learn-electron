import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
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

function resolveSddlTrustee(trustee: string, currentSid: string): string | undefined {
  if (trustee.startsWith('S-1-')) return trustee
  if (trustee === 'LA' && currentSid.endsWith('-500')) return currentSid
  if (trustee === 'LG' && currentSid.endsWith('-501')) return currentSid
  return SDDL_SID_ALIASES[trustee]
}

async function readWindowsDaclSddl(directory: string): Promise<string> {
  const aclFile = join(directory, `${randomUUID()}.acl`)
  try {
    await runExecFile(windowsSystemTool('icacls.exe'), [directory, '/save', aclFile], {
      windowsHide: true,
      timeout: 15_000,
    })
    const text = (await readFile(aclFile, 'utf16le')).replace(/^\uFEFF/, '')
    const line = text
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith('D:'))
    return line ?? ''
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

async function restrictWindowsDirectory(directory: string): Promise<void> {
  const sid = await getCurrentWindowsUserSid()
  const current = await readWindowsDaclSddl(directory)
  const singleAce = /^D:P(?:AI)?\(A;OICI;FA;;;([^()]+)\)$/.exec(current)
  if (singleAce?.[1] && resolveSddlTrustee(singleAce[1], sid) === sid) return

  // Parse non-inherited explicit ACE trustees so a single icacls call can remove every foreign ACE.
  const foreignSids = new Set<string>()
  let fallback = false
  for (const match of current.matchAll(/\(([^()]+)\)/g)) {
    const parts = match[1]?.split(';')
    if (!parts || parts.length < 6) {
      fallback = true
      break
    }
    const type = parts[0] ?? ''
    const flags = parts[1] ?? ''
    const trustee = parts[5] ?? ''
    if (flags.includes('ID')) continue
    const resolved = resolveSddlTrustee(trustee, sid)
    if (!resolved || (resolved === sid && type !== 'A')) {
      fallback = true
      break
    }
    if (resolved !== sid) foreignSids.add(resolved)
  }

  if (fallback) {
    await restrictWindowsDirectoryWithPowerShell(directory)
    return
  }

  const args = [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`]
  for (const foreign of foreignSids) args.push('/remove', `*${foreign}`)
  await runExecFile(windowsSystemTool('icacls.exe'), args, {
    windowsHide: true,
    timeout: 15_000,
  })
}

/** Owner-only directory and atomic replacement, under the server's data-directory lease. */
export class ProtectedFile<T> {
  private readonly path: string
  constructor(
    private readonly directory: string,
    name: string,
    private readonly decode: (value: unknown) => T,
    private readonly label = '受保护文件',
  ) {
    this.path = join(directory, name)
  }

  async load(initial: () => T): Promise<T> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    if (process.platform === 'win32') await restrictWindowsDirectory(this.directory)
    else await chmod(this.directory, 0o700)
    try {
      return this.decode(JSON.parse(await readFile(this.path, 'utf8')))
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
        throw new Error(`${this.label}文件无法读取或版本不受支持，请检查格式和访问权限`, {
          cause: error,
        })
      const state = initial()
      await this.save(state)
      return state
    }
  }

  async save(state: T): Promise<void> {
    const temporary = join(this.directory, `${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
      await rename(temporary, this.path)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw new Error(`无法保存${this.label}，请检查磁盘和访问权限`, { cause: error })
    }
  }
}
