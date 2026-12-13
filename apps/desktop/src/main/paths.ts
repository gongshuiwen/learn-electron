import { join, resolve } from 'node:path'

export interface DesktopStoragePaths {
  readonly userData: string | undefined
  readonly dataDir: string
}

export function resolveDesktopStoragePaths(options: {
  isPackaged: boolean
  hasCustomUserDataDir: boolean
  currentUserData: string
  repoRoot: string
  appDataDirEnv?: string | undefined
}): DesktopStoragePaths {
  if (!options.isPackaged && !options.hasCustomUserDataDir) {
    return {
      userData: resolve(options.repoRoot, '.cache', 'desktop-dev'),
      dataDir: resolve(options.repoRoot, options.appDataDirEnv?.trim() || '.data'),
    }
  }
  return {
    userData: undefined,
    dataDir: join(options.currentUserData, 'agent'),
  }
}
