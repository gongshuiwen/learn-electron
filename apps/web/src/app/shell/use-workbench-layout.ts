import { useCallback, useState, type RefObject } from 'react'
import { readSidebarCollapsed, saveSidebarCollapsed } from './sidebar-preferences'
import { usePanelSizes } from './use-panel-sizes'

type Drawer = { initialFocus: RefObject<HTMLElement | null> | undefined }

export function useWorkbenchLayout(inspector: { open: boolean; close: () => void }) {
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  const [drawer, setDrawer] = useState<Drawer | null>(null)
  const sizes = usePanelSizes(collapsed, inspector.open)
  const narrow = sizes.mode === 'compact'
  const sidebarVisible = narrow ? !!drawer : !collapsed

  // Navigation is temporary. Leaving compact mode or receiving an approval dismisses it.
  const closeDrawer = useCallback(() => setDrawer(null), [])
  if (drawer && (!narrow || inspector.open)) setDrawer(null)

  function setSidebarVisible(visible: boolean, initialFocus?: RefObject<HTMLElement | null>) {
    if (narrow) {
      if (visible && inspector.open) inspector.close()
      setDrawer(visible ? { initialFocus } : null)
    } else if (visible !== sidebarVisible) {
      setCollapsed(!visible)
      saveSidebarCollapsed(!visible)
    }
  }

  // Wait for pointer release before a modal can take focus from the sidebar separator.
  const inspectorDrawer = sizes.sidebar.resizing ? null : 'drawer'
  return {
    mode: sizes.mode,
    narrow,
    sidebarSize: sizes.sidebar,
    sidebarVisible,
    setSidebarVisible,
    drawer,
    closeDrawer,
    inspectorView: inspector.open ? (sizes.inspector ?? inspectorDrawer) : null,
  } as const
}

export type SidebarSize = ReturnType<typeof useWorkbenchLayout>['sidebarSize']
