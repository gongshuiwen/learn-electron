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
      })),
      { require: 'undefined', process: 'undefined', getTheme: 'function' },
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
    const font = assets.find((name) => /^athena-han-sans-ui-.+\.woff2$/.test(name))
    assert.ok(font)
    assert.deepEqual(
      await page.evaluate(async (name) => {
        const fonts = await window.document.fonts.load(
          '500 28px "Athena Han Sans UI"',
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
    const width = page.getByRole('separator', { name: '侧栏宽度', exact: true })
    await width.waitFor()
    const initial = Number(await width.getAttribute('aria-valuenow'))
    const limit = Number(await width.getAttribute('aria-valuemax'))
    await width.press('ArrowRight')
    const resized = width.and(page.locator(`[aria-valuenow="${Math.min(initial + 16, limit)}"]`))
    await resized.waitFor()
    await page.reload()
    await resized.waitFor()
    assert.equal(
      (await page.getByRole('complementary', { name: '会话侧栏', exact: true }).boundingBox())
        .width,
      Math.min(initial + 16, limit),
    )

    const browserWindow = await desktop.browserWindow(page)
    await browserWindow.evaluate((window) => window.setSize(...window.getMinimumSize()))
    const toggle = page.getByRole('button', { name: '打开侧栏', exact: true })
    await toggle.click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    await toggle.click()
    await page.getByRole('button', { name: '搜索设置', exact: true }).click()
    const search = page.getByRole('combobox', { name: '搜索设置项', exact: true })
    await search.fill('字号')
    await search.press('Enter')
    await page
      .getByRole('group', { name: '对话字号', exact: true })
      .and(page.locator(':focus'))
      .waitFor()
    assert.equal(await page.locator('.sidebar-drawer').evaluate((drawer) => drawer.inert), true)
    await page.getByRole('main').getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('桌面链路验证')
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    await send.click()
    await page.getByText('演示回复：桌面链路验证', { exact: true }).waitFor({ timeout: 10_000 })
    await send.waitFor()
    assert.deepEqual(errors, [])
  },
)
