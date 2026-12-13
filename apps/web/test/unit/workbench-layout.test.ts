import fc from 'fast-check'
import { expect, test } from 'vitest'
import { resolveWorkbenchLayout } from '@/app/shell/workbench-layout'

test.each([
  [799, 'compact', 799],
  [800, 'compact', 800],
  [801, 'compact', 801],
  [831.75, 'compact', 831.75],
  [832, 'standard', 560],
  [840, 'standard', 560],
  [1087.75, 'standard', 799.75],
  [1088, 'wide', 800],
  [1280, 'wide', 992],
] as const)(
  'chooses the layout before splitting the remaining space at %s',
  (availableWidth, mode, width) => {
    const layout = resolveWorkbenchLayout({ availableWidth, sidebarCollapsed: false })
    expect(layout.mode).toBe(mode)
    expect(layout.workbenchWidth).toBe(width)
    expect(Boolean(layout.inspector)).toBe(mode === 'wide')
  },
)

test.each([
  [true, 360, 852],
  [false, 220, 1072],
  [false, 360, 1212],
] as const)(
  'accounts for collapsed=%s and sidebar width %i at the split boundary',
  (sidebarCollapsed, preferredSidebarWidth, boundary) => {
    const input = { sidebarCollapsed, preferredSidebarWidth }
    expect(resolveWorkbenchLayout({ ...input, availableWidth: boundary - 1 }).mode).toBe('standard')
    expect(resolveWorkbenchLayout({ ...input, availableWidth: boundary }).mode).toBe('wide')
  },
)

test('limits both panes without losing the requested sizes and supports wide workbench preset', () => {
  const preferences = {
    sidebarCollapsed: false,
    preferredSidebarWidth: 360,
    preferredInspectorPercent: 72,
  }
  const layout = (availableWidth: number) =>
    resolveWorkbenchLayout({ ...preferences, availableWidth })
  expect(layout(840).sidebar).toEqual({ min: 220, max: 228, value: 228 })
  expect(layout(1212).inspector).toEqual({ min: 38, max: 55, value: 55 })
  expect(layout(1244).inspector).toEqual({ min: 37, max: 56, value: 56 })
  expect(layout(1412).inspector).toEqual({ min: 30, max: 64, value: 64 })
  expect(layout(1712).inspector).toEqual({ min: 28, max: 72, value: 72 })
  expect(layout(1412).sidebar.value).toBe(360)

  // Wide preset with yielded sidebar expands workbench to 62% default while honoring bounds.
  const wide = resolveWorkbenchLayout({
    availableWidth: 1280,
    sidebarCollapsed: true,
    workbenchPreset: 'wide',
  })
  expect(wide.mode).toBe('wide')
  expect(wide.workbenchWidth).toBe(1228)
  expect(wide.inspector?.value).toBe(62)
})

test('falls back safely for unavailable measurements and invalid saved values', () => {
  const input = {
    sidebarCollapsed: false,
    preferredSidebarWidth: NaN,
    preferredInspectorPercent: -1,
  }
  expect(resolveWorkbenchLayout({ ...input, availableWidth: NaN })).toMatchObject({
    mode: 'compact',
    workbenchWidth: 0,
    inspector: null,
  })
  expect(resolveWorkbenchLayout({ ...input, availableWidth: 1280 })).toMatchObject({
    sidebar: { value: 236 },
    inspector: { value: 48 },
  })
})

test('shrinking the window never upgrades the layout or violates the active pane limits', () => {
  const rank = { compact: 0, standard: 1, wide: 2 }
  fc.assert(
    fc.property(
      fc.record({
        sidebarCollapsed: fc.boolean(),
        preferredSidebarWidth: fc.integer({ min: 1, max: 500 }),
        preferredInspectorPercent: fc.integer({ min: 1, max: 100 }),
        workbenchPreset: fc.constantFrom('split' as const, 'wide' as const),
      }),
      fc.integer({ min: 0, max: 12000 }),
      fc.integer({ min: 1, max: 1600 }),
      (preferences, quarters, delta) => {
        const availableWidth = quarters / 4
        const layout = resolveWorkbenchLayout({ ...preferences, availableWidth })
        const wider = resolveWorkbenchLayout({
          ...preferences,
          availableWidth: availableWidth + delta / 4,
        })
        expect(rank[layout.mode]).toBeLessThanOrEqual(rank[wider.mode])
        const { sidebar, workbenchWidth, inspector } = layout
        if (layout.mode === 'compact') {
          expect(inspector).toBeNull()
          expect(workbenchWidth).toBe(availableWidth)
          return
        }
        expect(workbenchWidth).toBeGreaterThanOrEqual(560)
        expect(sidebar.value).toBeGreaterThanOrEqual(220)
        expect(sidebar.value).toBeLessThanOrEqual(360)
        expect(workbenchWidth + 52 + (preferences.sidebarCollapsed ? 0 : sidebar.value)).toBe(
          availableWidth,
        )
        if (inspector) {
          expect(inspector.value).toBeGreaterThanOrEqual(inspector.min)
          expect(inspector.value).toBeLessThanOrEqual(inspector.max)
          expect((workbenchWidth * inspector.min) / 100).toBeGreaterThanOrEqual(300)
          expect((workbenchWidth * (100 - inspector.max)) / 100).toBeGreaterThanOrEqual(360)
        }
      },
    ),
  )
})
