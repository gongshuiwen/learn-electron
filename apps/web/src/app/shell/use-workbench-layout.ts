import { useCallback, useState, type RefObject } from 'react'
import type { WorkbenchPreset, WorkbenchView } from '@/features/workbench'
import { readSidebarCollapsed, saveSidebarCollapsed } from './sidebar-preferences'
import { usePanelSizes } from './use-panel-sizes'

type Drawer = { initialFocus: RefObject<HTMLElement | null> | undefined }

const presetStorageKey = 'ashore.workbench-preset.v1'

function readWorkbenchPreset(): WorkbenchPreset {
  try {
    const raw = localStorage.getItem(presetStorageKey)
    if (raw === 'wide' || raw === 'focus' || raw === 'split') return raw
  } catch {
    // Ignore storage access errors.
  }
  return 'split'
}

function saveWorkbenchPreset(preset: WorkbenchPreset): void {
  try {
    localStorage.setItem(presetStorageKey, preset)
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

export function useWorkbenchLayout(workbench: { open: boolean; close: () => void }) {
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  const [preset, setPresetState] = useState<WorkbenchPreset>(readWorkbenchPreset)
  const [drawer, setDrawer] = useState<Drawer | null>(null)

  const setPreset = useCallback((next: WorkbenchPreset) => {
    setPresetState(next)
    saveWorkbenchPreset(next)
  }, [])

  // Wide & focus presets yield the left sidebar temporarily without overwriting the user's saved sidebar preference.
  const sidebarAutoYielded = Boolean(workbench.open && (preset === 'wide' || preset === 'focus'))
  const effectiveCollapsed = collapsed || sidebarAutoYielded

  const sizes = usePanelSizes(effectiveCollapsed, workbench.open, preset, () => setPreset('split'))
  const narrow = sizes.mode === 'compact'
  const sidebarVisible = narrow ? !!drawer : !effectiveCollapsed

  // Navigation is temporary. Leaving compact mode or opening the workbench dismisses it.
  const closeDrawer = useCallback(() => setDrawer(null), [])
  if (drawer && (!narrow || workbench.open)) setDrawer(null)

  function setSidebarVisible(visible: boolean, initialFocus?: RefObject<HTMLElement | null>) {
    if (narrow) {
      if (visible && workbench.open) workbench.close()
      setDrawer(visible ? { initialFocus } : null)
    } else if (visible) {
      if (sidebarAutoYielded) setPreset('split')
      if (collapsed) {
        setCollapsed(false)
        saveSidebarCollapsed(false)
      }
    } else if (sidebarVisible) {
      setCollapsed(true)
      saveSidebarCollapsed(true)
    }
  }

  const workbenchFocused = Boolean(!narrow && workbench.open && preset === 'focus')

  // Wait for pointer release before a modal can take focus from the sidebar separator.
  const inspectorDrawer: WorkbenchView | null = sizes.sidebar.resizing ? null : 'drawer'
  const workbenchView: WorkbenchView | null = workbench.open
    ? workbenchFocused
      ? 'focus'
      : (sizes.inspector ?? inspectorDrawer)
    : null

  return {
    mode: sizes.mode,
    narrow,
    preset,
    setPreset,
    workbenchFocused,
    sidebarSize: sizes.sidebar,
    sidebarVisible,
    setSidebarVisible,
    drawer,
    closeDrawer,
    workbenchView,
  } as const
}

export type SidebarSize = ReturnType<typeof useWorkbenchLayout>['sidebarSize']
