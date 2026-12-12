import { screen } from 'electron'
import type { BaseWindow, Rectangle } from 'electron'
import Store from 'electron-store'
import log from 'electron-log/main'

interface WindowState extends Rectangle {
  maximized: boolean
}

const DEFAULT_WIDTH = 1200
const DEFAULT_HEIGHT = 800
export const MIN_WIDTH = 640
export const MIN_HEIGHT = 560

let store: Store<WindowState> | undefined

function clampBounds(bounds: Rectangle, area: Rectangle): Rectangle {
  const width = Math.min(Math.max(bounds.width, MIN_WIDTH), area.width)
  const height = Math.min(Math.max(bounds.height, MIN_HEIGHT), area.height)
  return {
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
    width,
    height,
  }
}

function centeredBounds(area: Rectangle, targetWidth: number, targetHeight: number): Rectangle {
  const width = Math.min(Math.max(targetWidth, MIN_WIDTH), area.width)
  const height = Math.min(Math.max(targetHeight, MIN_HEIGHT), area.height)
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  }
}

export function readWindowState(): WindowState {
  let state: WindowState = {
    ...centeredBounds(screen.getPrimaryDisplay().workArea, DEFAULT_WIDTH, DEFAULT_HEIGHT),
    maximized: false,
  }

  try {
    store ??= new Store<WindowState>({
      name: 'window-state',
      defaults: state,
      schema: {
        x: { type: 'integer' },
        y: { type: 'integer' },
        width: { type: 'integer', minimum: 1 },
        height: { type: 'integer', minimum: 1 },
        maximized: { type: 'boolean' },
      },
      clearInvalidConfig: true,
    })
    state = store.store
  } catch {
    // Missing or unreadable state must not prevent the app from starting.
  }

  const area = screen.getDisplayMatching(state).workArea
  return { ...clampBounds(state, area), maximized: state.maximized }
}

function applyWindowBounds(window: BaseWindow, bounds: Rectangle): void {
  const area = screen.getDisplayMatching(bounds).workArea
  const correctRounding = process.platform === 'win32'
  const createAxis = (size: 'width' | 'height', origin: 'x' | 'y', minimum: number) => ({
    size,
    origin,
    minimum: Math.min(minimum, area[size]),
    limited: area[size] < minimum,
    lower: area[size] < minimum ? 1 : minimum,
    upper: area[origin] + area[size] - bounds[origin],
    best: bounds[size],
    distance: Infinity,
  })
  const axes = [createAxis('width', 'x', MIN_WIDTH), createAxis('height', 'y', MIN_HEIGHT)] as const
  // Keep the normal resize floor fixed. Only a work area too small for that
  // native minimum may calibrate a fitting native floor.
  let minimumWidth = axes[0].minimum
  let minimumHeight = axes[1].minimum
  window.setMinimumSize(minimumWidth, minimumHeight)
  const setBounds = (request: Rectangle): void => {
    const width = axes[0].limited ? Math.min(axes[0].minimum, request.width) : axes[0].minimum
    const height = axes[1].limited ? Math.min(axes[1].minimum, request.height) : axes[1].minimum
    if (width !== minimumWidth || height !== minimumHeight) {
      window.setMinimumSize(width, height)
      minimumWidth = width
      minimumHeight = height
    }
    window.setBounds(request)
  }
  let requested = { ...bounds }
  const attempts = correctRounding ? 8 : 2
  for (let attempt = 0; attempt < attempts; attempt++) {
    setBounds(requested)
    const actual = window.getBounds()
    const next = { ...requested }
    for (const axis of axes) {
      const { size, origin, minimum } = axis
      const maximum = area[origin] + area[size] - actual[origin]
      // A constrained native minimum should use the largest size that fits,
      // even when rounding above and below the nominal floor is equally close.
      const target = axis.limited ? maximum : bounds[size]
      const distance = Math.abs(target - actual[size])
      if (
        actual[size] >= (axis.limited ? 1 : minimum) &&
        actual[size] <= maximum &&
        distance < axis.distance
      ) {
        axis.best = requested[size]
        axis.distance = distance
      }
      const delta = Math.min(correctRounding ? target - actual[size] : 0, maximum - actual[size])
      if (delta === 0) continue
      if (delta < 0) axis.upper = Math.min(axis.upper, requested[size] - 1)
      else axis.lower = Math.max(axis.lower, requested[size] + 1)
      if (axis.lower > axis.upper && axis.distance === Infinity && actual[size] > area[size]) {
        axis.limited = true
        axis.lower = 1
      }
      if (axis.lower > axis.upper && axis.distance === Infinity) {
        // A native minimum can be larger than its DIP request. At an edge,
        // move inward rather than lowering the resize floor to fit that corner.
        next[origin] = Math.max(
          area[origin],
          Math.min(requested[origin], area[origin] + area[size] - actual[size]),
        )
        if (next[origin] !== requested[origin]) {
          axis.lower = axis.limited ? 1 : minimum
          axis.upper = area[origin] + area[size] - next[origin]
          next[size] = bounds[size]
          continue
        }
      }
      // An empty interval means the target DIP size is not representable.
      // Keep the closest valid result instead of revisiting an oversized request.
      next[size] =
        axis.lower > axis.upper
          ? axis.best
          : Math.max(axis.lower, Math.min(axis.upper, requested[size] + delta))
    }
    if (
      next.x === requested.x &&
      next.y === requested.y &&
      next.width === requested.width &&
      next.height === requested.height
    )
      return
    requested = next
  }
  setBounds({ ...requested, width: axes[0].best, height: axes[1].best })
}

const pendingRestores = new WeakMap<BaseWindow, () => void>()

export function showRestoredWindow(
  window: BaseWindow,
  bounds: Rectangle,
  maximized: boolean,
): void {
  // Reapply after native frame creation to avoid size drift at fractional DPI.
  applyWindowBounds(window, bounds)
  if (maximized) window.maximize()
  window.show()
  if (process.platform !== 'win32' || maximized) return

  // Windows can move or enlarge the frame just after first show. Correct only
  // that first change, yielding immediately to user and display adjustments.
  const cancel = (): void => {
    clearTimeout(timer)
    pendingRestores.delete(window)
    window.off('move', correct)
    window.off('resize', correct)
    window.off('will-move', cancel)
    window.off('will-resize', cancel)
    window.off('closed', cancel)
  }
  const correct = (): void => {
    cancel()
    if (window.isVisible() && window.isNormal() && !window.snapped)
      applyWindowBounds(window, bounds)
  }
  const timer = setTimeout(cancel, 250)
  pendingRestores.set(window, cancel)
  window.once('move', correct)
  window.once('resize', correct)
  window.once('will-move', cancel)
  window.once('will-resize', cancel)
  window.once('closed', cancel)
}

export function reconcileWindowDisplayBounds(window: BaseWindow): void {
  pendingRestores.get(window)?.()
  if (window.isDestroyed() || !window.isVisible() || window.isFullScreen() || window.isMinimized())
    return
  const current = window.getBounds()
  const area = screen.getDisplayMatching(current).workArea
  const [minW = 0, minH = 0] = window.getMinimumSize()
  const needsMinRecalibration =
    minW > area.width ||
    minH > area.height ||
    (area.width >= MIN_WIDTH && minW < MIN_WIDTH) ||
    (area.height >= MIN_HEIGHT && minH < MIN_HEIGHT)
  if (window.isMaximized()) {
    if (needsMinRecalibration) {
      window.setMinimumSize(Math.min(MIN_WIDTH, area.width), Math.min(MIN_HEIGHT, area.height))
    }
    return
  }
  const next = clampBounds(current, area)
  const outOfBounds =
    next.x !== current.x ||
    next.y !== current.y ||
    next.width !== current.width ||
    next.height !== current.height
  if (!outOfBounds && !needsMinRecalibration) return
  applyWindowBounds(window, next)
}

export function resizeWindowToSize(window: BaseWindow, width: number, height: number): void {
  pendingRestores.get(window)?.()
  if (window.isFullScreen()) {
    window.once('leave-full-screen', () => {
      if (!window.isDestroyed()) resizeWindowToSize(window, width, height)
    })
    window.setFullScreen(false)
    return
  }
  const area = screen.getDisplayMatching(window.getBounds()).workArea
  if (window.isMinimized()) window.restore()
  if (window.isMaximized()) window.unmaximize()
  applyWindowBounds(window, centeredBounds(area, width, height))
}

export function resetWindowLayout(window: BaseWindow): void {
  resizeWindowToSize(window, DEFAULT_WIDTH, DEFAULT_HEIGHT)
}

export function saveWindowState(state: WindowState): void {
  try {
    // Initialization happens during readWindowState; skip if storage was unavailable.
    store?.set(state)
  } catch (error) {
    log.warn('Unable to save window state:', error)
  }
}
