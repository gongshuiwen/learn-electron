import { afterEach, expect, test, vi } from 'vitest'
import {
  fullScreenShortcutLabel,
  isNewConversationShortcut,
  newConversationShortcutLabel,
} from '@/lib'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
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
  expect(webPlatform.appVersion).toMatch(/^\d+\.\d+\.\d+/)
  await webPlatform.openExternalUrl('https://chatgpt.com/settings/usage')
  await expect(webPlatform.openExternalUrl('https://evil.example')).rejects.toThrow(
    /不允许的 ChatGPT 地址/,
  )
  expect(opened).toEqual([['https://chatgpt.com/settings/usage', '_blank', 'noopener,noreferrer']])
})

test('new conversation and fullscreen shortcuts adapt cleanly between Desktop and Web', () => {
  const makeEvent = (overrides: Partial<KeyboardEvent>): KeyboardEvent =>
    ({
      key: '',
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      isComposing: false,
      defaultPrevented: false,
      ...overrides,
    }) as KeyboardEvent

  expect(newConversationShortcutLabel(true)).toBe('Ctrl+N')
  expect(newConversationShortcutLabel(false)).toBe('Ctrl+Shift+O')
  expect(fullScreenShortcutLabel('win32')).toBe('F11')
  expect(fullScreenShortcutLabel('linux')).toBe('F11')
  expect(fullScreenShortcutLabel('darwin')).toBe('⌃⌘F')

  expect(isNewConversationShortcut(makeEvent({ ctrlKey: true, key: 'n' }), true)).toBe(true)
  expect(isNewConversationShortcut(makeEvent({ ctrlKey: true, key: 'n' }), false)).toBe(false)
  expect(
    isNewConversationShortcut(makeEvent({ ctrlKey: true, shiftKey: true, key: 'O' }), false),
  ).toBe(true)
  expect(
    isNewConversationShortcut(makeEvent({ ctrlKey: true, shiftKey: true, key: 'O' }), true),
  ).toBe(false)
})

test('web platform omits desktop-only native window theme bridge', async () => {
  const { webPlatform } = await import('@/platform/web')
  expect(webPlatform.kind).toBe('web')
  expect(webPlatform.syncWindowTheme).toBeUndefined()
})
