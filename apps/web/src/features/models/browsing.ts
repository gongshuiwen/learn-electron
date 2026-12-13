import type { Dispatch, SetStateAction } from 'react'
import type { ModelRef } from '@/api'
import type { ScrollPositions } from '@/lib'

export type ProviderLeaveStatus = 'clean' | 'dirty' | 'busy'
export type SourceDetailTab = 'catalog' | 'config'

export type ProviderRoute =
  | { view: 'list' }
  | { view: 'source'; instanceId: string; tab?: SourceDetailTab | undefined }
  | { view: 'add'; presetId: string }

export type ProviderRevealTarget = {
  id: string
  view?: 'list' | 'source' | 'edit' | 'advanced' | 'add' | undefined
  instanceId?: string | undefined
  modelId?: string | undefined
}

export type ProviderLeaveControls = {
  registerLeaveStatus: (status: ProviderLeaveStatus) => (() => void) | undefined
  requestLeave: (status: ProviderLeaveStatus, proceed: () => void, stay?: () => void) => void
}

export type ProviderBrowsing = {
  route: ProviderRoute
  modelSearches: Map<string, string>
  advancedOpen: Set<string>
}

export type ProviderBrowsingControls = {
  browsing: ProviderBrowsing
  setBrowsing: Dispatch<SetStateAction<ProviderBrowsing>>
  scrollPositions: ScrollPositions
}

export function newProviderBrowsing(repairTarget?: ModelRef, addPreset?: string): ProviderBrowsing {
  const view: ProviderBrowsing = {
    route: { view: 'list' },
    modelSearches: new Map(),
    advancedOpen: new Set(),
  }
  if (repairTarget) return showRepairTarget(view, repairTarget)
  if (addPreset) return showAddPreset(view, addPreset)
  return view
}

export function showRepairTarget(view: ProviderBrowsing, target: ModelRef): ProviderBrowsing {
  return {
    ...view,
    route: { view: 'source', instanceId: target.instanceId },
  }
}

export function showAddPreset(view: ProviderBrowsing, presetId: string): ProviderBrowsing {
  return {
    ...view,
    route: { view: 'add', presetId },
  }
}
