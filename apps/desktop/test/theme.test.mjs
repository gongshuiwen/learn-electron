import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { desktopFixture } from './helpers/electron.mjs'

const defaultLight = { background: '#ffffff', symbolFocused: '#0a0a0a', symbolBlurred: '#4d4d4d' }
const defaultDark = { background: '#121212', symbolFocused: '#fafafa', symbolBlurred: '#a7a7a7' }
const brandLight = { background: '#f9faf9', symbolFocused: '#1d2120', symbolBlurred: '#686b6a' }
const brandDark = { background: '#161818', symbolFocused: '#eef2f1', symbolBlurred: '#959998' }

test(
  'Window theme chrome sync follows mode and 3-seed colors, persists and rejects invalid values',
  { timeout: 90000 },
  async (t) => {
    const { profile, launch: launchDesktop } = await desktopFixture(t, 'theme')
    const settingsFile = join(profile, 'settings.json')
    let desktop
    async function launch() {
      desktop = await launchDesktop()
      const page = await desktop.firstWindow()
      await page.emulateMedia({ colorScheme: null })
      page.setDefaultTimeout(5000)
      await page.waitForLoadState('load')
      return page
    }

    // Seed a corrupt settings file before the first launch to verify syntax-error recovery without an extra restart.
    await writeFile(settingsFile, '{broken')
    let page = await launch()
    const initialSource = await desktop.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
    assert.equal(initialSource, 'system')

    if (process.platform !== 'darwin') {
      await desktop.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        const original = win.setTitleBarOverlay.bind(win)
        process.overlayUpdates = []
        win.setTitleBarOverlay = (options) => {
          process.overlayUpdates.push(options)
          return original(options)
        }
      })
    }

    for (const mode of ['dark', 'light', 'system']) {
      const chrome = { mode, light: defaultLight, dark: defaultDark }
      await page.evaluate((value) => window.electronAPI.syncWindowTheme(value), chrome)
      const native = await desktop.evaluate(({ nativeTheme }) => ({
        source: nativeTheme.themeSource,
        dark: nativeTheme.shouldUseDarkColors,
      }))
      assert.equal(native.source, mode)
      if (mode !== 'system') assert.equal(native.dark, mode === 'dark')
      await page.waitForFunction(
        (dark) => window.matchMedia('(prefers-color-scheme: dark)').matches === dark,
        native.dark,
      )
      const background = await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getBackgroundColor(),
      )
      const expected = native.dark ? defaultDark : defaultLight
      assert.equal(background.toLowerCase(), expected.background)
      if (process.platform !== 'darwin' && mode !== 'system') {
        const lastOverlay = await desktop.evaluate(() => process.overlayUpdates.at(-1))
        assert.equal(lastOverlay.color, '#00000000')
        assert.equal(lastOverlay.height, 31)
        assert.ok(
          [expected.symbolFocused, expected.symbolBlurred].includes(lastOverlay.symbolColor),
        )
      }
      assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), chrome)
    }

    await assert.rejects(
      page.evaluate(() => window.electronAPI.syncWindowTheme({ mode: 'invalid' })),
      /Invalid window theme/,
    )

    for (const mode of ['dark', 'light']) {
      const chrome = { mode, light: brandLight, dark: brandDark }
      await page.evaluate((value) => window.electronAPI.syncWindowTheme(value), chrome)
      const expected = mode === 'dark' ? brandDark : brandLight
      const background = await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getBackgroundColor(),
      )
      assert.equal(background.toLowerCase(), expected.background)
      if (process.platform !== 'darwin') {
        const lastOverlay = await desktop.evaluate(() => process.overlayUpdates.at(-1))
        assert.equal(lastOverlay.color, '#00000000')
        assert.equal(lastOverlay.height, 31)
        assert.ok(
          [expected.symbolFocused, expected.symbolBlurred].includes(lastOverlay.symbolColor),
        )
      }
      assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), chrome)
    }

    await page.evaluate((value) => window.electronAPI.syncWindowTheme(value), {
      mode: 'system',
      light: defaultLight,
      dark: defaultDark,
    })

    await page.evaluate(() => {
      window.location.hash = '/settings/appearance'
    })
    const darkBtn = page
      .getByRole('group', { name: '显示模式', exact: true })
      .getByRole('button', { name: '深色', exact: true })
    const darkPreset = page.getByRole('combobox', { name: '深色主题预设', exact: true })
    const strongBtn = page
      .getByRole('group', { name: '对比度', exact: true })
      .getByRole('button', { name: '增强', exact: true })
    await darkBtn.click()
    await page.locator('html.dark').waitFor()
    await darkPreset.click()
    await page.getByRole('option', { name: '矿石海松青', exact: true }).click()
    await strongBtn.click()
    await page.locator('html.dark[data-contrast="strong"]').waitFor()
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getBackgroundColor(),
    )
    // Wait until native window background reflects the selected brand dark seed (#161818).
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const bg = (
        await desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].getBackgroundColor(),
        )
      ).toLowerCase()
      if (bg === '#161818') break
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    assert.equal(
      (
        await desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].getBackgroundColor(),
        )
      ).toLowerCase(),
      '#161818',
    )
    await desktop.close()

    page = await launch()
    await page.locator('html.dark[data-contrast="strong"]').waitFor()
    assert.equal(await desktop.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'dark')
    assert.equal(
      (
        await desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].getBackgroundColor(),
        )
      ).toLowerCase(),
      '#161818',
    )
    assert.equal(
      await page.evaluate(() => window.matchMedia('(prefers-color-scheme: dark)').matches),
      true,
    )
    await desktop.close()

    await writeFile(settingsFile, '{"mode":"invalid"}')
    page = await launch()
    await page.locator('html.dark[data-contrast="strong"]').waitFor()
    const syncDeadline = Date.now() + 3000
    while (Date.now() < syncDeadline) {
      if ((await desktop.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === 'dark') break
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    assert.equal(await desktop.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'dark')
    await desktop.close()
  },
)
