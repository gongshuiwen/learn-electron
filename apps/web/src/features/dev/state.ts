import { useSyncExternalStore } from 'react'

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
const SAVED_SELECTION_KEY = 'ashore.dev-saved-selection.v1'
const EMPTY_SELECTION = '__ashore_empty_selection__'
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
      if (session.getItem(SAVED_SELECTION_KEY) === null) {
        const current = withStorage('local', (local) => local.getItem(CHAT_SELECTION_KEY), null)
        session.setItem(SAVED_SELECTION_KEY, current ?? EMPTY_SELECTION)
      }
    },
    undefined,
  )
  withStorage('local', (local) => local.removeItem(CHAT_SELECTION_KEY), undefined)
}

function restoreRealSelection(): void {
  const saved = withStorage(
    'session',
    (session) => {
      const value = session.getItem(SAVED_SELECTION_KEY)
      if (value !== null) session.removeItem(SAVED_SELECTION_KEY)
      return value
    },
    null,
  )
  if (saved === null) return
  withStorage(
    'local',
    (local) =>
      saved === EMPTY_SELECTION
        ? local.removeItem(CHAT_SELECTION_KEY)
        : local.setItem(CHAT_SELECTION_KEY, saved),
    undefined,
  )
}

const initialPersisted = readPersistedState()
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
  if (enabled) backupRealSelection()
  else restoreRealSelection()
  patch(
    (prev) => ({ ...prev, demoEnabled: enabled, nextFault: null, dataEpoch: prev.dataEpoch + 1 }),
    true,
  )
}

export function setDevDemoScenario(scenario: DemoScenarioId): void {
  if (state.scenario === scenario && state.demoEnabled) return
  if (!state.demoEnabled) backupRealSelection()
  else withStorage('local', (local) => local.removeItem(CHAT_SELECTION_KEY), undefined)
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
  withStorage('session', (session) => session.removeItem(SAVED_SELECTION_KEY), undefined)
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
