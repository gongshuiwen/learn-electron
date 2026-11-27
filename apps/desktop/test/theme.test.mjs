import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'Theme selection follows native colors, persists and rejects invalid values',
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
    let page = await launch()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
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
      assert.ok(background.toLowerCase().endsWith(native.dark ? '1f1f1f' : 'fdfdfd'))
      assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), { theme: source })
    }
    await assert.rejects(
      page.evaluate(() => window.electronAPI.setTheme('invalid')),
      /Invalid theme/,
    )
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
    await page.evaluate(() => {
      window.location.hash = '/settings/appearance'
    })
    const dark = page
      .getByRole('group', { name: '显示模式' })
      .getByRole('button', { name: '深色', exact: true })
    await dark.click()
    await page.locator('html.dark').waitFor()
    await desktop.close()
    page = await launch()
    await page.locator('html.dark').waitFor()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'dark')
    assert.equal(
      await page.evaluate(() => window.matchMedia('(prefers-color-scheme: dark)').matches),
      true,
    )
    await desktop.close()
    for (const contents of ['{broken', '{"theme":"invalid"}']) {
      await writeFile(settingsFile, contents)
      page = await launch()
      assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
      await desktop.close()
    }
  },
)

test(
  'Window navigation and theme IPC allow hash routes through reloads and reject changed queries',
  { timeout: 30000 },
  async (t) => {
    const { launch } = await desktopFixture(t, 'ipc')
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await page.locator('#root > *').first().waitFor()
    await page.evaluate(() => {
      window.location.hash = '/settings'
    })
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')

    const routeURL = page.url()
    const navigationPrevented = await desktop.evaluate(async ({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents
      const prevented = new Promise((resolve) => {
        contents.once('will-navigate', (event) => resolve(event.defaultPrevented))
      })
      await contents.executeJavaScript("window.location.search = '?untrusted=1'")
      return prevented
    })
    assert.equal(navigationPrevented, true)
    assert.equal(page.url(), routeURL)

    // Changing history in place exercises the IPC sender check without navigating.
    await page.evaluate(() => window.history.replaceState(null, '', '?untrusted=1#/settings'))
    await assert.rejects(
      page.evaluate(() => window.electronAPI.getTheme()),
      /Unexpected IPC sender/,
    )
    await assert.rejects(
      page.evaluate(() => window.electronAPI.setTheme('dark')),
      /Unexpected IPC sender/,
    )
    await page.evaluate((url) => window.history.replaceState(null, '', url), routeURL)

    // Exercise the same reload used by the error boundary, with a hash route present.
    const reloaded = page.waitForEvent('load')
    await page.evaluate(() => window.location.reload())
    await reloaded
    assert.equal(page.url(), routeURL)
    await page.locator('#root > *').first().waitFor()
    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
  },
)
