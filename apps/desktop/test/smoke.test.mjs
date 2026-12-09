import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { desktopFixture, root } from './helpers/electron.mjs'

test(
  'Electron starts an isolated renderer and chats through its backend',
  { timeout: 30000 },
  async (t) => {
    const { launch } = await desktopFixture(t, 'smoke')
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()

    assert.deepEqual(
      await page.evaluate(() => ({
        require: typeof window.require,
        process: typeof window.process,
        getTheme: typeof window.electronAPI.getTheme,
        getPalette: typeof window.electronAPI.getPalette,
      })),
      { require: 'undefined', process: 'undefined', getTheme: 'function', getPalette: 'function' },
    )
    const preferences = await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(),
    )
    assert.equal(preferences.contextIsolation, true)
    assert.equal(preferences.sandbox, true)
    assert.equal(preferences.nodeIntegration, false)
    assert.equal(await page.evaluate(() => window.Notification.permission), 'denied')
    assert.equal(await page.evaluate(() => window.Notification.requestPermission()), 'denied')
    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content')
    assert.ok(!csp.includes('unsafe-inline'))

    const assets = await readdir(join(root, 'out', 'renderer', 'assets'))
    const font = assets.find((name) => /^ashore-han-sans-ui-.+\.woff2$/.test(name))
    assert.ok(font)
    assert.deepEqual(
      await page.evaluate(async (name) => {
        const fonts = await window.document.fonts.load(
          '500 28px "Ashore Han Sans UI"',
          '从哪里开始',
        )
        const response = await fetch(`${window.electronAPI.apiBaseUrl}/assets/${name}`)
        return {
          loaded: fonts.some((font) => font.status === 'loaded'),
          mime: response.headers.get('content-type'),
        }
      }, font),
      { loaded: true, mime: 'font/woff2' },
    )
    const browserWindow = await desktop.browserWindow(page)
    await browserWindow.evaluate((window) => window.setSize(...window.getMinimumSize()))
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await page
      .getByRole('dialog', { name: '会话导航', exact: true })
      .getByRole('link', { name: '设置', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '设置', exact: true })
      .getByRole('button', { name: '关闭设置', exact: true })
      .click()
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('桌面链路验证')
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    await send.click()
    await page.getByText('演示回复：桌面链路验证', { exact: true }).waitFor({ timeout: 10_000 })
    await send.waitFor()
    assert.deepEqual(errors, [])
  },
)
