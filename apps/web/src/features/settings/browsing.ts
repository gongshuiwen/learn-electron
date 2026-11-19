import {
  useLayoutEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  type UIEvent,
} from 'react'
import type { ModelRef } from '@/api/generated/schemas'

type ProviderSection = 'models' | 'accounts'

export type SettingsBrowsing = {
  directories: Record<ProviderSection, { instanceId?: string; search: string }>
  modelDetails: boolean
  modelTab: 'models' | 'connection'
  modelSearches: Map<string, string>
  advancedOpen: Set<string>
}

export type SettingsScrollPositions = RefObject<Map<string, number>>
export type SettingsBrowsingControls = {
  browsing: SettingsBrowsing
  setBrowsing: Dispatch<SetStateAction<SettingsBrowsing>>
  scrollPositions: SettingsScrollPositions
}

export function newSettingsBrowsing(repairTarget?: ModelRef): SettingsBrowsing {
  const view: SettingsBrowsing = {
    directories: { models: { search: '' }, accounts: { search: '' } },
    modelDetails: false,
    modelTab: 'models',
    modelSearches: new Map(),
    advancedOpen: new Set(),
  }
  return repairTarget ? showRepairTarget(view, repairTarget) : view
}

export function showRepairTarget(view: SettingsBrowsing, target: ModelRef): SettingsBrowsing {
  return {
    ...view,
    directories: {
      ...view.directories,
      models: { ...view.directories.models, instanceId: target.instanceId },
    },
    modelDetails: true,
    modelTab: 'models',
  }
}

export function useSettingsScroll<T extends HTMLElement>(
  positions: SettingsScrollPositions,
  key: string,
) {
  const ref = useRef<T>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const restore = () => {
      if (element.clientHeight) element.scrollTop = positions.current.get(key) ?? 0
    }
    restore()
    const observer = new ResizeObserver(restore)
    observer.observe(element)
    if (element.childElementCount === 1 && element.firstElementChild)
      observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [key, positions])

  function onScroll(event: UIEvent<T>) {
    const { clientHeight, scrollHeight, scrollTop } = event.currentTarget
    if (!clientHeight) return
    const maxTop = scrollHeight - clientHeight
    // A temporarily shorter list or taller viewport can clamp the saved position.
    if ((positions.current.get(key) ?? 0) > maxTop && scrollTop + 1 >= maxTop) return
    positions.current.set(key, Math.max(0, scrollTop))
  }

  return { ref, onScroll }
}
