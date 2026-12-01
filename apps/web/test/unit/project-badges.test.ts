import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Project } from '@/api'
import {
  computeSmartProjectBadges,
  normalizeProjectAbbr,
  readProjectBadgeOverrides,
  saveProjectBadgeOverrides,
} from '@/features/chat/state/project-badges'
import { resolveSidebarScope } from '@/features/chat/state/use-chat-sidebar'

function createMemoryStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('project badges', () => {
  test('normalizes custom abbreviations to 1-2 uppercase characters without control chars', () => {
    expect(normalizeProjectAbbr(' le ')).toBe('LE')
    expect(normalizeProjectAbbr('abc')).toBe('AB')
    expect(normalizeProjectAbbr('a\u0007b')).toBe('AB')
    expect(normalizeProjectAbbr('笔记项目')).toBe('笔记')
    expect(normalizeProjectAbbr('   ')).toBe('')
  })

  test('generates collision-free abbreviations and respects manual overrides', () => {
    const projects: Project[] = [
      { id: 'p1', name: 'learn-electron' },
      { id: 'p2', name: 'learn-electron-prototypes' },
      { id: 'p3', name: 'athena-icon-design' },
      { id: 'p4', name: 'AshoreWeb' },
      { id: 'p5', name: '设计规范' },
      { id: 'p6', name: '设计草稿' },
    ]
    const badges = computeSmartProjectBadges(projects)
    expect(badges.get('p1')).toEqual({ abbr: 'LE', hue: 'pine', customized: false })
    expect(badges.get('p2')).toEqual({ abbr: 'LP', hue: 'slate', customized: false })
    expect(badges.get('p3')).toEqual({ abbr: 'AI', hue: 'ochre', customized: false })
    expect(badges.get('p4')).toEqual({ abbr: 'AW', hue: 'plum', customized: false })
    expect(badges.get('p5')?.abbr).toBe('设')
    expect(badges.get('p6')?.abbr).toBe('设计')

    const overridden = computeSmartProjectBadges(projects.slice(0, 2), {
      p2: { abbr: 'le', hue: 'rust' },
    })
    expect(overridden.get('p2')).toEqual({ abbr: 'LE', hue: 'rust', customized: true })
    expect(overridden.get('p1')?.abbr).not.toBe('LE')
  })

  test('persists valid badge overrides and ignores corrupted localStorage payloads', () => {
    const storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)

    saveProjectBadgeOverrides({
      p1: { abbr: 'e1', hue: 'moss' },
      p2: { abbr: '  ' },
    })
    expect(readProjectBadgeOverrides()).toEqual({
      p1: { abbr: 'E1', hue: 'moss' },
    })

    storage.setItem(
      'ashore.project-badges.v1',
      JSON.stringify({
        p1: { abbr: 'ok', hue: 'invalid-hue' },
        p2: 'bad-entry',
      }),
    )
    expect(readProjectBadgeOverrides()).toEqual({
      p1: { abbr: 'OK' },
    })

    storage.setItem('ashore.project-badges.v1', '{broken-json')
    expect(readProjectBadgeOverrides()).toEqual({})

    saveProjectBadgeOverrides({})
    expect(storage.getItem('ashore.project-badges.v1')).toBeNull()
  })
})

describe('resolveSidebarScope', () => {
  test('normalizes scopes across Web and Desktop project modes', () => {
    const emptyIds = new Set<string>()
    expect(resolveSidebarScope('all', { hasProjects: false, projectIds: emptyIds })).toBe('all')
    expect(resolveSidebarScope('pinned', { hasProjects: false, projectIds: emptyIds })).toBe(
      'pinned',
    )
    expect(resolveSidebarScope('general', { hasProjects: false, projectIds: emptyIds })).toBe('all')
    expect(resolveSidebarScope('project:p1', { hasProjects: false, projectIds: emptyIds })).toBe(
      'all',
    )

    const ids = new Set(['p1'])
    expect(resolveSidebarScope('general', { hasProjects: true, projectIds: ids })).toBe('general')
    expect(resolveSidebarScope('project:p1', { hasProjects: true, projectIds: ids })).toBe(
      'project:p1',
    )
    expect(resolveSidebarScope('project:missing', { hasProjects: true, projectIds: ids })).toBe(
      'all',
    )
    expect(resolveSidebarScope('pinned', { hasProjects: true, projectIds: ids })).toBe('all')
  })
})
