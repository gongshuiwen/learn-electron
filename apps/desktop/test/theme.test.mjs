import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'Theme and palette selection follow native colors, persist and reject invalid values',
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
    const expectedChrome = {
      default: {
        dark: { background: '#121212', symbols: ['#fafafa', '#969696'] },
        light: { background: '#fafafa', symbols: ['#0a0a0a', '#636363'] },
      },
      brand: {
        dark: { background: '#1c1e1e', symbols: ['#eef2f1', '#8a9290'] },
        light: { background: '#f9faf9', symbols: ['#1d2120', '#6a7270'] },
      },
    }
    // Seed a corrupt settings file before the first launch to verify syntax-error recovery without an extra restart.
    await writeFile(settingsFile, '{broken')
    let page = await launch()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
    assert.equal(await page.evaluate(() => window.electronAPI.getPalette()), 'default')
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
    for (const source of ['dark', 'light', 'system']) {
      assert.equal(
        await page.evaluate((value) => window.electronAPI.setTheme(value), source),
        source,
      )
      const native = await desktop.evaluate(({ nativeTheme }) => ({
        source: nativeTheme.themeSource,
        dark: nativeTheme.shouldUseDarkColors,
      }))
      assert.equal(native.source, source)
      if (source !== 'system') assert.equal(native.dark, source === 'dark')
      await page.waitForFunction(
        (dark) => window.matchMedia('(prefers-color-scheme: dark)').matches === dark,
        native.dark,
      )
      const background = await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getBackgroundColor(),
      )
      const expected = expectedChrome.default[native.dark ? 'dark' : 'light']
      assert.equal(background.toLowerCase(), expected.background)
      if (process.platform !== 'darwin' && source !== 'system') {
        const lastOverlay = await desktop.evaluate(() => process.overlayUpdates.at(-1))
        assert.equal(lastOverlay.color, '#00000000')
        assert.equal(lastOverlay.height, 31)
        assert.ok(expected.symbols.includes(lastOverlay.symbolColor))
      }
      assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), {
        theme: source,
        palette: 'default',
      })
    }
    await assert.rejects(
      page.evaluate(() => window.electronAPI.setTheme('invalid')),
      /Invalid theme/,
    )
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')

    assert.equal(await page.evaluate(() => window.electronAPI.setPalette('brand')), 'brand')
    for (const source of ['dark', 'light']) {
      assert.equal(
        await page.evaluate((value) => window.electronAPI.setTheme(value), source),
        source,
      )
      const nativeDark = source === 'dark'
      const background = await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getBackgroundColor(),
      )
      const expected = expectedChrome.brand[nativeDark ? 'dark' : 'light']
      assert.equal(background.toLowerCase(), expected.background)
      if (process.platform !== 'darwin') {
        const lastOverlay = await desktop.evaluate(() => process.overlayUpdates.at(-1))
        assert.equal(lastOverlay.color, '#00000000')
        assert.equal(lastOverlay.height, 31)
        assert.ok(expected.symbols.includes(lastOverlay.symbolColor))
      }
      assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), {
        theme: source,
        palette: 'brand',
      })
    }
    await assert.rejects(
      page.evaluate(() => window.electronAPI.setPalette('invalid')),
      /Invalid palette/,
    )
    assert.equal(await page.evaluate(() => window.electronAPI.getPalette()), 'brand')
    assert.equal(await page.evaluate(() => window.electronAPI.setPalette('default')), 'default')
    assert.equal(await page.evaluate(() => window.electronAPI.setTheme('system')), 'system')

    await page.evaluate(() => {
      window.location.hash = '/settings/appearance'
    })
    const dark = page
      .getByRole('group', { name: '显示模式' })
      .getByRole('button', { name: '深色', exact: true })
    const brand = page
      .getByRole('group', { name: '主题风格' })
      .getByRole('button', { name: '矿石海松青', exact: true })
    await dark.click()
    await page.locator('html.dark').waitFor()
    await brand.click()
    await page.locator('html.dark[data-palette="brand"]').waitFor()
    await desktop.close()

    page = await launch()
    await page.locator('html.dark[data-palette="brand"]').waitFor()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'dark')
    assert.equal(await page.evaluate(() => window.electronAPI.getPalette()), 'brand')
    assert.equal(
      (
        await desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].getBackgroundColor(),
        )
      ).toLowerCase(),
      '#1c1e1e',
    )
    assert.equal(
      await page.evaluate(() => window.matchMedia('(prefers-color-scheme: dark)').matches),
      true,
    )
    await desktop.close()

    await writeFile(settingsFile, '{"theme":"invalid","palette":"invalid"}')
    page = await launch()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
    assert.equal(await page.evaluate(() => window.electronAPI.getPalette()), 'default')
    await desktop.close()
  },
)
