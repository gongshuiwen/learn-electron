import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { desktopFixture, root } from '../helpers/electron.mjs'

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
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    try {
      probe.setMenu(Menu.getApplicationMenu())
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
  assert.ok(bounds.x >= area.x && bounds.y >= area.y, details)
  assert.ok(bounds.x + bounds.width <= area.x + area.width, details)
  assert.ok(bounds.y + bounds.height <= area.y + area.height, details)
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

test('Window state survives restart and layout reset', { timeout: 60000 }, async (t) => {
  const { stateFile, launch } = await windowFixture(t)
  let desktop = await launch()
  const bounds = await desktop.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const area = screen.getPrimaryDisplay().workArea
    win.setBounds({
      x: area.x + 20,
      y: area.y + 20,
      width: Math.min(800, area.width - 20),
      height: Math.min(600, area.height - 20),
    })
    return win.getNormalBounds()
  })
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
    const { area, bounds: actual } = result
    assert.ok(Math.abs(actual.width - Math.min(1080, area.width)) <= 1)
    assert.ok(Math.abs(actual.height - Math.min(760, area.height)) <= 1)
    assert.ok(Math.abs(actual.x - (area.x + (area.width - actual.width) / 2)) <= 1)
    assert.ok(Math.abs(actual.y - (area.y + (area.height - actual.height) / 2)) <= 1)
    assert.equal(await page.evaluate(() => window.layoutTestValue), 'preserved')
    resetBounds = actual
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
  await desktop.evaluate(({ BrowserWindow }, bounds) => {
    BrowserWindow.getAllWindows()[0].setBounds(bounds)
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
    assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), { ...bounds, maximized: true })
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
      bounds,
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
      bounds,
    )
  }
  await desktop.close()
})

for (const scaleFactor of [1.25, 1.5, 1.75]) {
  test(
    `Window bounds remain exact across repeated restarts at fractional DPI ${scaleFactor}`,
    { timeout: 60000, skip: process.platform !== 'win32' },
    async (t) => {
      const { stateFile, launch } = await windowFixture(t, [
        `--force-device-scale-factor=${scaleFactor}`,
      ])
      let desktop = await launch()
      const expected = await desktop.evaluate(({ BrowserWindow, screen }, scaleFactor) => {
        const window = BrowserWindow.getAllWindows()[0]
        const display = screen.getPrimaryDisplay()
        if (display.scaleFactor !== scaleFactor) throw new Error('DPI override was not applied')
        if (!window.webContents.getLastWebPreferences().sandbox)
          throw new Error('Renderer sandbox must remain enabled')
        const area = display.workArea
        // Leave space for native rounding without invoking off-screen clamping.
        if (area.width >= 682 && area.height >= 602)
          window.setBounds({
            x: area.x + 21,
            y: area.y + 21,
            width: Math.min(1080, area.width - 42),
            height: Math.min(601, area.height - 42),
          })
        return window.getNormalBounds()
      }, scaleFactor)
      for (let restart = 0; restart < 2; restart++) {
        await desktop.close()
        assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), {
          ...expected,
          maximized: false,
        })
        desktop = await launch()
        assert.deepEqual(
          await desktop.evaluate(({ BrowserWindow }) => {
            const window = BrowserWindow.getAllWindows()[0]
            return { bounds: window.getBounds(), normal: window.getNormalBounds() }
          }),
          { bounds: expected, normal: expected },
        )
      }
      await desktop.close()
    },
  )

  test(
    `Window constraints survive repeated restarts at fractional DPI ${scaleFactor}`,
    { timeout: 120000, skip: process.platform !== 'win32' },
    async (t) => {
      const { stateFile, launch } = await windowFixture(t, [
        `--force-device-scale-factor=${scaleFactor}`,
      ])
      let desktop = await launch()
      const area = await desktop.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
      await desktop.close()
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
        desktop = await launch()
        const geometry = await windowGeometry(desktop)
        assertWindowConstraints(geometry, scaleFactor)
        const expected = geometry.bounds
        for (let restart = 0; restart < 2; restart++) {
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
    },
  )

  test(
    `Restricted window state survives repeated restarts at fractional DPI ${scaleFactor}`,
    { timeout: 120000, skip: process.platform !== 'win32' },
    async (t) => {
      const { stateFile, launch } = await windowFixture(t, [
        `--force-device-scale-factor=${scaleFactor}`,
      ])
      for (const area of [
        { x: 0, y: 0, width: 639, height: 559 },
        { x: 21, y: 21, width: 640, height: 560 },
        { x: 21, y: 21, width: 641, height: 561 },
        { x: 21, y: 21, width: 639, height: 900 },
        { x: 21, y: 21, width: 1100, height: 559 },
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
        for (let restart = 0; restart < 2; restart++) {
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
  let desktop = await launch()
  const edgeStates = await desktop.evaluate(({ screen }) =>
    screen.getAllDisplays().map(({ workArea: area }) => {
      const width = Math.min(800, area.width)
      const height = Math.min(600, area.height)
      return {
        x: area.x + area.width - width,
        y: area.y + area.height - height,
        width,
        height,
        maximized: false,
      }
    }),
  )
  await desktop.close()

  for (const contents of [
    '{broken',
    '{"width": "invalid"}',
    ...edgeStates.map((state) => JSON.stringify(state)),
    JSON.stringify({
      x: 100000,
      y: -100000,
      width: 10000,
      height: 10000,
      maximized: false,
    }),
  ]) {
    await writeFile(stateFile, contents)
    desktop = await launch()
    const { bounds: restored, area } = await desktop.evaluate(({ BrowserWindow, screen }) => {
      const bounds = BrowserWindow.getAllWindows()[0].getNormalBounds()
      return { bounds, area: screen.getDisplayMatching(bounds).workArea }
    })
    assert.ok(restored.width > 0 && restored.height > 0)
    assert.ok(restored.x >= area.x && restored.y >= area.y)
    assert.ok(
      restored.x + restored.width <= area.x + area.width,
      JSON.stringify({ restored, area }),
    )
    assert.ok(
      restored.y + restored.height <= area.y + area.height,
      JSON.stringify({ restored, area }),
    )
    await desktop.close()
  }

  // A corrected size must remain stable instead of shrinking on every restart.
  const savedBounds = JSON.parse(await readFile(stateFile, 'utf8'))
  delete savedBounds.maximized
  desktop = await launch()
  assert.deepEqual(
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getNormalBounds(),
    ),
    savedBounds,
  )
  await desktop.close()
})
