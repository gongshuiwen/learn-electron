import { useSyncExternalStore } from 'react'
import { DEMO_WORKBENCH_UNREAD_OUTCOMES } from './demo-corpus'

export type DemoScenarioId = 'workbench' | 'empty' | 'unconfigured'
export type DevLatencyMs = 0 | 400 | 1500
export type DevFaultKind = '503' | 'sse_disconnect'

export interface DevToolsState {
  readonly demoLocked: boolean
  readonly demoEnabled: boolean
  readonly scenario: DemoScenarioId
  readonly latencyMs: DevLatencyMs
  readonly nextFault: DevFaultKind | null
  readonly layoutXray: boolean
  readonly popoverOpen: boolean
  readonly dataEpoch: number
}

const UI_ONLY_MODE = import.meta.env.MODE === 'ui'

const STORAGE_KEY = 'ashore.dev-tools.v1'
const CHAT_SELECTION_KEY = 'ashore.chat.selection.v1'
const UNREAD_STORAGE_KEY = 'ashore.conversation-unread'
const BACKED_UP_STORAGE_KEYS = [
  {
    localKey: CHAT_SELECTION_KEY,
    sessionKey: 'ashore.dev-saved-selection.v1',
    emptySentinel: '__ashore_empty_selection__',
  },
  {
    localKey: UNREAD_STORAGE_KEY,
    sessionKey: 'ashore.dev-saved-unread.v1',
    emptySentinel: '__ashore_empty_unread__',
  },
] as const
const SCENARIOS = new Set<string>(['workbench', 'empty', 'unconfigured'])
const LATENCIES = new Set<number>([0, 400, 1500])

const DEFAULT_PERSISTED = {
  demoEnabled: false,
  scenario: 'workbench' as DemoScenarioId,
  latencyMs: 0 as DevLatencyMs,
  layoutXray: false,
}

function withStorage<T>(kind: 'local' | 'session', fn: (storage: Storage) => T, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    return fn(kind === 'local' ? window.localStorage : window.sessionStorage)
  } catch {
    return fallback
  }
}

function readPersistedState(): typeof DEFAULT_PERSISTED {
  return withStorage(
    'local',
    (storage) => {
      const raw = storage.getItem(STORAGE_KEY)
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown> | null) : null
      if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PERSISTED }
      return {
        demoEnabled: parsed.demoEnabled === true,
        scenario:
          typeof parsed.scenario === 'string' && SCENARIOS.has(parsed.scenario)
            ? (parsed.scenario as DemoScenarioId)
            : DEFAULT_PERSISTED.scenario,
        latencyMs:
          typeof parsed.latencyMs === 'number' && LATENCIES.has(parsed.latencyMs)
            ? (parsed.latencyMs as DevLatencyMs)
            : DEFAULT_PERSISTED.latencyMs,
        layoutXray: parsed.layoutXray === true,
      }
    },
    { ...DEFAULT_PERSISTED },
  )
}

function syncXray(enabled: boolean): void {
  if (typeof document === 'undefined') return
  if (enabled) document.documentElement.dataset.devXray = 'true'
  else delete document.documentElement.dataset.devXray
}

function backupRealSelection(): void {
  withStorage(
    'session',
    (session) => {
      for (const { localKey, sessionKey, emptySentinel } of BACKED_UP_STORAGE_KEYS) {
        if (session.getItem(sessionKey) !== null) continue
        const current = withStorage('local', (local) => local.getItem(localKey), null)
        session.setItem(sessionKey, current ?? emptySentinel)
      }
    },
    undefined,
  )
  withStorage('local', (local) => local.removeItem(CHAT_SELECTION_KEY), undefined)
}

function seedDemoUnreadOutcomes(scenario: DemoScenarioId): void {
  withStorage(
    'local',
    (local) => {
      if (scenario === 'workbench') {
        local.setItem(UNREAD_STORAGE_KEY, JSON.stringify(DEMO_WORKBENCH_UNREAD_OUTCOMES))
      } else {
        local.removeItem(UNREAD_STORAGE_KEY)
      }
    },
    undefined,
  )
}

function restoreRealSelection(): void {
  for (const { localKey, sessionKey, emptySentinel } of BACKED_UP_STORAGE_KEYS) {
    const saved = withStorage(
      'session',
      (session) => {
        const value = session.getItem(sessionKey)
        if (value !== null) session.removeItem(sessionKey)
        return value
      },
      null,
    )
    if (saved === null) continue
    withStorage(
      'local',
      (local) =>
        saved === emptySentinel ? local.removeItem(localKey) : local.setItem(localKey, saved),
      undefined,
    )
  }
}

const initialPersisted = readPersistedState()
if (UI_ONLY_MODE) {
  const existingUnread = withStorage('local', (local) => local.getItem(UNREAD_STORAGE_KEY), null)
  if (existingUnread === null && initialPersisted.scenario === 'workbench') {
    seedDemoUnreadOutcomes('workbench')
  }
}
let state: DevToolsState = {
  ...initialPersisted,
  demoLocked: UI_ONLY_MODE,
  demoEnabled: UI_ONLY_MODE ? true : initialPersisted.demoEnabled,
  nextFault: null,
  popoverOpen: false,
  dataEpoch: 0,
}

const listeners = new Set<() => void>()
const emit = () => {
  for (const listener of listeners) listener()
}

function patch(updater: (prev: DevToolsState) => DevToolsState, persist = false): void {
  const next = updater(state)
  if (next === state) return
  state = next
  if (persist) {
    withStorage(
      'local',
      (local) =>
        local.setItem(
          STORAGE_KEY,
          JSON.stringify({
            demoEnabled: next.demoLocked ? readPersistedState().demoEnabled : next.demoEnabled,
            scenario: next.scenario,
            latencyMs: next.latencyMs,
            layoutXray: next.layoutXray,
          }),
        ),
      undefined,
    )
  }
  syncXray(next.layoutXray)
  emit()
}

export const getDevToolsState = (): DevToolsState => state
export const subscribeDevToolsState = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const useDevToolsState = (): DevToolsState =>
  useSyncExternalStore(subscribeDevToolsState, getDevToolsState, getDevToolsState)
export const syncDevToolsDocumentState = (): void => syncXray(state.layoutXray)

export function setDevDemoEnabled(enabled: boolean): void {
  if (state.demoLocked || state.demoEnabled === enabled) return
  if (enabled) {
    backupRealSelection()
    seedDemoUnreadOutcomes(state.scenario)
  } else {
    restoreRealSelection()
  }
  patch(
    (prev) => ({ ...prev, demoEnabled: enabled, nextFault: null, dataEpoch: prev.dataEpoch + 1 }),
    true,
  )
}

export function setDevDemoScenario(scenario: DemoScenarioId): void {
  if (state.scenario === scenario && state.demoEnabled) return
  if (!state.demoEnabled) backupRealSelection()
  else withStorage('local', (local) => local.removeItem(CHAT_SELECTION_KEY), undefined)
  seedDemoUnreadOutcomes(scenario)
  patch(
    (prev) => ({
      ...prev,
      demoEnabled: true,
      scenario,
      nextFault: null,
      dataEpoch: prev.dataEpoch + 1,
    }),
    true,
  )
}

export function bumpDevDataEpoch(options?: { keepSelection?: boolean }): void {
  if (state.demoEnabled && !options?.keepSelection) {
    withStorage('local', (local) => local.removeItem(CHAT_SELECTION_KEY), undefined)
    seedDemoUnreadOutcomes(state.scenario)
  }
  patch((prev) => ({ ...prev, dataEpoch: prev.dataEpoch + 1 }))
}

export const setDevLatencyMs = (latencyMs: DevLatencyMs): void =>
  patch((prev) => ({ ...prev, latencyMs }), true)
export const setDevNextFault = (nextFault: DevFaultKind | null): void =>
  patch((prev) => ({ ...prev, nextFault }))
export const setDevLayoutXray = (layoutXray: boolean): void =>
  patch((prev) => ({ ...prev, layoutXray }), true)
export const setDevPopoverOpen = (popoverOpen: boolean): void =>
  patch((prev) => ({ ...prev, popoverOpen }))

export function consumeDevNextFault(expected?: DevFaultKind): DevFaultKind | null {
  const fault = state.nextFault
  if (!fault || (expected && fault !== expected)) return null
  patch((prev) => ({ ...prev, nextFault: null }))
  return fault
}

export function clearFrontendPreferenceCache(): void {
  withStorage(
    'local',
    (local) => {
      const keys = Array.from({ length: local.length }, (_, i) => local.key(i)).filter(
        (key): key is string => Boolean(key?.startsWith('ashore.') && key !== STORAGE_KEY),
      )
      for (const key of keys) local.removeItem(key)
    },
    undefined,
  )
  withStorage(
    'session',
    (session) => {
      for (const { sessionKey } of BACKED_UP_STORAGE_KEYS) session.removeItem(sessionKey)
    },
    undefined,
  )
}

export function resetDevToolsState(overrides: Partial<DevToolsState> = {}): void {
  const demoLocked = overrides.demoLocked ?? false
  state = {
    ...DEFAULT_PERSISTED,
    demoLocked,
    nextFault: null,
    popoverOpen: false,
    dataEpoch: 0,
    ...overrides,
    ...(demoLocked ? { demoEnabled: true } : {}),
  }
  syncXray(state.layoutXray)
  emit()
}
