import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { resolveDesktopStoragePaths } from '../src/main/paths.ts'

test('resolveDesktopStoragePaths isolates unpackaged dev userData and shares repo .data by default', () => {
  const repoRoot = resolve(tmpdir(), 'ashore-repo-root')
  const systemUserData = resolve(tmpdir(), 'system-appdata', 'Ashore')

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: false,
      currentUserData: systemUserData,
      repoRoot,
    }),
    {
      userData: resolve(repoRoot, '.cache', 'desktop-dev'),
      dataDir: resolve(repoRoot, '.data'),
    },
  )

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: false,
      currentUserData: systemUserData,
      repoRoot,
      appDataDirEnv: '  .data-alt  ',
    }),
    {
      userData: resolve(repoRoot, '.cache', 'desktop-dev'),
      dataDir: resolve(repoRoot, '.data-alt'),
    },
  )

  const absoluteDataDir = resolve(tmpdir(), 'ashore-custom-data')
  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: false,
      currentUserData: systemUserData,
      repoRoot,
      appDataDirEnv: absoluteDataDir,
    }),
    {
      userData: resolve(repoRoot, '.cache', 'desktop-dev'),
      dataDir: absoluteDataDir,
    },
  )
})

test('resolveDesktopStoragePaths keeps userData/agent for packaged builds and explicit --user-data-dir', () => {
  const repoRoot = resolve(tmpdir(), 'ashore-repo-root')
  const explicitProfile = resolve(tmpdir(), 'explicit-profile')

  assert.deepEqual(
    resolveDesktopStoragePaths({
      isPackaged: false,
      hasCustomUserDataDir: true,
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
