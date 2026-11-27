import { useCallback, useRef, useState, type RefObject } from 'react'

export function projectGroupId(projectId: string): string {
  return `project:${projectId}`
}

export function useChatSidebar(searchButtonRef: RefObject<HTMLButtonElement | null>) {
  const [query, setQuery] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const historyScroll = useRef({ normal: 0, filtered: 0 })
  const previousFilter = useRef('')
  const projectToFocus = useRef<string | null>(null)
  const searching = query !== null
  const filter = query?.trim().toLocaleLowerCase() ?? ''
  const filtering = Boolean(filter)

  const changeQuery = useCallback((next: string | null) => {
    const nextFilter = next?.trim().toLocaleLowerCase() ?? ''
    if (nextFilter !== previousFilter.current) {
      previousFilter.current = nextFilter
      historyScroll.current.filtered = 0
    }
    setQuery(next)
  }, [])

  const closeSearch = useCallback(() => {
    changeQuery(null)
    searchButtonRef.current?.focus()
  }, [changeQuery, searchButtonRef])

  const toggleGroup = useCallback((id: string) => {
    setCollapsed((current) => ({ ...current, [id]: !current[id] }))
  }, [])

  const revealProject = useCallback(
    (projectId: string) => {
      setCollapsed((current) => ({
        ...current,
        projects: false,
        [projectGroupId(projectId)]: false,
      }))
      changeQuery(null)
    },
    [changeQuery],
  )

  const getHistoryScroll = useCallback(
    (filtered: boolean) => historyScroll.current[filtered ? 'filtered' : 'normal'],
    [],
  )

  const saveHistoryScroll = useCallback((filtered: boolean, top: number) => {
    historyScroll.current[filtered ? 'filtered' : 'normal'] = top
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
    query,
    searching,
    filter,
    filtering,
    collapsed,
    changeQuery,
    toggleSearch: () => (searching ? closeSearch() : changeQuery('')),
    closeSearch,
    toggleGroup,
    revealProject,
    getHistoryScroll,
    saveHistoryScroll,
    scheduleProjectFocus,
    focusPendingProject,
  }
}

export type ChatSidebarState = ReturnType<typeof useChatSidebar>
