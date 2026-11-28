import { useCallback, useRef, useState } from 'react'

export function projectGroupId(projectId: string): string {
  return `project:${projectId}`
}

export function useChatSidebar() {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const historyScroll = useRef(0)
  const projectToFocus = useRef<string | null>(null)

  const toggleGroup = useCallback((id: string) => {
    setCollapsed((current) => ({ ...current, [id]: !current[id] }))
  }, [])

  const revealProject = useCallback((projectId: string) => {
    setCollapsed((current) => ({
      ...current,
      projects: false,
      [projectGroupId(projectId)]: false,
    }))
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
