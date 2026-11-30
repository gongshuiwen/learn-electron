import { useCallback, useEffect, useRef, useState } from 'react'

const collapsedStorageKey = 'ashore.sidebar-groups'
const maxSavedCollapsedGroups = 200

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

export function projectGroupId(projectId: string): string {
  return `project:${projectId}`
}

export function useChatSidebar() {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(readCollapsed)
  const hasMounted = useRef(false)
  const historyScroll = useRef(0)
  const projectToFocus = useRef<string | null>(null)

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true
      return
    }
    saveCollapsed(collapsed)
  }, [collapsed])

  const toggleGroup = useCallback((id: string) => {
    setCollapsed((current) => ({ ...current, [id]: !current[id] }))
  }, [])

  const revealProject = useCallback((projectId: string) => {
    const projectKey = projectGroupId(projectId)
    setCollapsed((current) => {
      if (!current.projects && !current[projectKey]) return current
      return {
        ...current,
        projects: false,
        [projectKey]: false,
      }
    })
  }, [])

  const getHistoryScroll = useCallback(() => historyScroll.current, [])

  const saveHistoryScroll = useCallback((top: number) => {
    historyScroll.current = top
  }, [])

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
    collapsed,
    toggleGroup,
    revealProject,
    getHistoryScroll,
    saveHistoryScroll,
    scheduleProjectFocus,
    focusPendingProject,
  }
}

export type ChatSidebarState = ReturnType<typeof useChatSidebar>
