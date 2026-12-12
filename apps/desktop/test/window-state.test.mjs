import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { desktopFixture, root } from './helpers/electron.mjs'

async function windowFixture(t, args = []) {
  const { profile, launch } = await desktopFixture(t, 'window')
  return {
    stateFile: join(profile, 'window-state.json'),
    async launch(area) {
      let entry = root
      if (area) {
        entry = join(profile, 'window-test.cjs')
        await writeFile(
          entry,
          `
          const { app, screen } = require('electron')
          app.whenReady().then(() => {
            const display = screen.getPrimaryDisplay()
            const area = ${JSON.stringify(area)}
            screen.getPrimaryDisplay = () => ({ ...display, workArea: area })
            screen.getDisplayMatching = () => ({ ...display, workArea: area })
          })
          import(${JSON.stringify(pathToFileURL(join(root, 'out/main/index.js')).href)})
          `,
        )
      }
      const desktop = await launch(entry, args)
      await desktop.firstWindow()
      await desktop.evaluate(async ({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        if (!win.isVisible()) await new Promise((resolve) => win.once('show', resolve))
        // Windows can change the frame after 'show'. Observe the settled bounds
        // before probing them or issuing a programmatic resize.
        if (process.platform === 'win32') await new Promise((resolve) => setTimeout(resolve, 300))
      })
      return desktop
    },
  }
}

async function windowGeometry(desktop, shrink = false) {
  return desktop.evaluate(async ({ BrowserWindow, Menu, screen }, shrink) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (shrink) win.setBounds({ ...win.getBounds(), width: 1, height: 1 })
    const bounds = win.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const geometry = {
      bounds,
      normal: win.getNormalBounds(),
      minimum: win.getMinimumSize(),
      area: display.workArea,
      scaleFactor: display.scaleFactor,
      sandbox: win.webContents.getLastWebPreferences().sandbox,
      atMinimum: shrink,
    }
    // Measure native floors independently of the application's correction loop.
    const probe = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: 640,
      height: 560,
      minWidth: 640,
      minHeight: 560,
      show: false,
      titleBarStyle: 'hidden',
      ...(process.platform === 'darwin'
        ? {}
        : {
            titleBarOverlay: { color: '#00000000', symbolColor: '#1d2120', height: 31 },
            autoHideMenuBar: true,
          }),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    try {
      probe.setMenu(Menu.getApplicationMenu())
      if (process.platform !== 'darwin') probe.setMenuBarVisibility(false)
      const ready = new Promise((resolve) => probe.once('ready-to-show', resolve))
      await probe.loadURL('data:text/html,<html><body>Native minimum probe</body></html>')
      await ready
      const resizeToMinimum = () => {
        probe.setBounds({ x: bounds.x, y: bounds.y, width: 1, height: 1 })
        return probe.getBounds()
      }
      probe.setMinimumSize(640, 560)
      geometry.nominalMinimum = resizeToMinimum()
      probe.setMinimumSize(...geometry.minimum)
      geometry.effectiveMinimum = resizeToMinimum()
      geometry.largerMinimum = { width: null, height: null }
      for (const [size, index, nominal] of [
        ['width', 0, 640],
        ['height', 1, 560],
      ]) {
        if (
          geometry.nominalMinimum[size] <= geometry.area[size] ||
          geometry.effectiveMinimum[size] >= Math.min(nominal, geometry.area[size])
        )
          continue
        for (
          let request = geometry.minimum[index] + 1;
          request <= Math.min(nominal, geometry.area[size]);
          request++
        ) {
          const minimum = [...geometry.minimum]
          minimum[index] = request
          probe.setMinimumSize(...minimum)
          const candidate = resizeToMinimum()[size]
          if (candidate > geometry.effectiveMinimum[size]) {
            geometry.largerMinimum[size] = candidate
            break
          }
        }
      }
      return geometry
    } finally {
      probe.destroy()
    }
  }, shrink)
}

function assertInWorkArea(bounds, area, details = JSON.stringify({ bounds, area })) {
  assert.ok(bounds.x >= area.x && bounds.y >= area.y, details)
  assert.ok(bounds.x + bounds.width <= area.x + area.width, details)
  assert.ok(bounds.y + bounds.height <= area.y + area.height, details)
}

function assertWindowConstraints(geometry, scale) {
  const { bounds, normal, area, minimum, nominalMinimum, effectiveMinimum, largerMinimum } =
    geometry
  const details = JSON.stringify(geometry)
  const { scaleFactor, sandbox } = geometry
  assert.equal(scaleFactor, scale)
  assert.equal(sandbox, true)
  assert.deepEqual(bounds, normal)
  for (const [size, index, nominal] of [
    ['width', 0, 640],
    ['height', 1, 560],
  ]) {
    assert.ok(minimum[index] > 0 && minimum[index] <= nominal, details)
    assert.ok(effectiveMinimum[size] > 0 && bounds[size] >= effectiveMinimum[size], details)
    if (nominalMinimum[size] <= area[size]) {
      assert.equal(minimum[index], nominal, details)
      assert.ok(bounds[size] >= nominal, details)
    } else {
      assert.ok(effectiveMinimum[size] <= area[size], details)
      if (effectiveMinimum[size] < Math.min(nominal, area[size]))
        assert.ok(largerMinimum[size] === null || largerMinimum[size] > area[size], details)
    }
    if (geometry.atMinimum) assert.equal(bounds[size], effectiveMinimum[size], details)
  }
  assertInWorkArea(bounds, area, details)
}

test('Window minimum assertions distinguish calibrated and ordinary work areas', () => {
  const bounds = { x: 0, y: 0, width: 638, height: 558 }
  const calibrated = {
    bounds,
    normal: bounds,
    area: { x: 0, y: 0, width: 639, height: 559 },
    minimum: [637, 557],
    nominalMinimum: { width: 640, height: 560 },
    effectiveMinimum: { width: 638, height: 558 },
    largerMinimum: { width: 640, height: 560 },
    scaleFactor: 1.25,
    sandbox: true,
  }
  assertWindowConstraints(calibrated, 1.25)
  const ordinaryBounds = { x: 0, y: 0, width: 640, height: 560 }
  const ordinary = {
    ...calibrated,
    bounds: ordinaryBounds,
    normal: ordinaryBounds,
    area: { x: 0, y: 0, width: 1100, height: 900 },
    minimum: [640, 560],
    effectiveMinimum: { width: 640, height: 560 },
  }
  assertWindowConstraints(ordinary, 1.25)
  assertWindowConstraints(
    {
      ...calibrated,
      bounds: ordinaryBounds,
      normal: ordinaryBounds,
      area: { x: 0, y: 0, width: 641, height: 561 },
      minimum: [638, 558],
      nominalMinimum: { width: 642, height: 562 },
      effectiveMinimum: { width: 640, height: 560 },
      largerMinimum: { width: 641, height: 561 },
      scaleFactor: 1.5,
    },
    1.5,
  )
  assert.throws(() => assertWindowConstraints({ ...ordinary, bounds, normal: bounds }, 1.25), {
    code: 'ERR_ASSERTION',
  })
  assert.throws(() => assertWindowConstraints({ ...ordinary, minimum: [637, 557] }, 1.25), {
    code: 'ERR_ASSERTION',
  })
  assert.throws(
    () =>
      assertWindowConstraints({ ...calibrated, largerMinimum: { width: 639, height: 560 } }, 1.25),
    { code: 'ERR_ASSERTION' },
  )
  assert.throws(
    () =>
      assertWindowConstraints(
        { ...calibrated, bounds: ordinaryBounds, normal: ordinaryBounds },
        1.25,
      ),
    { code: 'ERR_ASSERTION' },
  )
})

function assertDefaultBounds(bounds, area) {
  assert.ok(Math.abs(bounds.width - Math.min(1200, area.width)) <= 1)
  assert.ok(Math.abs(bounds.height - Math.min(800, area.height)) <= 1)
  assert.ok(Math.abs(bounds.x - (area.x + (area.width - bounds.width) / 2)) <= 1)
  assert.ok(Math.abs(bounds.y - (area.y + (area.height - bounds.height) / 2)) <= 1)
}

for (const manual of [true, false]) {
  test(
    manual
      ? 'Windows respects a manual resize immediately after first show'
      : 'Windows corrects only the first unsolicited resize after first show',
    { timeout: 30000, skip: process.platform !== 'win32' },
    async (t) => {
      const { launch } = await desktopFixture(t, 'window-resize')
      const desktop = await launch()
      const { initial, first, requested, actual } = await desktop.evaluate(
        async ({ app, BrowserWindow }, manual) => {
          // Observe first show in the main process before the renderer is ready for automation.
          const win =
            BrowserWindow.getAllWindows()[0] ??
            (await new Promise((resolve) =>
              app.once('browser-window-created', (_, win) => resolve(win)),
            ))
          if (!win.isVisible()) await new Promise((resolve) => win.once('show', resolve))
          const initial = win.getNormalBounds()
          const requested = { ...initial, width: initial.width + 64 }
          // Programmatic setBounds alone does not emit the native user gesture.
          if (manual) win.emit('will-resize', {}, requested, { edge: 'right' })
          win.setBounds(requested)
          const first = win.getNormalBounds()
          if (!manual) win.setBounds(requested)
          return { initial, first, requested, actual: win.getNormalBounds() }
        },
        manual,
      )
      if (!manual) assert.deepEqual(first, initial)
      assert.ok(
        Math.abs(actual.width - requested.width) <= 2,
        JSON.stringify({ requested, actual }),
      )
      await desktop.close()
    },
  )
}

test('Window state survives restart and layout reset', { timeout: 60000 }, async (t) => {
  const { stateFile, launch } = await windowFixture(t)
  let desktop = await launch()
  const { initial, bounds, area } = await desktop.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const area = screen.getPrimaryDisplay().workArea
    const initial = win.getNormalBounds()
    win.setBounds({
      x: area.x,
      y: area.y + 20,
      width: Math.min(800, area.width - 20),
      height: Math.min(600, area.height - 20),
    })
    return { initial, bounds: win.getNormalBounds(), area }
  })
  assertDefaultBounds(initial, area)
  assert.equal(bounds.x, area.x)
  await desktop.close()
  assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), { ...bounds, maximized: false })
  desktop = await launch()
  assert.deepEqual(
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getNormalBounds(),
    ),
    bounds,
  )

  const page = await desktop.firstWindow()
  await page.evaluate(() => {
    window.layoutTestValue = 'preserved'
  })
  let resetBounds
  for (const mode of process.platform === 'linux'
    ? ['normal']
    : ['normal', 'maximized', 'fullscreen']) {
    const result = await desktop.evaluate(async ({ BrowserWindow, Menu, screen }, mode) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (mode !== 'normal') {
        await new Promise((resolve) => {
          win.once(mode === 'maximized' ? 'maximize' : 'enter-full-screen', resolve)
          if (mode === 'maximized') win.maximize()
          else win.setFullScreen(true)
        })
      }
      const area = screen.getDisplayMatching(win.getBounds()).workArea
      const leftFullscreen = win.isFullScreen()
        ? new Promise((resolve) => win.once('leave-full-screen', resolve))
        : Promise.resolve()
      Menu.getApplicationMenu().getMenuItemById('reset-window-layout').click({}, win)
      await leftFullscreen
      return {
        area,
        bounds: win.getBounds(),
        maximized: win.isMaximized(),
        fullscreen: win.isFullScreen(),
      }
    }, mode)
    assert.equal(result.maximized, false)
    assert.equal(result.fullscreen, false)
    assertDefaultBounds(result.bounds, result.area)
    assert.equal(await page.evaluate(() => window.layoutTestValue), 'preserved')
    resetBounds = result.bounds
  }
  await desktop.close()
  assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), {
    ...resetBounds,
    maximized: false,
  })
  desktop = await launch()
  assert.deepEqual(
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()),
    resetBounds,
  )
  const resizedBounds = await desktop.evaluate(({ BrowserWindow }, bounds) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setBounds(bounds)
    return win.getNormalBounds()
  }, bounds)

  // Headless Xvfb has no window manager to perform maximize/minimize operations.
  if (process.platform !== 'linux') {
    await desktop.evaluate(
      ({ BrowserWindow }) =>
        new Promise((resolve) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.once('maximize', resolve)
          win.maximize()
        }),
    )
    await desktop.evaluate(
      ({ BrowserWindow }) =>
        new Promise((resolve) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.once('minimize', resolve)
          win.minimize()
        }),
    )
    await desktop.close()
    assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), {
      ...resizedBounds,
      maximized: true,
    })
    desktop = await launch()
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized()),
      true,
    )
    await desktop.evaluate(
      ({ BrowserWindow }) =>
        new Promise((resolve) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.once('unmaximize', resolve)
          win.unmaximize()
        }),
    )
    assert.deepEqual(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()),
      resizedBounds,
    )
    await desktop.evaluate(
      ({ BrowserWindow }) =>
        new Promise((resolve) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.once('minimize', resolve)
          win.minimize()
        }),
    )
    await desktop.close()
    desktop = await launch()
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized()),
      false,
    )
    assert.deepEqual(
      await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getNormalBounds(),
      ),
      resizedBounds,
    )
  }
  await desktop.close()
})

async function verifyPageZoom(desktop, scaleFactor) {
  const page = await desktop.firstWindow()
  const normalBounds = () =>
    desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds())
  const initial = await normalBounds()
  const width = await page.evaluate(() => window.innerWidth)
  for (const zoom of [1.25, 0.8, 1]) {
    await desktop.evaluate(({ BrowserWindow }, factor) => {
      BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(factor)
    }, zoom)
    await page.waitForFunction(
      (dpr) => Math.abs(window.devicePixelRatio - dpr) < 0.01,
      scaleFactor * zoom,
    )
    const zoomedWidth = await page.evaluate(() => window.innerWidth)
    assert.ok(Math.abs(zoomedWidth * zoom - width) <= 1)
    assert.deepEqual(await normalBounds(), initial)
  }
}

for (const scaleFactor of [1.25, 1.5, 1.75]) {
  test(
    `Window bounds and constraints survive restart at fractional DPI ${scaleFactor}`,
    // Three launches for the live resize and two for each of the six saved layouts.
    { timeout: 240_000, skip: process.platform !== 'win32' },
    async (t) => {
      const { stateFile, launch } = await windowFixture(t, [
        `--force-device-scale-factor=${scaleFactor}`,
      ])
      async function verifyWindowRestarts(application, restartCount) {
        let desktop = application
        const initial = await windowGeometry(desktop)
        assertWindowConstraints(initial, scaleFactor)
        const expected = initial.bounds
        for (let restart = 0; restart < restartCount; restart++) {
          await desktop.close()
          assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), {
            ...expected,
            maximized: false,
          })
          desktop = await launch()
          const restored = await windowGeometry(desktop)
          assertWindowConstraints(restored, scaleFactor)
          assert.deepEqual(restored.bounds, expected)
          assert.deepEqual(restored.normal, expected)
        }
        // The native resize constraint must still hold after restoration.
        assertWindowConstraints(await windowGeometry(desktop, true), scaleFactor)
        await desktop.close()
      }

      const desktop = await launch()
      await verifyPageZoom(desktop, scaleFactor)
      const area = await desktop.evaluate(({ BrowserWindow, screen }) => {
        const window = BrowserWindow.getAllWindows()[0]
        const area = screen.getPrimaryDisplay().workArea
        // Leave space for native rounding without invoking off-screen clamping.
        if (area.width >= 682 && area.height >= 602)
          window.setBounds({
            x: area.x + 21,
            y: area.y + 21,
            width: Math.min(1080, area.width - 42),
            height: Math.min(601, area.height - 42),
          })
        return area
      })
      await verifyWindowRestarts(desktop, 2)

      const width = Math.min(800, area.width)
      const height = Math.min(600, area.height)
      const scenarios = [
        { x: area.x + 21, y: area.y + 21, width: 1, height: 1 },
        { x: area.x + 21, y: area.y + 21, width: 641, height: 561 },
        { x: area.x + area.width - 640, y: area.y + area.height - 560, width: 640, height: 560 },
        { x: area.x + area.width - 641, y: area.y + area.height - 561, width: 641, height: 561 },
        { x: area.x + area.width - width, y: area.y + area.height - height, width, height },
        area,
      ]
      for (const state of scenarios) {
        await writeFile(stateFile, JSON.stringify({ ...state, maximized: false }))
        await verifyWindowRestarts(await launch(), 1)
      }
    },
  )

  test(
    `Restricted window state survives restart at fractional DPI ${scaleFactor}`,
    // The five work areas take eleven launches in total.
    { timeout: 180_000, skip: process.platform !== 'win32' },
    async (t) => {
      const { stateFile, launch } = await windowFixture(t, [
        `--force-device-scale-factor=${scaleFactor}`,
      ])
      for (const [area, restartCount] of [
        [{ x: 0, y: 0, width: 639, height: 559 }, 2],
        [{ x: 21, y: 21, width: 640, height: 560 }, 1],
        [{ x: 21, y: 21, width: 641, height: 561 }, 1],
        [{ x: 21, y: 21, width: 639, height: 900 }, 1],
        [{ x: 21, y: 21, width: 1100, height: 559 }, 1],
      ]) {
        await writeFile(
          stateFile,
          JSON.stringify({ ...area, width: 1, height: 1, maximized: false }),
        )
        let desktop = await launch(area)
        const initial = await windowGeometry(desktop)
        assert.deepEqual(initial.area, area)
        assertWindowConstraints(initial, scaleFactor)
        const reset = (application) =>
          application.evaluate(({ BrowserWindow, Menu }) =>
            Menu.getApplicationMenu()
              .getMenuItemById('reset-window-layout')
              .click({}, BrowserWindow.getAllWindows()[0]),
          )
        await reset(desktop)
        const expected = await windowGeometry(desktop)
        assertWindowConstraints(expected, scaleFactor)
        for (let restart = 0; restart < restartCount; restart++) {
          await desktop.close()
          assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), {
            ...expected.bounds,
            maximized: false,
          })
          desktop = await launch(area)
          const restored = await windowGeometry(desktop)
          assert.deepEqual(restored.area, area)
          assertWindowConstraints(restored, scaleFactor)
          assert.deepEqual(restored.bounds, expected.bounds)
          assert.deepEqual(restored.normal, expected.normal)
          assert.deepEqual(restored.effectiveMinimum, expected.effectiveMinimum)
        }
        assertWindowConstraints(await windowGeometry(desktop, true), scaleFactor)
        for (let repeat = 0; repeat < 2; repeat++) {
          await reset(desktop)
          const repeated = await windowGeometry(desktop)
          assertWindowConstraints(repeated, scaleFactor)
          assert.deepEqual(repeated.bounds, expected.bounds)
          assert.deepEqual(repeated.effectiveMinimum, expected.effectiveMinimum)
        }
        await desktop.close()
        assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), {
          ...expected.bounds,
          maximized: false,
        })
      }
    },
  )
}

test('Window state recovers invalid files and display bounds', { timeout: 60000 }, async (t) => {
  const { stateFile, launch } = await windowFixture(t)
  for (const contents of [
    '{broken',
    '{"width": "invalid"}',
    JSON.stringify({
      x: 100000,
      y: -100000,
      width: 10000,
      height: 10000,
      maximized: false,
    }),
  ]) {
    await writeFile(stateFile, contents)
    const desktop = await launch()
    const { bounds: restored, area } = await desktop.evaluate(({ BrowserWindow, screen }) => {
      const bounds = BrowserWindow.getAllWindows()[0].getNormalBounds()
      return { bounds, area: screen.getDisplayMatching(bounds).workArea }
    })
    assert.ok(restored.width > 0 && restored.height > 0)
    assertInWorkArea(restored, area)
    await desktop.close()
  }

  // A corrected size must remain stable instead of shrinking on every restart.
  const savedBounds = JSON.parse(await readFile(stateFile, 'utf8'))
  delete savedBounds.maximized
  const desktop = await launch()
  assert.deepEqual(
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getNormalBounds(),
    ),
    savedBounds,
  )

  // Losing a display, shrinking the remaining work area and restoring it
  // should keep the frame visible and only temporarily lower its minimum.
  const { removed, limited, minimum, restoredMinimum } = await desktop.evaluate(
    ({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const display = screen.getPrimaryDisplay()
      const minimum = win.getMinimumSize()
      const area = {
        x: display.workArea.x,
        y: display.workArea.y,
        width: Math.min(700, display.workArea.width),
        height: Math.min(580, display.workArea.height),
      }
      const origMatch = screen.getDisplayMatching.bind(screen)
      screen.getDisplayMatching = () => ({ ...display, workArea: area })
      let removed
      let limited
      try {
        win.setBounds({ ...area, x: area.x + 120, y: area.y + 80 })
        screen.emit('display-removed', {}, display)
        removed = { bounds: win.getBounds(), area }
        const smaller = { x: area.x + 21, y: area.y + 21, width: 639, height: 559 }
        screen.getDisplayMatching = () => ({ ...display, workArea: smaller })
        screen.emit('display-metrics-changed', {}, display, ['workArea'])
        limited = { bounds: win.getBounds(), area: smaller, minimum: win.getMinimumSize() }
      } finally {
        screen.getDisplayMatching = origMatch
        screen.emit('display-metrics-changed', {}, display, ['workArea'])
      }
      return { removed, limited, minimum, restoredMinimum: win.getMinimumSize() }
    },
  )
  assertInWorkArea(removed.bounds, removed.area)
  assertInWorkArea(limited.bounds, limited.area)
  assert.ok(limited.minimum[0] <= limited.area.width && limited.minimum[1] <= limited.area.height)
  assert.deepEqual(restoredMinimum, minimum)
  await desktop.close()
})
