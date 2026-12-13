import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { resolveDesktopStoragePaths } from '../src/main/paths.ts'

test('resolveDesktopStoragePaths isolates unpackaged dev userData and default dataDir outside repoRoot', () => {
  const repoRoot = resolve(tmpdir(), 'ashore-repo-root')
  const appData = resolve(tmpdir(), 'system-appdata')
  const systemUserData = join(appData, 'Ashore')
  const devUserData = resolve(appData, 'ashore-dev')

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: false,
      appData,
      currentUserData: systemUserData,
      repoRoot,
    }),
    {
      userData: devUserData,
      dataDir: join(devUserData, 'agent'),
    },
  )

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: false,
      appData,
      currentUserData: systemUserData,
      repoRoot,
      appDataDirEnv: '  .data-alt  ',
    }),
    {
      userData: devUserData,
      dataDir: resolve(repoRoot, '.data-alt'),
    },
  )

  const absoluteDataDir = resolve(tmpdir(), 'ashore-custom-data')
  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: false,
      appData,
      currentUserData: systemUserData,
      repoRoot,
      appDataDirEnv: absoluteDataDir,
    }),
    {
      userData: devUserData,
      dataDir: absoluteDataDir,
    },
  )
})

test('resolveDesktopStoragePaths keeps userData/agent for packaged builds and explicit --user-data-dir', () => {
  const repoRoot = resolve(tmpdir(), 'ashore-repo-root')
  const appData = resolve(tmpdir(), 'system-appdata')
  const explicitProfile = resolve(tmpdir(), 'explicit-profile')

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: true,
      appData,
      currentUserData: explicitProfile,
      repoRoot,
      appDataDirEnv: '.data',
    }),
    {
      userData: undefined,
      dataDir: join(explicitProfile, 'agent'),
    },
  )

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: true,
      hasCustomUserDataDir: false,
      appData,
      currentUserData: explicitProfile,
      repoRoot,
      appDataDirEnv: '.data',
    }),
    {
      userData: undefined,
      dataDir: join(explicitProfile, 'agent'),
    },
  )
})
