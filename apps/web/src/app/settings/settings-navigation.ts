import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'

export type LeaveStatus = 'clean' | 'dirty' | 'busy'
export type RequestLeave = (status: LeaveStatus, proceed: () => void, stay?: () => void) => void
type RegisterLeaveStatus = (status: LeaveStatus) => (() => void) | undefined
export type SettingsLeaveControls = {
  registerLeaveStatus: RegisterLeaveStatus
  requestLeave: RequestLeave
}

type Entry = { hash: string; position: number }
type Confirmation = { proceed: () => void; stay: (() => void) | undefined }

function historyPosition(): number | undefined {
  const state: unknown = window.history.state
  return state &&
    typeof state === 'object' &&
    'athenaRoutePosition' in state &&
    typeof state.athenaRoutePosition === 'number'
    ? state.athenaRoutePosition
    : undefined
}

export function useSettingsNavigation(onNavigate: (hash: string) => void) {
  const leaveGuard = useRef<LeaveStatus>('clean')
  const current = useRef<Entry>({ hash: window.location.hash, position: historyPosition() ?? 0 })
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const registerLeaveStatus = useCallback<RegisterLeaveStatus>((status) => {
    leaveGuard.current = status
    if (status === 'clean') return

    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      leaveGuard.current = 'clean'
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [])
  const requestLeave = useCallback<RequestLeave>((status, proceed, stay) => {
    if (status === 'busy') stay?.()
    else if (status === 'dirty') setConfirmation({ proceed, stay })
    else proceed()
  }, [])
  const apply = useCallback(
    (entry: Entry) => {
      current.current = entry
      setConfirmation(null)
      onNavigate(entry.hash)
    },
    [onNavigate],
  )

  useLayoutEffect(() => {
    if (historyPosition() === undefined)
      window.history.replaceState({ athenaRoutePosition: current.current.position }, '')

    function syncPosition() {
      const position = historyPosition()
      if (position !== undefined) current.current.position = position
      setConfirmation((pending) => (pending?.stay ? null : pending))
    }

    function onHashChange() {
      const previous = current.current
      const hash = window.location.hash
      if (hash === previous.hash) {
        syncPosition()
        return
      }

      const position = historyPosition()
      const next = { hash, position: position ?? previous.position + 1 }
      if (position === undefined)
        window.history.replaceState({ athenaRoutePosition: next.position }, '')

      // Hash changes from Back/Forward have already moved the history cursor.
      requestLeave(
        leaveGuard.current,
        () => apply(next),
        () => {
          const offset = previous.position - next.position
          if (offset) window.history.go(offset)
          else
            window.history.replaceState(
              { athenaRoutePosition: previous.position },
              '',
              previous.hash,
            )
        },
      )
    }

    function onPopState() {
      if (window.location.hash === current.current.hash) syncPosition()
    }

    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('popstate', onPopState)
    }
  }, [apply, requestLeave])

  function requestRoute(hash: string, onArrive?: () => void) {
    if (hash === current.current.hash) {
      onArrive?.()
      return
    }
    requestLeave(leaveGuard.current, () => {
      const position = current.current.position + 1
      window.history.pushState({ athenaRoutePosition: position }, '', hash)
      apply({ hash, position })
      onArrive?.()
    })
  }

  function guardRouteLink(event: MouseEvent<HTMLDivElement>) {
    const status = leaveGuard.current
    if (
      status === 'clean' ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[href^="#/"]')
        : null
    if (!link) return
    const hash = link.hash
    if (!hash || hash === current.current.hash || (link.target && link.target !== '_self')) return

    event.preventDefault()
    event.stopPropagation()
    requestRoute(hash)
  }

  function resolveConfirmation(discard: boolean) {
    setConfirmation(null)
    if (discard) confirmation?.proceed()
    else confirmation?.stay?.()
  }

  return {
    registerLeaveStatus,
    requestLeave,
    requestRoute,
    guardRouteLink,
    confirmation,
    resolveConfirmation,
  }
}

export function revealSetting(id: string, fallback?: string): void {
  const target = document.getElementById(id)
  const element = target?.getClientRects().length ? target : document.getElementById(fallback ?? '')
  if (!element?.getClientRects().length) return
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  element.focus({ preventScroll: true })
  if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    element.animate(
      [{ boxShadow: '0 0 0 2px var(--action)' }, { boxShadow: '0 0 0 2px transparent' }],
      { duration: 750 },
    )
  }
}
