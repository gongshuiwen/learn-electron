import {
  useLayoutEffect,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { clampSize, defaultSidebarWidth, resolveWorkbenchLayout } from './workbench-layout'

const storageKeys = {
  sidebar: 'ashore.sidebar-width',
  inspector: 'ashore.inspector-width.v1',
}
type Pane = keyof typeof storageKeys
type Range = ReturnType<typeof resolveWorkbenchLayout>['sidebar']
type Drag = {
  pane: Pane
  availableWidth: number
  sidebarCollapsed: boolean
  id: number
  x: number
  start: number
  value: number
}

function readPreference(pane: Pane) {
  try {
    return Number(localStorage.getItem(storageKeys[pane]))
  } catch {
    return undefined
  }
}

function viewportWidth() {
  return document.documentElement.getBoundingClientRect().width
}

export function useWorkbenchLayout(sidebarCollapsed: boolean, inspectorOpen: boolean) {
  const [availableWidth, setAvailableWidth] = useState(viewportWidth)
  const [preferred, setPreferred] = useState(() => ({
    sidebar: readPreference('sidebar'),
    inspector: readPreference('inspector'),
  }))
  const [drag, setDrag] = useState<Drag | null>(null)

  useLayoutEffect(() => {
    const measure = () => setAvailableWidth(viewportWidth())
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // A drag starts in a particular coordinate space. Discard it if that space changes.
  if (
    drag &&
    (drag.availableWidth !== availableWidth ||
      drag.sidebarCollapsed !== sidebarCollapsed ||
      (drag.pane === 'inspector' && !inspectorOpen))
  ) {
    setDrag(null)
  }

  const layout = resolveWorkbenchLayout({
    availableWidth,
    sidebarCollapsed,
    preferredSidebarWidth: drag?.pane === 'sidebar' ? drag.value : preferred.sidebar,
    preferredInspectorPercent: drag?.pane === 'inspector' ? drag.value : preferred.inspector,
  })

  function panel(pane: Pane, range: Range) {
    const sidebar = pane === 'sidebar'
    const active = drag?.pane === pane ? drag : null
    const step = sidebar ? 16 : -3

    function save(value: number) {
      setPreferred((current) => ({ ...current, [pane]: value }))
      try {
        localStorage.setItem(storageKeys[pane], String(value))
      } catch {
        // Keep the preference for this page even if storage is blocked.
      }
    }

    function cancel(handle: HTMLDivElement) {
      if (!active) return
      setDrag(null)
      if (handle.hasPointerCapture(active.id)) handle.releasePointerCapture(active.id)
    }

    function cancelPointer(event: PointerEvent<HTMLDivElement>) {
      if (active?.id === event.pointerId) setDrag(null)
    }

    function resizeWithKey(event: KeyboardEvent<HTMLDivElement>) {
      if (drag) {
        if (event.key === 'Escape') {
          event.preventDefault()
          cancel(event.currentTarget)
        }
        return
      }
      if (sidebar && event.key === 'Enter') {
        event.preventDefault()
        save(defaultSidebarWidth)
        return
      }
      const values: Record<string, number> = {
        ArrowLeft: range.value - step,
        ArrowRight: range.value + step,
        Home: range.min,
        End: range.max,
      }
      const value = values[event.key]
      if (typeof value !== 'number') return
      event.preventDefault()
      const next = clampSize(value, range)
      if (next !== range.value) save(next)
    }

    function move(event: PointerEvent<HTMLDivElement>) {
      if (active?.id !== event.pointerId) return
      const delta = event.clientX - active.x
      const value = clampSize(
        active.start + (sidebar ? delta : (-delta * 100) / layout.workbenchWidth),
        range,
      )
      if (event.type === 'pointerup') {
        setDrag(null)
        if (value !== active.start) save(value)
      } else if (value !== active.value) {
        setDrag({ ...active, value })
      }
    }

    const resizing = Boolean(active) || undefined
    return {
      value: range.value,
      resizing,
      handleProps: {
        tabIndex: 0,
        'aria-valuemin': range.min,
        'aria-valuemax': range.max,
        'aria-valuenow': range.value,
        'data-resizing': resizing,
        onKeyDown: resizeWithKey,
        onDoubleClick: sidebar ? () => save(defaultSidebarWidth) : undefined,
        onPointerDown(event: PointerEvent<HTMLDivElement>) {
          if (!event.isPrimary || event.button !== 0 || drag) return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          setDrag({
            pane,
            availableWidth,
            sidebarCollapsed,
            id: event.pointerId,
            x: event.clientX,
            start: range.value,
            value: range.value,
          })
        },
        onPointerMove: move,
        onPointerUp: move,
        onLostPointerCapture: cancelPointer,
        onPointerCancel: cancelPointer,
        onBlur: (event: FocusEvent<HTMLDivElement>) => cancel(event.currentTarget),
      },
    }
  }

  function inspectorView() {
    if (!inspectorOpen) return null
    if (layout.inspector) return panel('inspector', layout.inspector)
    // Mounting a modal during a sidebar drag would take focus from the separator.
    return drag?.pane === 'sidebar' ? null : ('drawer' as const)
  }

  return {
    mode: layout.mode,
    sidebar: panel('sidebar', layout.sidebar),
    inspector: inspectorView(),
  }
}

export type SidebarSize = ReturnType<typeof useWorkbenchLayout>['sidebar']
