import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const TASKKILL_TIMEOUT_MS = 2_000

/**
 * Attempts to terminate a process and its descendants.
 * Returns true when termination was confirmed/delivered, or false otherwise.
 */
export async function terminateProcessTree(
  pid: number,
  signal: NodeJS.Signals = 'SIGKILL',
): Promise<boolean> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false

  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot?.trim() || 'C:\\Windows'
    return exec(join(systemRoot, 'System32', 'taskkill.exe'), ['/F', '/T', '/PID', String(pid)], {
      env: { SystemRoot: systemRoot },
      windowsHide: true,
      timeout: TASKKILL_TIMEOUT_MS,
    }).then(
      () => true,
      () => false,
    )
  }

  try {
    process.kill(-pid, signal)
    return true
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) return false
  }
  try {
    process.kill(pid, signal)
    return true
  } catch {
    return false
  }
}
