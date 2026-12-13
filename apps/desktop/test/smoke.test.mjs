import assert from 'node:assert/strict'
import { access, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { desktopFixture, root } from './helpers/electron.mjs'

test(
  'Electron starts an isolated renderer and chats through its backend',
  { timeout: 30000 },
  async (t) => {
    const ignoredBase = await mkdtemp(join(tmpdir(), 'ashore-ignored-data-'))
    const ignoredDataDir = join(ignoredBase, 'should-not-exist')
    t.after(async () => {
      assert.equal(dirname(resolve(ignoredBase)), resolve(tmpdir()))
      await rm(ignoredBase, { recursive: true, force: true })
    })

    const { profile, launch } = await desktopFixture(t, 'smoke', { APP_DATA_DIR: ignoredDataDir })
    const desktop = await launch()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()

    assert.equal(
      resolve(await desktop.evaluate(({ app }) => app.getPath('userData'))),
      resolve(profile),
    )
    await access(join(profile, 'agent'))
    await assert.rejects(() => access(ignoredDataDir), { code: 'ENOENT' })

    assert.deepEqual(
      await page.evaluate(() => ({
        require: typeof window.require,
        process: typeof window.process,
        syncWindowTheme: typeof window.electronAPI.syncWindowTheme,
      })),
      { require: 'undefined', process: 'undefined', syncWindowTheme: 'function' },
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
    const interFont = assets.find((name) => /^inter-latin-wght-normal-.+\.woff2$/.test(name))
    const monoFont = assets.find((name) =>
      /^jetbrains-mono-latin-wght-normal-.+\.woff2$/.test(name),
    )
    assert.ok(interFont)
    assert.ok(monoFont)
    assert.equal(
      assets.some((name) =>
        /^(?:noto-sans-sc|source-han-sans|ashore-han-sans)-.+\.woff2$/.test(name),
      ),
      false,
    )
    assert.deepEqual(
      await page.evaluate(
        async ({ interName, monoName }) => {
          const [latinFonts, monoFonts, interRes, monoRes] = await Promise.all([
            window.document.fonts.load('400 15px Inter', 'Ashore'),
            window.document.fonts.load('400 14px "JetBrains Mono"', 'const x = 1'),
            fetch(`${window.electronAPI.apiBaseUrl}/assets/${interName}`),
            fetch(`${window.electronAPI.apiBaseUrl}/assets/${monoName}`),
          ])
          return {
            latinLoaded: latinFonts.some((font) => font.status === 'loaded'),
            monoLoaded: monoFonts.some((font) => font.status === 'loaded'),
            interMime: interRes.headers.get('content-type'),
            monoMime: monoRes.headers.get('content-type'),
          }
        },
        { interName: interFont, monoName: monoFont },
      ),
      { latinLoaded: true, monoLoaded: true, interMime: 'font/woff2', monoMime: 'font/woff2' },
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
