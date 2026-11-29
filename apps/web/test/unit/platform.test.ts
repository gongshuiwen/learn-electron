import { afterEach, expect, test, vi } from 'vitest'
import { supportsWindowsMica } from '@learn-electron/native-bridge'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

test('supportsWindowsMica enables Mica only on Windows 11 22H2 and later', () => {
  expect(supportsWindowsMica('win32', '10.0.19045')).toBe(false)
  expect(supportsWindowsMica('win32', '10.0.22000')).toBe(false)
  expect(supportsWindowsMica('win32', '10.0.22621')).toBe(true)
  expect(supportsWindowsMica('win32', '10.0.26100')).toBe(true)
  expect(supportsWindowsMica('darwin', '15.0.0')).toBe(false)
  expect(supportsWindowsMica('linux', '6.8.0')).toBe(false)
  expect(supportsWindowsMica('win32', 'invalid')).toBe(false)
})

test('web external URL opening rejects forbidden destinations and preserves window options', async () => {
  const opened: unknown[][] = []
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    open: (...args: unknown[]) => {
      opened.push(args)
    },
  })
  const { webPlatform } = await import('@/platform/web')
  await webPlatform.openExternalUrl('https://chatgpt.com/settings/usage')
  await expect(webPlatform.openExternalUrl('https://evil.example')).rejects.toThrow(
    /不允许的 ChatGPT 地址/,
  )
  expect(opened).toEqual([['https://chatgpt.com/settings/usage', '_blank', 'noopener,noreferrer']])
})
