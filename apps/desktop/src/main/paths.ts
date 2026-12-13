import { join, resolve } from 'node:path'

const DEV_USER_DATA_DIR_NAME = 'ashore-dev'

export interface DesktopStoragePaths {
  readonly userData: string | undefined
  readonly dataDir: string
}

export function resolveDesktopStoragePaths(options: {
  isPackaged: boolean
  hasCustomUserDataDir: boolean
  appData: string
  currentUserData: string
  repoRoot: string
  appDataDirEnv?: string | undefined
}): DesktopStoragePaths {
  if (!options.isPackaged && !options.hasCustomUserDataDir) {
    const devUserData = resolve(options.appData, DEV_USER_DATA_DIR_NAME)
    const customDataDir = options.appDataDirEnv?.trim()
    return {
      userData: devUserData,
      dataDir: customDataDir
        ? resolve(options.repoRoot, customDataDir)
        : join(devUserData, 'agent'),
    }
  }
  return {
    userData: undefined,
    dataDir: join(options.currentUserData, 'agent'),
  }
}
