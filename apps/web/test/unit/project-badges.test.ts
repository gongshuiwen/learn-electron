import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  clearLegacyProjectBadge,
  computeAutoProjectHue,
  computeSmartProjectBadges,
  normalizeProjectAbbr,
  readProjectBadgeOverrides,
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
    const projects = [
      { id: 'p6', name: '设计草稿' },
      { id: 'p5', name: '设计规范' },
      { id: 'p4', name: 'AshoreWeb' },
      { id: 'p3', name: 'athena-icon-design' },
      { id: 'p2', name: 'learn-electron-prototypes' },
      { id: 'p1', name: 'learn-electron' },
    ]
    const badges = computeSmartProjectBadges(projects)
    expect(badges.get('p1')?.abbr).toBe('LE')
    expect(badges.get('p2')?.abbr).toBe('LP')
    expect(badges.get('p3')?.abbr).toBe('AI')
    expect(badges.get('p4')?.abbr).toBe('AW')
    expect(badges.get('p5')?.abbr).toBe('设')
    expect(badges.get('p6')?.abbr).toBe('设计')

    const expanded = computeSmartProjectBadges([{ id: 'p7', name: 'learn-electron' }, ...projects])
    for (const project of projects) expect(expanded.get(project.id)).toEqual(badges.get(project.id))
    expect(expanded.get('p7')?.abbr).not.toBe('LE')

    const overridden = computeSmartProjectBadges([
      { id: 'p2', name: 'learn-electron-prototypes', shortName: 'LE', color: 'rust' },
      { id: 'p1', name: 'learn-electron' },
    ])
    expect(overridden.get('p2')).toEqual({ abbr: 'LE', hue: 'rust' })
    expect(overridden.get('p1')?.abbr).not.toBe('LE')
    expect(overridden.get('p1')?.hue).toBe(computeAutoProjectHue('p1'))
  })

  test('reads legacy badge overrides and clears fields after they are saved', () => {
    const storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)

    storage.setItem(
      'ashore.project-badges.v1',
      JSON.stringify({
        p1: { abbr: 'e1', hue: 'moss' },
        p2: { abbr: '  ' },
      }),
    )
    expect(readProjectBadgeOverrides()).toEqual({
      p1: { abbr: 'E1', hue: 'moss' },
    })
    clearLegacyProjectBadge('p1', { shortName: null })
    expect(readProjectBadgeOverrides()).toEqual({ p1: { hue: 'moss' } })
    clearLegacyProjectBadge('p1', { color: 'moss' })
    expect(storage.getItem('ashore.project-badges.v1')).toBeNull()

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
