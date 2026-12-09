import assert from 'node:assert/strict'
import { test } from 'node:test'
import { desktopFixture } from './helpers/electron.mjs'

test(
  'IPC and navigation boundaries enforce external URL, route and sender checks',
  { timeout: 45_000 },
  async (t) => {
    const { launch } = await desktopFixture(t, 'ipc-security')
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await page.locator('#root > *').first().waitFor()

    await t.test(
      'external browser bridge opens only allowed destinations and preserves the restricted renderer',
      async () => {
        await desktop.evaluate(({ shell }) => {
          process.chatgptOriginalOpenExternal = shell.openExternal
          process.chatgptOpened = []
          shell.openExternal = async (url) => {
            process.chatgptOpened.push(url)
          }
        })
        try {
          await page.evaluate(() =>
            window.electronAPI.openExternalUrl('https://chatgpt.com/settings/usage'),
          )
          await assert.rejects(
            page.evaluate(
              (value) => window.electronAPI.openExternalUrl(value),
              'https://evil.example',
            ),
            /不允许/,
          )
          assert.deepEqual(await desktop.evaluate(() => process.chatgptOpened), [
            'https://chatgpt.com/settings/usage',
          ])
          assert.equal(page.url().startsWith('app://desktop/'), true)
        } finally {
          await desktop.evaluate(({ shell }) => {
            if (process.chatgptOriginalOpenExternal) {
              shell.openExternal = process.chatgptOriginalOpenExternal
            }
            delete process.chatgptOriginalOpenExternal
            delete process.chatgptOpened
          })
        }
      },
    )

    await t.test(
      'Window navigation and theme IPC allow hash routes through reloads and reject changed queries',
      async () => {
        await page.evaluate(() => {
          window.location.hash = '/settings'
        })
        await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
        assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
        assert.equal(await page.evaluate(() => window.electronAPI.getPalette()), 'default')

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
        await assert.rejects(
          page.evaluate(() => window.electronAPI.getPalette()),
          /Unexpected IPC sender/,
        )
        await assert.rejects(
          page.evaluate(() => window.electronAPI.setPalette('brand')),
          /Unexpected IPC sender/,
        )
        await assert.rejects(
          page.evaluate(() => window.electronAPI.desktopMenu.getState()),
          /Unexpected IPC sender/,
        )
        await assert.rejects(
          page.evaluate(() => window.electronAPI.desktopMenu.runAction('about')),
          /Unexpected IPC sender/,
        )
        await page.evaluate((url) => window.history.replaceState(null, '', url), routeURL)
        await assert.rejects(
          page.evaluate(() => window.electronAPI.desktopMenu.runAction('invalid')),
          /不支持的菜单操作/,
        )

        // Exercise the same reload used by the error boundary, with a hash route present.
        const reloaded = page.waitForEvent('load')
        await page.evaluate(() => window.location.reload())
        await reloaded
        assert.equal(page.url(), routeURL)
        await page.locator('#root > *').first().waitFor()
        assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
        assert.equal(await page.evaluate(() => window.electronAPI.getPalette()), 'default')
      },
    )
  },
)
