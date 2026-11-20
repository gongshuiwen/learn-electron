import assert from 'node:assert/strict'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { desktopFixture, root } from './helpers/electron.mjs'

test(
  'Electron starts an isolated renderer and chats through its backend',
  { timeout: 30000 },
  async (t) => {
    const { profile, launch: launchDesktop } = await desktopFixture(t, 'smoke')
    let desktop

    desktop = await launchDesktop()
    const page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.waitForLoadState('load')
    await page.locator('#root > *').first().waitFor()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(await page.title(), 'Athena')
    await page.waitForFunction(
      () => window.document.querySelector('.athena-mark')?.getBBox().width > 0,
    )

    assert.equal(await page.evaluate(() => window.electronAPI.getTheme()), 'system')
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

    // The real renderer uses the same HTTP API as Web; main injects credentials.
    const meta = await page.evaluate(async () => {
      const response = await fetch(`${window.electronAPI.apiBaseUrl}/api/v1/meta`)
      return response.json()
    })
    assert.equal(meta.apiVersion, 1)
    assert.equal(meta.engine, 'mock')
    assert.equal(await page.getByRole('button', { name: '新建项目', exact: true }).count(), 0)
    const assets = await readdir(join(root, 'out', 'renderer', 'assets'))
    const font = assets.find((name) => /^source-han-sans-cn-vf-.+\.woff2$/.test(name))
    assert.ok(font)
    assert.deepEqual(
      await page.evaluate(async (name) => {
        const fonts = await window.document.fonts.load(
          '500 28px "Source Han Sans CN"',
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
    const screenshotDir = join(root, '.cache')
    await mkdir(screenshotDir, { recursive: true })
    await page.screenshot({ path: join(screenshotDir, 'athena-electron-home.png') })

    const browserWindow = await desktop.browserWindow(page)
    await browserWindow.evaluate((window) => window.setSize(...window.getMinimumSize()))
    const toggle = page.getByRole('button', { name: '打开侧栏', exact: true })
    await toggle.click()
    const drawer = page.getByRole('dialog', { name: '会话导航' })
    await drawer.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    await toggle.click()
    await page
      .getByRole('dialog', { name: '设置导航' })
      .getByRole('link', { name: '外观', exact: true })
      .click()
    await page.getByRole('heading', { name: '外观', exact: true }).waitFor()
    assert.ok(
      await page.evaluate(() => window.document.documentElement.scrollWidth === window.innerWidth),
    )
    await page.screenshot({ path: join(screenshotDir, 'athena-electron-min-appearance.png') })
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    const input = page.getByRole('textbox', { name: '发送消息', exact: true })
    const composer = page.locator('.composer')
    await input.click()
    assert.equal(
      await composer.evaluate((form) => window.getComputedStyle(form).outlineStyle),
      'none',
    )
    await toggle.focus()
    await page.keyboard.press('Tab')
    await input.and(page.locator(':focus')).waitFor()
    assert.equal(
      await composer.evaluate((form) => window.getComputedStyle(form).outlineWidth),
      '2px',
    )

    const name = '桌面附件.txt'
    const content = Buffer.from('从磁盘读取的真实文件\r\nElectron fixture')
    const file = join(profile, name)
    await writeFile(file, content)
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '添加附件', exact: true }).click()
    await (await chooser).setFiles(file)
    const draftAttachment = page.getByRole('list', { name: '待发送附件', exact: true })
    await draftAttachment.getByText(name, { exact: true }).waitFor()
    const firstRun = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
    )
    const longDraft = ['桌面链路验证', '', ...Array.from({ length: 18 }, () => '校验长草稿')].join(
      '\n',
    )
    await input.fill(longDraft)
    assert.ok(await input.evaluate((field) => field.scrollHeight > field.clientHeight))
    const sendMessage = page.getByRole('button', { name: '发送消息', exact: true })
    const sendFits = await sendMessage.evaluate((button) => {
      const { top, bottom, left, width, height } = button.getBoundingClientRect()
      return (
        top >= 0 &&
        bottom <= window.innerHeight &&
        button.contains(window.document.elementFromPoint(left + width / 2, top + height / 2))
      )
    })
    assert.ok(sendFits)
    await sendMessage.click()
    const submission = await firstRun
    assert.equal(submission.request().postDataJSON().message, longDraft)
    const original = await submission.json()
    await page.getByText('演示回复：桌面链路验证', { exact: true }).waitFor()
    const title = page.getByRole('heading', { name: '桌面链路验证', exact: true })
    await title.waitFor()
    await draftAttachment.waitFor({ state: 'hidden' })
    const shownAttachment = page
      .getByRole('list', { name: '附件', exact: true })
      .getByText(name, { exact: true })
    await shownAttachment.waitFor()
    const db = new DatabaseSync(join(profile, 'agent', 'app.sqlite'), { readOnly: true })
    try {
      const row = db.prepare('SELECT data FROM message_attachments WHERE name = ?').get(name)
      assert.deepEqual(Buffer.from(row.data), content)
    } finally {
      db.close()
    }
    const reply = page.getByRole('article', { name: '助手回复' })
    const regenerate = reply.getByRole('button', { name: '重新生成', exact: true })
    await regenerate.waitFor()
    await input.fill('重新生成时保留草稿')
    const nextRun = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/runs/${original.id}/regenerate`),
    )
    await regenerate.click()
    const response = await nextRun
    assert.equal(response.status(), 202)
    const replacement = await response.json()
    assert.notEqual(replacement.id, original.id)
    assert.equal(replacement.conversationId, original.conversationId)
    await regenerate.and(page.locator(':enabled')).waitFor()
    assert.equal(await input.inputValue(), '重新生成时保留草稿')

    await page.reload()
    await page.locator('#root > *').first().waitFor()
    await page.getByText('演示回复：桌面链路验证', { exact: true }).waitFor()
    await title.waitFor()
    await toggle.click()
    await drawer.getByRole('button', { name: '桌面链路验证', exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await shownAttachment.waitFor()
    await regenerate.waitFor()
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
    assert.equal(await reply.count(), 1)
    await page.screenshot({ path: join(screenshotDir, 'athena-electron-min-chat.png') })

    await toggle.click()
    await drawer.getByRole('button', { name: '新建对话', exact: true }).click()
    await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
    const readingTitle = '桌面阅读位置'
    await input.fill(
      [readingTitle, ...Array.from({ length: 36 }, (_, i) => String(i + 1))].join('\n'),
    )
    const send = page.getByRole('button', { name: '发送消息', exact: true })
    await send.click()
    const reading = page.getByRole('heading', { name: readingTitle, exact: true })
    await reading.waitFor()
    await send.waitFor()
    const viewport = page.locator('.messages-scroll')
    const position = await viewport.evaluate((element) => {
      element.scrollTop = Math.floor((element.scrollHeight - element.clientHeight) / 2)
      return element.scrollTop
    })
    assert.ok(position > 48)
    const jump = page.getByRole('button', { name: '回到底部', exact: true })
    await jump.waitFor()
    await toggle.click()
    await drawer.getByRole('button', { name: '桌面链路验证', exact: true }).click()
    await title.waitFor()
    await toggle.click()
    await drawer.getByRole('button', { name: readingTitle, exact: true }).click()
    await reading.waitFor()
    await jump.waitFor()
    assert.ok(Math.abs((await viewport.evaluate((element) => element.scrollTop)) - position) <= 2)
    assert.deepEqual(errors, [])
  },
)

test(
  'Electron saves pinned drag order across an application restart',
  { timeout: 45_000 },
  async (t) => {
    const { launch } = await desktopFixture(t, 'pin-order')
    let desktop = await launch()
    let page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    const saved = await page.evaluate(async () => {
      const base = `${window.electronAPI.apiBaseUrl}/api/v1/conversations`
      const records = []
      for (const title of ['置顶甲', '置顶乙', '置顶丙', '普通会话']) {
        const created = await fetch(base, { method: 'POST' })
        if (!created.ok) throw new Error('Could not create a test conversation')
        const { id } = await created.json()
        const updated = await fetch(`${base}/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, pinned: title !== '普通会话' }),
        })
        if (!updated.ok) throw new Error('Could not pin a test conversation')
        records.push(await updated.json())
      }
      return records
    })
    await page.reload()

    async function openHistory() {
      const browserWindow = await desktop.browserWindow(page)
      await browserWindow.evaluate(async (window) => {
        // Startup restores the saved bounds before showing the native window.
        if (!window.isVisible()) await new Promise((resolve) => window.once('show', resolve))
        window.setSize(...window.getMinimumSize())
      })
      await page.getByRole('button', { name: '打开侧栏', exact: true }).click()
      return page
        .getByRole('dialog', { name: '会话导航' })
        .getByRole('navigation', { name: '对话列表' })
    }

    let history = await openHistory()
    const active = () => history.locator('.conversation-item[aria-current="page"]')
    await active().filter({ hasText: '置顶丙' }).waitFor()
    const oldOrder = ['置顶丙', '置顶乙', '置顶甲', '普通会话']
    assert.deepEqual(await history.locator('.conversation-item').allTextContents(), oldOrder)
    const grip = history.getByRole('button', { name: '排序「置顶丙」', exact: true })
    await grip.and(page.locator(':not([aria-disabled="true"])')).hover()
    const target = await history.getByRole('button', { name: '置顶甲', exact: true }).boundingBox()
    await page.mouse.down()
    await page.mouse.move(target.x + 40, target.y + target.height - 3, { steps: 7 })
    await history.locator('[data-drop="after"]').waitFor()
    const committed = page.waitForResponse(
      (response) =>
        response.url().startsWith('app://desktop/') &&
        response.url().endsWith(`/${saved[2].id}/pin-order`) &&
        response.request().method() === 'PUT',
    )
    await page.mouse.up()
    const result = await committed
    assert.equal(result.status(), 200)
    assert.deepEqual(await result.json(), [saved[1], saved[0], saved[2], saved[3]])
    await history.getByText('「置顶丙」已移到置顶第 3 位', { exact: true }).waitFor()
    assert.equal(await active().textContent(), '置顶丙')

    await desktop.close()
    desktop = await launch()
    page = await desktop.firstWindow()
    page.setDefaultTimeout(5000)
    history = await openHistory()
    await active().filter({ hasText: '置顶丙' }).waitFor()
    assert.deepEqual(await history.locator('.conversation-item').allTextContents(), [
      '置顶乙',
      '置顶甲',
      '置顶丙',
      '普通会话',
    ])
  },
)
