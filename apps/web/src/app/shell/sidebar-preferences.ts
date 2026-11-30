const collapsedStorageKey = 'ashore.sidebar-collapsed'

export function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(collapsedStorageKey) === '1'
  } catch {
    return false
  }
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(collapsedStorageKey, '1')
    else localStorage.removeItem(collapsedStorageKey)
  } catch {
    // Storage is optional for this preference.
  }
}
