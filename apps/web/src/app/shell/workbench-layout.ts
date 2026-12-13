import type { WorkbenchPreset } from '@/features/workbench'

export const workspaceRailWidth = 52
export const defaultSidebarWidth = 236
const minSidebarWidth = 200
const maxSidebarWidth = 360
const minWorkbenchWidth = 560
const splitWorkbenchWidth = 800
export const minPrimaryWidth = 360
export const minInspectorWidth = 300
export const defaultInspectorPercent = 48
export const wideInspectorPercent = 62
const minInspectorPercent = 28
const maxInspectorPercent = 72

interface LayoutInput {
  availableWidth: number
  sidebarCollapsed: boolean
  preferredSidebarWidth?: number | undefined
  preferredInspectorPercent?: number | undefined
  workbenchPreset?: WorkbenchPreset | undefined
}

export function clampSize(value: number, { min, max }: { min: number; max: number }) {
  return Math.min(max, Math.max(min, Math.round(value)))
}

function panelSize(preferred: number | undefined, fallback: number, min: number, max: number) {
  const value =
    preferred !== undefined && Number.isFinite(preferred) && preferred > 0 ? preferred : fallback
  return { min, max, value: clampSize(value, { min, max }) }
}

export function resolveWorkbenchLayout({
  availableWidth,
  sidebarCollapsed,
  preferredSidebarWidth,
  preferredInspectorPercent,
  workbenchPreset = 'split',
}: LayoutInput) {
  const width = Number.isFinite(availableWidth) ? Math.max(0, availableWidth) : 0
  const compact = width < workspaceRailWidth + minSidebarWidth + minWorkbenchWidth
  const sidebar = panelSize(
    preferredSidebarWidth,
    defaultSidebarWidth,
    minSidebarWidth,
    compact
      ? maxSidebarWidth
      : Math.min(maxSidebarWidth, Math.floor(width - workspaceRailWidth - minWorkbenchWidth)),
  )
  const leftWidth = compact ? 0 : workspaceRailWidth + (sidebarCollapsed ? 0 : sidebar.value)
  const workbenchWidth = width - leftWidth

  // Moving the rail into a drawer must never make the inspector dock again.
  if (compact || workbenchWidth < splitWorkbenchWidth) {
    const mode = compact ? 'compact' : 'standard'
    return { mode, sidebar, workbenchWidth, inspector: null } as const
  }

  const fallbackPercent =
    workbenchPreset === 'wide' ? wideInspectorPercent : defaultInspectorPercent
  // Round inwards so both panes meet their pixel minima, including at fractional zoom.
  const inspector = panelSize(
    preferredInspectorPercent,
    fallbackPercent,
    Math.max(minInspectorPercent, Math.ceil((minInspectorWidth * 100) / workbenchWidth)),
    Math.min(
      maxInspectorPercent,
      Math.floor(((workbenchWidth - minPrimaryWidth) * 100) / workbenchWidth),
    ),
  )
  return { mode: 'wide' as const, sidebar, workbenchWidth, inspector }
}
