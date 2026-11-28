import type { Dispatch, SetStateAction } from 'react'
import type { ModelRef } from '@/api'
import type { ScrollPositions } from '@/lib'

export type ProviderLeaveStatus = 'clean' | 'dirty' | 'busy'
export type ProviderRevealTarget = {
  id: string
  view?: 'directory' | 'models' | 'connection' | 'form' | 'advanced' | undefined
}

export type ProviderLeaveControls = {
  registerLeaveStatus: (status: ProviderLeaveStatus) => (() => void) | undefined
  requestLeave: (status: ProviderLeaveStatus, proceed: () => void, stay?: () => void) => void
}

export type ProviderBrowsing = {
  directory: { instanceId?: string; search: string }
  modelDetails: boolean
  modelTab: 'models' | 'connection'
  modelSearches: Map<string, string>
  advancedOpen: Set<string>
}

export type ProviderBrowsingControls = {
  browsing: ProviderBrowsing
  setBrowsing: Dispatch<SetStateAction<ProviderBrowsing>>
  scrollPositions: ScrollPositions
}

export function newProviderBrowsing(repairTarget?: ModelRef): ProviderBrowsing {
  const view: ProviderBrowsing = {
    directory: { search: '' },
    modelDetails: false,
    modelTab: 'models',
    modelSearches: new Map(),
    advancedOpen: new Set(),
  }
  return repairTarget ? showRepairTarget(view, repairTarget) : view
}

export function showRepairTarget(view: ProviderBrowsing, target: ModelRef): ProviderBrowsing {
  return {
    ...view,
    directory: { ...view.directory, instanceId: target.instanceId },
    modelDetails: true,
    modelTab: 'models',
  }
}
