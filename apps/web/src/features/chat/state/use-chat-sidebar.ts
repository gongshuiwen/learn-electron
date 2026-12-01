import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project } from '@/api'
import {
  normalizeProjectAbbr,
  readProjectBadgeOverrides,
  saveProjectBadgeOverrides,
  type ProjectBadgeHue,
  type ProjectBadgeOverride,
} from './project-badges'

const collapsedStorageKey = 'ashore.sidebar-groups'
const scopeStorageKey = 'ashore.sidebar-scope'
const maxSavedCollapsedGroups = 200

export type ProjectScopeId = `project:${string}`
export type SidebarScope = 'all' | 'general' | 'pinned' | ProjectScopeId
export type SidebarRunStatus = 'running' | 'waiting_approval'

export function projectGroupId(projectId: string): ProjectScopeId {
  return `project:${projectId}`
}

export function projectIdFromScope(scope: SidebarScope): string | null {
  return scope.startsWith('project:') ? scope.slice('project:'.length) : null
}

export function resolveSidebarScope(
  scope: SidebarScope,
  options: { hasProjects: boolean; projectIds: ReadonlySet<string> },
): SidebarScope {
  if (!options.hasProjects) {
    return scope === 'pinned' ? 'pinned' : 'all'
  }
  if (scope === 'all' || scope === 'general') return scope
  const projectId = projectIdFromScope(scope)
  if (projectId && options.projectIds.has(projectId)) return scope
  return 'all'
}

export function deriveSidebarContext(
  chat: {
    projects: readonly Project[]
    createProject?: unknown
    selectedId: string | null
    waitingApproval: boolean
    active: boolean
    sending: boolean
  },
  scope: SidebarScope,
): {
  hasProjects: boolean
  activeScope: SidebarScope
  activeProjectId: string | null
  activeProject: Project | undefined
  runStatus: SidebarRunStatus | undefined
} {
  const hasProjects = Boolean(chat.createProject || chat.projects.length)
  const projectIds = new Set(chat.projects.map((project) => project.id))
  const activeScope = resolveSidebarScope(scope, { hasProjects, projectIds })
  const activeProjectId = projectIdFromScope(activeScope)
  const activeProject = activeProjectId
    ? chat.projects.find((project) => project.id === activeProjectId)
    : undefined
  const runStatus: SidebarRunStatus | undefined = chat.selectedId
    ? chat.waitingApproval
      ? 'waiting_approval'
      : chat.active || chat.sending
        ? 'running'
        : undefined
    : undefined
  return { hasProjects, activeScope, activeProjectId, activeProject, runStatus }
}

function readScope(): SidebarScope {
  try {
    const raw = localStorage.getItem(scopeStorageKey)
    if (raw === 'all' || raw === 'general' || raw === 'pinned') return raw
    if (raw && raw.startsWith('project:') && raw.length > 'project:'.length && raw.length <= 160) {
      return raw as ProjectScopeId
    }
  } catch {
    // Storage is optional for this preference.
  }
  return 'all'
}

function saveScope(scope: SidebarScope): void {
  try {
    if (scope === 'all') localStorage.removeItem(scopeStorageKey)
    else localStorage.setItem(scopeStorageKey, scope)
  } catch {
    // Storage is optional for this preference.
  }
}

function readCollapsed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(collapsedStorageKey)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return {}
    const restored: Record<string, boolean> = {}
    for (const entry of parsed.slice(0, maxSavedCollapsedGroups)) {
      if (typeof entry === 'string' && entry.length > 0 && entry.length <= 160) {
        restored[entry] = true
      }
    }
    return restored
  } catch {
    return {}
  }
}

function saveCollapsed(state: Record<string, boolean>): void {
  try {
    const keys = Object.entries(state)
      .filter(([, value]) => value)
      .map(([key]) => key)
      .slice(0, maxSavedCollapsedGroups)
    if (keys.length) localStorage.setItem(collapsedStorageKey, JSON.stringify(keys))
    else localStorage.removeItem(collapsedStorageKey)
  } catch {
    // Storage is optional for this preference.
  }
}

export function useChatSidebar() {
  const [scope, setScopeState] = useState<SidebarScope>(readScope)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(readCollapsed)
  const [badgeOverrides, setBadgeOverrides] =
    useState<Record<string, ProjectBadgeOverride>>(readProjectBadgeOverrides)
  const hasMountedCollapsed = useRef(false)
  const hasMountedScope = useRef(false)
  const hasMountedBadges = useRef(false)
  const historyScroll = useRef(new Map<string, number>())
  const projectToFocus = useRef<string | null>(null)

  useEffect(() => {
    if (!hasMountedCollapsed.current) {
      hasMountedCollapsed.current = true
      return
    }
    saveCollapsed(collapsed)
  }, [collapsed])

  useEffect(() => {
    if (!hasMountedScope.current) {
      hasMountedScope.current = true
      return
    }
    saveScope(scope)
  }, [scope])

  useEffect(() => {
    if (!hasMountedBadges.current) {
      hasMountedBadges.current = true
      return
    }
    saveProjectBadgeOverrides(badgeOverrides)
  }, [badgeOverrides])

  const setScope = useCallback((next: SidebarScope) => {
    setScopeState(next)
  }, [])

  const toggleGroup = useCallback((id: string) => {
    setCollapsed((current) => ({ ...current, [id]: !current[id] }))
  }, [])

  const revealProject = useCallback((projectId: string) => {
    setScopeState(projectGroupId(projectId))
  }, [])

  const setProjectBadge = useCallback(
    (projectId: string, patch: { abbr?: string; hue?: ProjectBadgeHue }) => {
      setBadgeOverrides((current) => {
        const prev = current[projectId] ?? {}
        const nextAbbr =
          patch.abbr !== undefined ? normalizeProjectAbbr(patch.abbr) : (prev.abbr ?? '')
        const nextHue = patch.hue !== undefined ? patch.hue : prev.hue
        if (!nextAbbr && !nextHue) {
          const rest = { ...current }
          delete rest[projectId]
          return rest
        }
        return {
          ...current,
          [projectId]: {
            ...(nextAbbr ? { abbr: nextAbbr } : {}),
            ...(nextHue ? { hue: nextHue } : {}),
          },
        }
      })
    },
    [],
  )

  const resetProjectBadge = useCallback((projectId: string) => {
    setBadgeOverrides((current) => {
      if (!(projectId in current)) return current
      const rest = { ...current }
      delete rest[projectId]
      return rest
    })
  }, [])

  const getHistoryScroll = useCallback(
    (key: string = scope) => historyScroll.current.get(key) ?? 0,
    [scope],
  )

  const saveHistoryScroll = useCallback(
    (top: number, key: string = scope) => {
      historyScroll.current.set(key, top)
    },
    [scope],
  )

  const scheduleProjectFocus = useCallback((id: string) => {
    projectToFocus.current = id
  }, [])

  const focusPendingProject = useCallback((container: HTMLElement | null) => {
    const id = projectToFocus.current
    if (!id || !container) return
    const target = container.querySelector<HTMLButtonElement>(
      `[data-project-focus="${CSS.escape(id)}"]`,
    )
    if (target) {
      target.focus()
      projectToFocus.current = null
    }
  }, [])

  return {
    scope,
    setScope,
    collapsed,
    toggleGroup,
    revealProject,
    badgeOverrides,
    setProjectBadge,
    resetProjectBadge,
    getHistoryScroll,
    saveHistoryScroll,
    scheduleProjectFocus,
    focusPendingProject,
  }
}

export type ChatSidebarState = ReturnType<typeof useChatSidebar>
