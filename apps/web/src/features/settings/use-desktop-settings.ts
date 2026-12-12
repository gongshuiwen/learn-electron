import { useCallback, useEffect, useRef, useState } from 'react'
import { platform, type DesktopMenuAction, type DesktopMenuState } from '@/platform'

export interface DesktopSettingsControls {
  available: boolean
  state: DesktopMenuState | null
  fullScreen: boolean
  alwaysOnTop: boolean
  zoomPercent: number
  version: string
  busyAction: DesktopMenuAction | null
  error: string | null
  refresh: () => void
  applyState: (next: DesktopMenuState) => void
  runAction: (action: DesktopMenuAction) => Promise<void>
}

export function useDesktopSettings(): DesktopSettingsControls {
  const desktopMenu = platform.desktopMenu
  const [state, setState] = useState<DesktopMenuState | null>(null)
  const [busyAction, setBusyAction] = useState<DesktopMenuAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const requestSeq = useRef(0)

  const applyState = useCallback((next: DesktopMenuState) => {
    setState(next)
  }, [])

  const refresh = useCallback(() => {
    if (!desktopMenu) return
    const seq = ++requestSeq.current
    void desktopMenu
      .getState()
      .then((next) => {
        if (requestSeq.current === seq) setState(next)
      })
      .catch(() => {})
  }, [desktopMenu])

  useEffect(() => {
    if (!desktopMenu) return
    let active = true
    const fetchState = () => {
      const seq = ++requestSeq.current
      void desktopMenu
        .getState()
        .then((next) => {
          if (active && requestSeq.current === seq) setState(next)
        })
        .catch(() => {})
    }
    fetchState()
    const unsubscribeState = desktopMenu.onStateChange((next) => {
      if (active) setState(next)
    })

    // Built-in Electron zoom shortcuts/menu roles change devicePixelRatio without invoking IPC.
    let dprMedia: MediaQueryList | null = null
    const watchDpr = () => {
      dprMedia = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      dprMedia.addEventListener('change', onDprChange, { once: true })
    }
    const onDprChange = () => {
      if (!active) return
      fetchState()
      watchDpr()
    }
    watchDpr()

    return () => {
      active = false
      unsubscribeState()
      dprMedia?.removeEventListener('change', onDprChange)
    }
  }, [desktopMenu])

  const runAction = useCallback(
    async (action: DesktopMenuAction): Promise<void> => {
      if (!desktopMenu) return
      setBusyAction(action)
      setError(null)
      const seq = ++requestSeq.current
      try {
        const next = await desktopMenu.runAction(action)
        if (requestSeq.current === seq) setState(next)
      } catch {
        if (requestSeq.current === seq) setError('无法执行桌面操作，请稍后重试。')
      } finally {
        setBusyAction((current) => (current === action ? null : current))
      }
    },
    [desktopMenu],
  )

  const zoomPercent = state?.zoomPercent ?? 100

  useEffect(() => {
    if (!desktopMenu) return
    const root = document.documentElement
    if (zoomPercent === 100) {
      root.style.removeProperty('--window-zoom')
    } else {
      root.style.setProperty('--window-zoom', String(zoomPercent / 100))
    }
    return () => {
      root.style.removeProperty('--window-zoom')
    }
  }, [desktopMenu, zoomPercent])

  return {
    available: Boolean(desktopMenu),
    state,
    fullScreen: Boolean(state?.fullScreen),
    alwaysOnTop: Boolean(state?.alwaysOnTop),
    zoomPercent,
    version: state?.version || platform.appVersion,
    busyAction,
    error,
    refresh,
    applyState,
    runAction,
  }
}
