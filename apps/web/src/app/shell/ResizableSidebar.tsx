import {
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'

const storageKey = 'ashore.sidebar-width'
const workspaceRailWidth = 52
const defaultPanelWidth = 236
const minPanelWidth = 200
const maxPanelWidth = 360
const minContentWidth = 560

function clamp(width: number, limit = maxPanelWidth) {
  return Math.min(limit, Math.max(minPanelWidth, Math.round(width)))
}

function readWidth(): number {
  try {
    const saved = Number(localStorage.getItem(storageKey))
    if (Number.isFinite(saved) && saved > 0) return clamp(saved)
  } catch {
    // Storage is optional for this preference.
  }
  return defaultPanelWidth
}

function watchViewport(listener: () => void) {
  window.addEventListener('resize', listener)
  return () => window.removeEventListener('resize', listener)
}

function viewportWidth() {
  return document.documentElement.clientWidth
}

export function ResizableSidebar({ visible, children }: { visible: boolean; children: ReactNode }) {
  const [preferredWidth, setPreferredWidth] = useState(readWidth)
  const [drag, setDrag] = useState<{ id: number; x: number; width: number; delta: number } | null>(
    null,
  )
  const limit = clamp(
    useSyncExternalStore(watchViewport, viewportWidth) - workspaceRailWidth - minContentWidth,
  )
  const width = clamp(drag ? drag.width + drag.delta : preferredWidth, limit)

  function saveWidth(value: number) {
    const next = clamp(value, limit)
    setPreferredWidth(next)
    try {
      localStorage.setItem(storageKey, String(next))
    } catch {
      // Keep the new width for this page even if storage is blocked.
    }
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || drag) return
    event.preventDefault()
    const handle = event.currentTarget
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(event.pointerId)
    setDrag({ id: event.pointerId, x: event.clientX, width, delta: 0 })
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag?.id !== event.pointerId) return
    setDrag(null)
    if (event.type !== 'pointerup') return
    const next = clamp(drag.width + event.clientX - drag.x, limit)
    if (next !== clamp(drag.width, limit)) saveWidth(next)
  }

  function cancelDrag(handle: HTMLDivElement) {
    if (!drag) return
    setDrag(null)
    if (handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id)
  }

  function resizeWithKey(event: KeyboardEvent<HTMLDivElement>) {
    if (drag) {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancelDrag(event.currentTarget)
      }
      return
    }
    const widths: Record<string, number> = {
      ArrowLeft: width - 16,
      ArrowRight: width + 16,
      Home: minPanelWidth,
      End: limit,
      Enter: defaultPanelWidth,
    }
    const next = widths[event.key]
    if (typeof next !== 'number') return
    event.preventDefault()
    saveWidth(next)
  }

  return (
    <div
      className="desktop-sidebar-frame"
      data-collapsed={!visible || undefined}
      data-resizing={Boolean(drag) || undefined}
      aria-hidden={!visible || undefined}
      inert={!visible}
      style={{ '--panel-width': `${width}px` } as CSSProperties}
    >
      <div className="desktop-sidebar-clip">{children}</div>
      <div
        className="sidebar-resize"
        role="separator"
        tabIndex={0}
        aria-label="侧栏宽度"
        aria-controls="app-sidebar-panel"
        aria-orientation="vertical"
        aria-valuemin={minPanelWidth}
        aria-valuemax={limit}
        aria-valuenow={width}
        aria-valuetext={`${width} 像素`}
        title="拖动调节宽度，双击恢复默认"
        onPointerDown={startDrag}
        onPointerMove={({ pointerId, clientX }) => {
          setDrag((current) =>
            current?.id === pointerId ? { ...current, delta: clientX - current.x } : current,
          )
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={() => saveWidth(defaultPanelWidth)}
        onKeyDown={resizeWithKey}
        onBlur={(event) => cancelDrag(event.currentTarget)}
      />
    </div>
  )
}
