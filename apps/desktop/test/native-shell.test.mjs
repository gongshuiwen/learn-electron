import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { desktopFixture, root } from './helpers/electron.mjs'

test(
  'Windows tray and wake shortcut restore windows and respect cancelled exits',
  { timeout: 30000, skip: process.platform !== 'win32' },
  async (t) => {
    const { profile, launch: launchDesktop } = await desktopFixture(t, 'tray')
    let desktop
    // Capture the real native tray and menu before the application creates them.
    const bootstrap = join(profile, 'tray-test.cjs')
    const destroyedFile = join(profile, 'tray-destroyed.txt')
    await writeFile(
      bootstrap,
      `
      const { app, Tray, globalShortcut, dialog, nativeTheme } = require('electron')
      const { writeFileSync } = require('node:fs')
      const shortcut = process.shortcutProbe = {
        callback: null, failure: null, requests: [], unregisters: [], errors: []
      }
      const trayImages = process.trayImages = []
      globalShortcut.register = (key, callback) => {
        shortcut.requests.push(key)
        if (shortcut.failure === 'throw') throw new Error('Simulated registration failure')
        if (shortcut.failure === 'occupied') return false
        shortcut.callback = callback
        return true
      }
      globalShortcut.unregister = (key) => {
        shortcut.unregisters.push(key)
        shortcut.callback = null
      }
      dialog.showErrorBox = (title) => shortcut.errors.push(title)
      const originalSetImage = Tray.prototype.setImage
      Tray.prototype.setImage = function(image) {
        trayImages.push(String(image))
        return originalSetImage.call(this, image)
      }
      const original = Tray.prototype.setContextMenu
      Tray.prototype.setContextMenu = function(menu) {
        process.trayProbe = { tray: this, menu }
        return original.call(this, menu)
      }
      app.on('quit', () => {
        writeFileSync(${JSON.stringify(destroyedFile)}, JSON.stringify({
          destroyed: process.trayProbe.tray.isDestroyed(),
          registered: !!shortcut.callback,
          unregisters: shortcut.unregisters,
          themeListeners: nativeTheme.listenerCount('updated')
        }))
      })
      import(${JSON.stringify(pathToFileURL(join(root, 'out/main/index.js')).href)})
    `,
    )
    desktop = await launchDesktop(bootstrap)
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await page.locator('#root > *').first().waitFor()
    assert.deepEqual(
      await desktop.evaluate(() =>
        process.trayProbe.menu.items
          .filter((item) => item.type !== 'separator')
          .map((item) => item.label),
      ),
      ['显示窗口', '隐藏窗口', '退出应用'],
    )
    const trayTheme = await desktop.evaluate(({ nativeTheme, nativeImage }) => {
      const initialDark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
      const own = Object.getOwnPropertyDescriptor(
        nativeTheme,
        'shouldUseDarkColorsForSystemIntegratedUI',
      )
      let darkSystemUI = initialDark
      Object.defineProperty(nativeTheme, 'shouldUseDarkColorsForSystemIntegratedUI', {
        configurable: true,
        get: () => darkSystemUI,
      })
      try {
        const before = process.trayImages.length
        nativeTheme.emit('updated')
        const afterNoop = process.trayImages.length
        darkSystemUI = !initialDark
        nativeTheme.emit('updated')
        const toggled = process.trayImages.at(-1)
        darkSystemUI = initialDark
        nativeTheme.emit('updated')
        const restored = process.trayImages.at(-1)
        return {
          initialDark,
          noopSkipped: afterNoop === before,
          toggledMatches: toggled?.includes(initialDark ? 'tray-black' : 'tray-white') ?? false,
          toggledValid: toggled ? !nativeImage.createFromPath(toggled).isEmpty() : false,
          restoredMatches: restored?.includes(initialDark ? 'tray-white' : 'tray-black') ?? false,
          restoredValid: restored ? !nativeImage.createFromPath(restored).isEmpty() : false,
          themeListenersBeforeQuit: nativeTheme.listenerCount('updated'),
        }
      } finally {
        if (own) {
          Object.defineProperty(nativeTheme, 'shouldUseDarkColorsForSystemIntegratedUI', own)
        } else {
          delete nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
        }
      }
    })
    assert.deepEqual(
      {
        noopSkipped: trayTheme.noopSkipped,
        toggledMatches: trayTheme.toggledMatches,
        toggledValid: trayTheme.toggledValid,
        restoredMatches: trayTheme.restoredMatches,
        restoredValid: trayTheme.restoredValid,
      },
      {
        noopSkipped: true,
        toggledMatches: true,
        toggledValid: true,
        restoredMatches: true,
        restoredValid: true,
      },
    )
    const shortcutState = await desktop.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu().getMenuItemById('wake-shortcut')
      const probe = process.shortcutProbe
      const initial = { checked: item.checked, registrations: probe.requests.length }
      const failedStates = []
      for (const failure of ['occupied', 'throw']) {
        probe.failure = failure
        item.click()
        failedStates.push(item.checked)
      }
      probe.failure = null
      item.click()
      const enabled = item.checked && !!probe.callback
      item.click()
      const disabled = !item.checked && !probe.callback
      item.click()
      return {
        initial,
        failedStates,
        enabled,
        disabled,
        requests: probe.requests,
        errors: probe.errors,
        registered: item.checked && !!probe.callback,
      }
    })
    assert.deepEqual(shortcutState, {
      initial: { checked: false, registrations: 0 },
      failedStates: [false, false],
      enabled: true,
      disabled: true,
      requests: Array(4).fill('Ctrl+Alt+E'),
      errors: ['无法启用全局快捷键', '无法启用全局快捷键'],
      registered: true,
    })
    await page.evaluate(() => {
      window.trayTestValue = 'preserved'
    })
    await desktop.evaluate(() => process.trayProbe.menu.items[1].click())
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
      false,
    )
    await desktop.evaluate(() => process.trayProbe.tray.emit('click', {}, {}, {}))
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
      true,
    )
    assert.equal(await page.evaluate(() => window.trayTestValue), 'preserved')
    await desktop.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      await new Promise((resolve) => {
        window.once('minimize', resolve)
        window.minimize()
      })
      await new Promise((resolve) => {
        window.once('restore', resolve)
        process.trayProbe.menu.items[0].click()
      })
    })
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized()),
      false,
    )
    await desktop.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      await new Promise((resolve) => {
        window.once('minimize', resolve)
        window.minimize()
      })
      await new Promise((resolve) => {
        window.once('restore', resolve)
        process.shortcutProbe.callback()
      })
    })
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized()),
      false,
    )

    // A hidden window must become visible for the unsaved-change prompt.
    await page.evaluate(() => {
      window.addEventListener('beforeunload', (event) => {
        event.preventDefault()
        event.returnValue = ''
      })
    })
    await desktop.evaluate(async ({ BrowserWindow, dialog }) => {
      dialog.showMessageBoxSync = () => 0
      const window = BrowserWindow.getAllWindows()[0]
      process.trayProbe.menu.items[1].click()
      await new Promise((resolve) => {
        window.webContents.once('will-prevent-unload', () => resolve())
        process.trayProbe.menu.items[3].click()
      })
    })
    assert.equal(
      await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
      true,
    )
    assert.equal(await desktop.evaluate(() => process.trayProbe.tray.isDestroyed()), false)
    assert.equal(await desktop.evaluate(() => !!process.shortcutProbe.callback), true)
    assert.equal(
      await page.evaluate(async () => {
        const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/meta`)
        return response.status
      }),
      200,
    )
    const exited = desktop.waitForEvent('close')
    await desktop.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
      process.trayProbe.menu.items[3].click()
    })
    await exited
    assert.deepEqual(JSON.parse(await readFile(destroyedFile, 'utf8')), {
      destroyed: true,
      registered: false,
      unregisters: ['Ctrl+Alt+E', 'Ctrl+Alt+E'],
      themeListeners: trayTheme.themeListenersBeforeQuit - 1,
    })
  },
)

test(
  'Launch at login follows system settings and reports failed changes',
  { timeout: 30000, skip: process.platform !== 'win32' },
  async (t) => {
    const { profile, launch: launchDesktop } = await desktopFixture(t, 'login')
    let desktop
    // Simulate system settings before menu creation; never modify the real registry.
    const bootstrap = join(profile, 'login-test.cjs')
    await writeFile(
      bootstrap,
      `
      const { app, Menu, dialog } = require('electron')
      const probe = process.loginProbe = {
        registered: true, enabled: true, writes: [], errors: [], failure: null
      }
      app.getLoginItemSettings = () => ({
        openAtLogin: probe.registered,
        executableWillLaunchAtLogin: probe.registered && probe.enabled
      })
      app.setLoginItemSettings = (settings) => {
        probe.writes.push(settings)
        if (probe.failure === 'throw') throw new Error('Simulated registry failure')
        if (probe.failure === 'noop') return
        probe.registered = settings.openAtLogin
        probe.enabled = true
      }
      dialog.showErrorBox = (title) => probe.errors.push(title)
      const packaged = Object.getOwnPropertyDescriptor(app, 'isPackaged')
      Object.defineProperty(app, 'isPackaged', { configurable: true, value: true })
      const setMenu = Menu.setApplicationMenu
      Menu.setApplicationMenu = (menu) => {
        Object.defineProperty(app, 'isPackaged', packaged)
        return setMenu(menu)
      }
      import(${JSON.stringify(pathToFileURL(join(root, 'out/main/index.js')).href)})
      `,
    )
    desktop = await launchDesktop(bootstrap)
    const page = await desktop.firstWindow()
    await page.locator('#root > *').first().waitFor()
    const result = await desktop.evaluate(({ app, Menu, BrowserWindow }) => {
      const item = Menu.getApplicationMenu().getMenuItemById('launch-at-login')
      const probe = process.loginProbe
      const initial = { checked: item.checked, enabled: item.enabled, writes: probe.writes.length }
      const states = []
      item.click()
      states.push(item.checked)
      item.click()
      states.push(item.checked)
      // Task Manager can disable an entry while its Run key still exists.
      probe.enabled = false
      app.emit('browser-window-focus', {}, BrowserWindow.getAllWindows()[0])
      states.push(item.checked)
      item.click()
      states.push(item.checked)
      for (const failure of ['throw', 'noop']) {
        probe.failure = failure
        item.click()
        states.push(item.checked)
      }
      return { initial, states, writes: probe.writes, errors: probe.errors }
    })
    assert.deepEqual(result, {
      initial: { checked: true, enabled: true, writes: 0 },
      states: [false, true, false, true, true, true],
      writes: [false, true, true, false, false].map((openAtLogin) => ({ openAtLogin })),
      errors: ['无法修改开机启动', '无法修改开机启动'],
    })
  },
)

test(
  'Native application menu, update downloads and editing share the default desktop shell',
  { timeout: 75_000 },
  async (t) => {
    const { profile, launch } = await desktopFixture(t, 'native-shell')
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await page.locator('#root > *').first().waitFor()

    await t.test(
      'Application menu exposes native settings, logs and development update feedback',
      async () => {
        const menu = await desktop.evaluate(({ Menu, BrowserWindow }) => {
          const menu = Menu.getApplicationMenu()
          return {
            checkUpdates: menu.getMenuItemById('check-for-updates').enabled,
            openLogs: menu.getMenuItemById('open-logs').enabled,
            launchAtLogin: menu.getMenuItemById('launch-at-login').enabled,
            launchAtLoginVisible: menu.getMenuItemById('launch-at-login').visible,
            wakeShortcutVisible: menu.getMenuItemById('wake-shortcut').visible,
            wakeShortcutChecked: menu.getMenuItemById('wake-shortcut').checked,
            nativeMenuBarVisible: BrowserWindow.getAllWindows()[0].isMenuBarVisible(),
          }
        })
        assert.deepEqual(menu, {
          checkUpdates: true,
          openLogs: true,
          launchAtLogin: false,
          launchAtLoginVisible: process.platform === 'win32',
          wakeShortcutVisible: process.platform === 'win32',
          wakeShortcutChecked: false,
          nativeMenuBarVisible: process.platform === 'darwin',
        })
        if (process.platform !== 'darwin') {
          assert.equal(
            await page.locator('.app-shell').getAttribute('data-window-chrome'),
            'overlay',
          )
          await desktop.evaluate(({ BrowserWindow }) => {
            const win = BrowserWindow.getAllWindows()[0]
            const original = win.setTitleBarOverlay.bind(win)
            process.zoomOverlayHeights = []
            win.setTitleBarOverlay = (options) => {
              process.zoomOverlayHeights.push(options.height)
              return original(options)
            }
          })
          const trigger = page.getByRole('button', { name: '应用菜单', exact: true })
          await trigger.click()
          const panel = page.getByRole('menu', { name: '应用菜单', exact: true })
          await panel.waitFor()
          await panel.getByRole('menuitem', { name: '放大', exact: true }).click()
          await panel.getByRole('menuitem', { name: /重置缩放，当前 110%/ }).waitFor()
          const zoomedInHeight = await desktop.evaluate(() => process.zoomOverlayHeights.at(-1))
          assert.equal(zoomedInHeight, 43)
          await page.keyboard.press('Escape')
          await panel.waitFor({ state: 'hidden' })
          assert.equal(
            await trigger.evaluate((button) => button === window.document.activeElement),
            true,
          )

          // Top bar surfaces a one-click zoom reset badge when zoom differs from 100%, and zooming out floors overlay height while lifting CSS topbar height to avoid overlap.
          const topBar = page.locator('[data-slot="app-topbar"]')
          const zoomResetBadge = topBar.getByRole('button', { name: /重置缩放，当前 110%/ })
          await zoomResetBadge.waitFor({ state: 'visible' })
          await desktop.evaluate(({ BrowserWindow }) => {
            const win = BrowserWindow.getAllWindows()[0]
            win.webContents.setZoomLevel(-3)
          })
          await topBar.getByRole('button', { name: /重置缩放，当前 58%/ }).waitFor({
            state: 'visible',
          })
          const zoomedOutMetrics = await desktop.evaluate(({ BrowserWindow }) => ({
            overlayHeight: process.zoomOverlayHeights.at(-1),
            zoomFactor: BrowserWindow.getAllWindows()[0].webContents.getZoomFactor(),
          }))
          assert.equal(zoomedOutMetrics.overlayHeight, 28)
          const zoomedOutTopBarBox = await topBar.boundingBox()
          assert.ok(zoomedOutTopBarBox)
          assert.ok(
            zoomedOutTopBarBox.height > 40,
            `Expected lifted CSS topbar height at 58% zoom, got ${zoomedOutTopBarBox.height}`,
          )
          assert.ok(
            zoomedOutTopBarBox.height * zoomedOutMetrics.zoomFactor >=
              zoomedOutMetrics.overlayHeight,
            'Zoomed-out topbar DIP height must clear native titleBarOverlay height',
          )
          await topBar.getByRole('button', { name: /重置缩放，当前 58%/ }).click()
          await topBar.locator('.desktop-bar-zoom-reset').waitFor({ state: 'detached' })
          assert.equal(await desktop.evaluate(() => process.zoomOverlayHeights.at(-1)), 39)

          // Always-on-top pin button toggles BrowserWindow.setAlwaysOnTop and syncs native menu state.
          const pinButton = topBar.getByRole('button', { name: '窗口置顶', exact: true })
          await pinButton.click()
          const unpinButton = topBar.getByRole('button', { name: '取消窗口置顶', exact: true })
          await unpinButton.waitFor({ state: 'visible' })
          assert.equal(
            await desktop.evaluate(({ BrowserWindow }) =>
              BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
            ),
            true,
          )
          await unpinButton.click()
          await pinButton.waitFor({ state: 'visible' })
          assert.equal(
            await desktop.evaluate(({ BrowserWindow }) =>
              BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
            ),
            false,
          )

          // Entering fullscreen keeps the unified global top bar mounted (0px vertical jump), clears top safe area, and hides Pin.
          const topBarBeforeFs = await topBar.boundingBox()
          await desktop.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].setFullScreen(true)
          })
          await page.locator('.app-shell[data-window-fullscreen="true"]').waitFor()
          await topBar.waitFor({ state: 'visible' })
          await pinButton.waitFor({ state: 'detached' })
          const topBarDuringFs = await topBar.boundingBox()
          assert.equal(topBarDuringFs?.height, topBarBeforeFs?.height)
          await desktop.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].setFullScreen(false)
          })
          await pinButton.waitFor({ state: 'visible' })
          assert.equal(
            await page.locator('.app-shell').getAttribute('data-window-fullscreen'),
            null,
          )
        }
        const logsDirectory = await desktop.evaluate(async ({ shell }) => {
          const original = shell.openPath
          const opened = new Promise((resolve) => {
            shell.openPath = async (path) => {
              resolve(path)
              return ''
            }
          })
          process.openLogsTest = { opened, restore: () => (shell.openPath = original) }
          return null
        })
        assert.equal(logsDirectory, null)
        try {
          if (process.platform !== 'darwin') {
            await page.getByRole('link', { name: '设置', exact: true }).click()
            const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
            await settingsDialog.getByRole('link', { name: '关于', exact: true }).click()
            await settingsDialog.getByRole('button', { name: '日志目录', exact: true }).click()
            await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
            await settingsDialog.waitFor({ state: 'hidden' })
          } else {
            await desktop.evaluate(({ Menu }) => {
              Menu.getApplicationMenu().getMenuItemById('open-logs').click()
            })
          }
          assert.equal(
            await desktop.evaluate(() => process.openLogsTest.opened),
            join(profile, 'logs'),
          )
        } finally {
          await desktop.evaluate(() => {
            process.openLogsTest.restore()
            delete process.openLogsTest
          })
        }
        const updateMessage = await desktop.evaluate(async ({ Menu, dialog }) => {
          const original = dialog.showMessageBox
          const shown = new Promise((resolve) => {
            dialog.showMessageBox = async (options) => {
              resolve(options.message)
              return { response: 0, checkboxChecked: false }
            }
          })
          try {
            Menu.getApplicationMenu().getMenuItemById('check-for-updates').click()
            return await shown
          } finally {
            dialog.showMessageBox = original
          }
        })
        assert.match(updateMessage, /开发模式不检查更新/)
      },
    )

    await t.test(
      'Update downloads clear taskbar progress and listeners before prompting',
      { skip: process.platform !== 'win32' },
      async () => {
        // Simulate updater events without downloading or installing a release.
        for (const fail of [false, true, false]) {
          const result = await desktop.evaluate(
            async ({ app, Menu, BrowserWindow, dialog }, fail) => {
              const { createRequire } = process.getBuiltinModule('module')
              const { autoUpdater } = createRequire(process.cwd() + '/package.json')(
                'electron-updater',
              )
              const packaged = Object.getOwnPropertyDescriptor(app, 'isPackaged')
              const check = autoUpdater.checkForUpdates
              const download = autoUpdater.downloadUpdate
              const showMessageBox = dialog.showMessageBox
              const setProgressBar = BrowserWindow.prototype.setProgressBar
              const progress = []
              const before = autoUpdater.listenerCount('download-progress')
              Object.defineProperty(app, 'isPackaged', { configurable: true, value: true })
              BrowserWindow.prototype.setProgressBar = (value) => progress.push(value)
              autoUpdater.checkForUpdates = async () => ({
                isUpdateAvailable: true,
                updateInfo: { version: '2.0.0' },
              })
              autoUpdater.downloadUpdate = async () => {
                autoUpdater.emit('download-progress', { percent: 25 })
                autoUpdater.emit('download-progress', { percent: 75 })
                if (fail) throw new Error('Simulated download failure')
                return []
              }
              try {
                return await new Promise((resolve) => {
                  dialog.showMessageBox = async (options) => {
                    if (options.title === '应用更新') return { response: 0 }
                    resolve({
                      title: options.title,
                      progress: [...progress],
                      listenerDelta: autoUpdater.listenerCount('download-progress') - before,
                    })
                    return { response: 1 }
                  }
                  Menu.getApplicationMenu().getMenuItemById('check-for-updates').click()
                })
              } finally {
                Object.defineProperty(app, 'isPackaged', packaged)
                autoUpdater.checkForUpdates = check
                autoUpdater.downloadUpdate = download
                dialog.showMessageBox = showMessageBox
                BrowserWindow.prototype.setProgressBar = setProgressBar
              }
            },
            fail,
          )
          assert.deepEqual(result, {
            title: fail ? '更新下载失败' : '更新已就绪',
            progress: [2, 0.25, 0.75, -1],
            listenerDelta: 0,
          })
        }
      },
    )

    await t.test('Native editing uses menus and the clipboard', async () => {
      await page.waitForLoadState('load')
      await page.evaluate(() => {
        const fixture = window.document.createElement('section')
        fixture.id = 'context-fixture'
        fixture.innerHTML =
          '<textarea id="context-editor"></textarea><p id="context-text">Selected text</p><div id="context-blank"><br></div>'
        window.document.body.prepend(fixture)
      })
      // Capture native menus without showing an OS popup or changing the clipboard.
      const spy = await desktop.evaluateHandle(({ Menu, BrowserWindow, clipboard }) => {
        const state = {
          popup: null,
          copiedText: null,
          originalWriteText: clipboard.writeText,
          originalPopup: Menu.prototype.popup,
        }
        clipboard.writeText = (text) => {
          state.copiedText = text
        }
        Menu.prototype.popup = function (options) {
          const window = BrowserWindow.getAllWindows()[0]
          state.popup = {
            items: this.items.map(({ role, type, enabled }) => ({ role, type, enabled })),
            correctTarget:
              options.window === window && options.frame === window.webContents.mainFrame,
          }
        }
        return state
      })
      async function rightClick(selector) {
        const [popup] = await Promise.all([
          desktop.evaluate(({ BrowserWindow }, state) => {
            state.popup = null
            return new Promise((resolve) => {
              BrowserWindow.getAllWindows()[0].webContents.once('context-menu', () => {
                resolve(state.popup)
              })
            })
          }, spy),
          page.locator(selector).click({ button: 'right', position: { x: 10, y: 10 } }),
        ])
        return popup
      }

      try {
        const empty = await rightClick('#context-editor')
        assert.equal(empty.correctTarget, true)
        assert.deepEqual(
          empty.items
            .filter(({ type }) => type !== 'separator')
            .map(({ role }) => role.toLowerCase()),
          ['undo', 'redo', 'cut', 'copy', 'paste', 'selectall'],
        )
        assert.equal(empty.items.find(({ role }) => role === 'copy').enabled, false)
        assert.equal(empty.items.find(({ role }) => role === 'cut').enabled, false)

        await page.locator('#context-editor').fill('Editable text')
        await page.locator('#context-editor').press('ControlOrMeta+A')
        const selected = await rightClick('#context-editor')
        assert.equal(selected.items.find(({ role }) => role === 'copy').enabled, true)
        assert.equal(selected.items.find(({ role }) => role === 'cut').enabled, true)

        await page.evaluate(() => {
          window.getSelection().selectAllChildren(window.document.querySelector('#context-text'))
        })
        const text = await rightClick('#context-text')
        assert.equal(text.correctTarget, true)
        assert.deepEqual(text.items, [{ role: 'copy', type: 'normal', enabled: true }])

        await page.evaluate(() => window.getSelection().removeAllRanges())
        assert.equal(await rightClick('#context-blank'), null)
        await page.evaluate(() => window.electronAPI.copyText('桌面剪贴板'))
        assert.equal(await spy.evaluate((state) => state.copiedText), '桌面剪贴板')
      } finally {
        await desktop.evaluate(({ Menu, clipboard }, state) => {
          clipboard.writeText = state.originalWriteText
          Menu.prototype.popup = state.originalPopup
        }, spy)
        await page.evaluate(() => {
          window.document.querySelector('#context-fixture')?.remove()
        })
        await spy.dispose()
      }
    })
  },
)
