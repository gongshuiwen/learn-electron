import {
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent,
} from 'react'
import type { WorkbenchPreset } from '@/features/workbench'
import {
  clampSize,
  defaultSidebarWidth,
  minInspectorWidth,
  minPrimaryWidth,
  resolveWorkbenchLayout,
} from './workbench-layout'

const storageKeys = {
  sidebar: 'ashore.sidebar-width',
  inspector: 'ashore.inspector-width.v1',
}
type Pane = keyof typeof storageKeys
type PanelSize = ReturnType<typeof resolveWorkbenchLayout>['sidebar']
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

export function usePanelSizes(
  sidebarCollapsed: boolean,
  inspectorOpen: boolean,
  workbenchPreset: WorkbenchPreset = 'split',
  onManualInspectorResize?: () => void,
) {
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

  const inspectorPreferred =
    drag?.pane === 'inspector'
      ? drag.value
      : workbenchPreset === 'wide'
        ? undefined
        : preferred.inspector

  const layout = resolveWorkbenchLayout({
    availableWidth,
    sidebarCollapsed,
    preferredSidebarWidth: drag?.pane === 'sidebar' ? drag.value : preferred.sidebar,
    preferredInspectorPercent: inspectorPreferred,
    workbenchPreset,
  })

  function save(pane: Pane, value: number) {
    setPreferred((current) => ({ ...current, [pane]: value }))
    try {
      localStorage.setItem(storageKeys[pane], String(value))
    } catch {
      // Keep the preference for this page even if storage is blocked.
    }
    if (pane === 'inspector' && workbenchPreset === 'wide') {
      onManualInspectorResize?.()
    }
  }

  function startDrag(event: PointerEvent<HTMLDivElement>, pane: Pane, value: number) {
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
      start: value,
      value,
    })
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag?.id !== event.pointerId) return
    const range = layout[drag.pane]
    if (!range) return
    const delta = event.clientX - drag.x
    const change = drag.pane === 'sidebar' ? delta : (-delta * 100) / layout.workbenchWidth
    const value = clampSize(drag.start + change, range)
    if (event.type === 'pointerup') {
      setDrag(null)
      if (value !== drag.start) save(drag.pane, value)
    } else if (value !== drag.value) {
      setDrag({ ...drag, value })
    }
  }

  function cancelDrag(event: SyntheticEvent<HTMLDivElement>) {
    if (!drag || ('pointerId' in event && event.pointerId !== drag.id)) return
    setDrag(null)
    const handle = event.currentTarget
    if (handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id)
  }

  function resizeWithKey(event: KeyboardEvent<HTMLDivElement>, pane: Pane, range: PanelSize) {
    if (drag) {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancelDrag(event)
      }
      return
    }
    if (pane === 'sidebar' && event.key === 'Enter') {
      event.preventDefault()
      save(pane, defaultSidebarWidth)
      return
    }
    const step = pane === 'sidebar' ? 16 : -3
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
    if (next !== range.value) save(pane, next)
  }

  function panel(pane: Pane, range: PanelSize) {
    const resizing = drag?.pane === pane || undefined
    return {
      value: range.value,
      resizing,
      handleProps: {
        tabIndex: 0,
        'aria-valuemin': range.min,
        'aria-valuemax': range.max,
        'aria-valuenow': range.value,
        'data-resizing': resizing,
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => resizeWithKey(event, pane, range),
        onDoubleClick: pane === 'sidebar' ? () => save(pane, defaultSidebarWidth) : undefined,
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => startDrag(event, pane, range.value),
        onPointerMove: moveDrag,
        onPointerUp: moveDrag,
        onLostPointerCapture: cancelDrag,
        onPointerCancel: cancelDrag,
        onBlur: cancelDrag,
      },
    }
  }

  return {
    mode: layout.mode,
    sidebar: panel('sidebar', layout.sidebar),
    inspector: layout.inspector && {
      ...panel('inspector', layout.inspector),
      minWidth: minInspectorWidth,
      minPrimaryWidth,
    },
  }
}
