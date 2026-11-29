import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { cacheDir, createBrowserHarness, scrollHalfway } from '../helpers/browser.mjs'

const { fixture, origin } = createBrowserHarness()

test(
  'Athena keeps chat and navigation usable at desktop and phone widths',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input } = await fixture(t, undefined, { colorScheme: 'light' })
    await page.setViewportSize({ width: 1440, height: 960 })
    const output = cacheDir
    await mkdir(output, { recursive: true })
    const sidebar = page.getByRole('complementary', { name: '会话侧栏' })
    const composer = page.locator('.composer')
    const welcome = page.getByRole('heading', { name: '从哪里开始？' })
    assert.equal(await page.title(), 'Athena')
    await page.waitForFunction(
      () => window.document.querySelector('.athena-mark')?.getBBox().width > 0,
    )
    const emptyCircles = await page
      .locator('.athena-mark circle')
      .evaluateAll((circles) =>
        circles.map((circle) => window.getComputedStyle(circle).fill === 'none'),
      )
    assert.deepEqual(emptyCircles, [true, false])
    const tabIcon = page.locator('link[rel="icon"]')
    assert.equal(await tabIcon.getAttribute('sizes'), '16x16 32x32')
    const tabIconSizes = await tabIcon.evaluate(async (link) => {
      const response = await window.fetch(link.href)
      if (!response.ok) throw new Error(`Favicon request failed: ${response.status}`)
      const directory = new DataView(await response.arrayBuffer())
      if (directory.getUint16(2, true) !== 1) throw new Error('Expected a Windows icon')
      return Array.from({ length: directory.getUint16(4, true) }, (_, index) => {
        const entry = 6 + index * 16
        const png = directory.getUint32(entry + 12, true)
        return [
          directory.getUint8(entry),
          directory.getUint8(entry + 1),
          directory.getUint32(png + 16),
          directory.getUint32(png + 20),
        ]
      })
    })
    assert.deepEqual(tabIconSizes, [
      [16, 16, 16, 16],
      [32, 32, 32, 32],
    ])
    assert.equal((await sidebar.boundingBox()).width, 232)
    const [heading, form] = await Promise.all([welcome.boundingBox(), composer.boundingBox()])
    assert.equal(form.width, 736)
    assert.ok(Math.abs(heading.x + heading.width / 2 - form.x - form.width / 2) <= 1)
    assert.deepEqual(
      await page.evaluate(async () => {
        await window.document.fonts.ready
        const assets = performance.getEntriesByType('resource').map(({ name }) => name)
        return {
          subset: assets.some((name) => name.includes('/assets/athena-han-sans-ui-')),
          fallback: assets.some((name) => name.includes('/assets/source-han-sans-cn-vf-')),
        }
      }),
      { subset: true, fallback: false },
    )
    await page.screenshot({ path: join(output, 'athena-web-home.png') })
    await sidebar.getByRole('img', { name: 'Athena', exact: true }).waitFor()
    const historyNav = sidebar.getByRole('navigation', { name: '对话列表' })
    await historyNav.getByText('暂无对话', { exact: true }).waitFor()
    assert.equal(await historyNav.locator('.history-group').count(), 0)
    const focusStyles = () =>
      composer.evaluate((form) => {
        const style = window.getComputedStyle(form)
        return {
          border: style.borderTopColor,
          outlineStyle: style.outlineStyle,
          outline: style.outlineWidth,
          offset: style.outlineOffset,
        }
      })
    const footer = sidebar.locator('.sidebar-footer')
    const settings = footer.getByRole('link', { name: '设置', exact: true })
    await settings.waitFor()
    assert.equal(await footer.getByRole('link').count(), 1)
    assert.equal(await footer.getByRole('button').count(), 0)
    const widthHandle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
    for (const mode of ['light', 'dark']) {
      if (mode === 'dark') {
        await page.emulateMedia({ colorScheme: 'dark' })
        await page.locator('html.dark').waitFor()
      }
      await input.blur()
      const idle = await focusStyles()
      await input.click()
      const clicked = await focusStyles()
      assert.notEqual(clicked.border, idle.border)
      assert.equal(clicked.outlineStyle, 'none')
      await settings.focus()
      await page.keyboard.press('Tab')
      await widthHandle.and(page.locator(':focus')).waitFor()
      await page.keyboard.press('Tab')
      await input.and(page.locator(':focus')).waitFor()
      const keyboard = await focusStyles()
      assert.equal(keyboard.border, clicked.border)
      assert.equal(keyboard.outlineStyle, 'solid')
      assert.equal(keyboard.outline, '2px')
      assert.equal(keyboard.offset, '2px')
    }
    await page.screenshot({ path: join(output, 'athena-web-home-dark.png') })
    await input.click()
    await input.press('End')
    assert.equal((await focusStyles()).outlineStyle, 'none')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html:not(.dark)').waitFor()

    await page.getByRole('button', { name: '梳理想法', exact: true }).click()
    assert.equal(await input.inputValue(), '我有个想法，')
    assert.ok(await input.evaluate((field) => field.ownerDocument.activeElement === field))
    assert.equal((await focusStyles()).outlineStyle, 'none')
    const oneLine = (await input.boundingBox()).height
    await input.fill('第 1 行\n第 2 行\n第 3 行')
    const threeLineTop = (await composer.boundingBox()).y
    await input.fill('第 1 行\n第 2 行\n第 3 行\n第 4 行')
    await page.getByRole('button', { name: '梳理想法', exact: true }).waitFor({ state: 'hidden' })
    const fourLineTop = (await composer.boundingBox()).y
    assert.ok(Math.abs(fourLineTop - threeLineTop) <= 24)
    assert.ok(await welcome.isVisible())
    await input.fill('多行草稿\n'.repeat(20))
    assert.ok((await input.boundingBox()).height > oneLine)
    assert.ok(await input.evaluate((field) => field.scrollHeight > field.clientHeight))

    await page.setViewportSize({ width: 390, height: 844 })
    const toggle = page.getByRole('button', { name: '展开侧栏', exact: true })
    const drawer = page.getByRole('dialog', { name: '会话导航' })
    await sidebar.waitFor({ state: 'hidden' })
    await toggle.click()
    await drawer.waitFor()
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    assert.ok(await toggle.evaluate((button) => button.ownerDocument.activeElement === button))
    assert.equal(await input.inputValue(), '多行草稿\n'.repeat(20))
    await input.clear()
    await page.getByRole('button', { name: '梳理想法', exact: true }).waitFor()
    await page.screenshot({ path: join(output, 'athena-web-home-mobile.png') })

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    const code = "const message = '你好，龘'\n"
    api.appendNextDelta(['## 代码示例', '', '```ts', code.trimEnd(), '```'].join('\n'))
    await input.fill('展示一段 TypeScript')
    await input.press('Shift+Enter')
    assert.equal(await input.inputValue(), '展示一段 TypeScript\n')
    assert.equal(api.runCount, 0)
    await input.press('Enter')
    const reply = page.getByRole('article', { name: '助手回复' })
    const message = page.getByRole('article', { name: '你的消息' })
    await reply.getByRole('heading', { name: '代码示例' }).waitFor()
    await input.and(page.locator(':focus')).waitFor()
    const codeBlock = reply.locator('pre code')
    assert.equal(await codeBlock.textContent(), code)
    assert.match(
      await codeBlock.evaluate((element) => window.getComputedStyle(element).fontFamily),
      /JetBrains Mono.*Athena Han Sans UI.*Source Han Sans CN/,
    )
    await page.waitForFunction(() =>
      performance
        .getEntriesByType('resource')
        .some(({ name }) => name.includes('/assets/source-han-sans-cn-vf-')),
    )
    await reply.getByRole('button', { name: '复制代码', exact: true }).click()
    await reply.getByText('已复制代码', { exact: true }).waitFor()
    assert.equal(
      (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'),
      code,
    )
    await message.hover()
    await message.getByRole('button', { name: '复制消息', exact: true }).click()
    await message.getByText('已复制消息', { exact: true }).waitFor()
    assert.equal(
      (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'),
      '展示一段 TypeScript',
    )
    const box = await composer.boundingBox()
    const bubble = await message.locator('.message-content').boundingBox()
    assert.ok(Math.abs(bubble.x + bubble.width - box.x - box.width) <= 1)
    assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth), 390)
    await page.screenshot({ path: join(output, 'athena-web-chat-mobile.png') })
  },
)

test('Athena can send a long draft with attachments in a 390 px short window', async (t) => {
  const { page, api, input } = await fixture(t, undefined, {
    colorScheme: 'dark',
    viewport: { width: 390, height: 460 },
  })
  await page.locator('html.dark').waitFor()
  const draft = ['短窗发送验证', ...Array.from({ length: 20 }, () => '换行后的长草稿')].join('\n')
  await input.fill(draft)
  const files = Array.from({ length: 4 }, (_, index) => ({
    name: `需要在短窗里核对的附件 ${index + 1}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from(String(index + 1)),
  }))
  await page.getByLabel('选择附件', { exact: true }).setInputFiles(files)
  const attachments = page.getByRole('list', { name: '待发送附件', exact: true })
  await attachments.getByRole('listitem').last().waitFor()
  assert.equal(await attachments.getByRole('listitem').count(), 4)
  await input.press('Shift+Tab')
  await attachments.getByRole('button').last().and(page.locator(':focus')).waitFor()
  assert.ok(await attachments.evaluate((list) => list.scrollLeft > 0))
  await page.keyboard.press('Tab')
  await input.and(page.locator(':focus')).waitFor()
  assert.ok(await input.evaluate((field) => field.scrollHeight > field.clientHeight))
  assert.equal(await page.getByRole('button', { name: '梳理想法', exact: true }).count(), 0)
  const send = page.getByRole('button', { name: '发送消息', exact: true })
  assert.ok(
    await send.evaluate((button) => {
      const { top, bottom, left, width, height } = button.getBoundingClientRect()
      return (
        top >= 0 &&
        bottom <= window.innerHeight &&
        button.contains(window.document.elementFromPoint(left + width / 2, top + height / 2))
      )
    }),
  )
  const output = cacheDir
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: join(output, 'athena-web-writing-mobile-dark.png') })
  await send.click()
  await page
    .getByRole('article', { name: '你的消息' })
    .getByRole('list', { name: '附件' })
    .waitFor()
  assert.equal(api.lastRequest.message, draft)
  assert.equal(api.lastRequest.attachments.length, 4)
})

test(
  'Athena restores sidebar width, history scroll and search focus',
  { timeout: 30_000 },
  async (t) => {
    const { page, sidebar: history } = await fixture(t, undefined, {
      viewport: { width: 1280, height: 600 },
    })
    await page.evaluate(async () => {
      const base = '/api/v1/conversations'
      const headers = { 'Content-Type': 'application/json' }
      for (let index = 1; index <= 26; index++) {
        const { id } = await (await fetch(base, { method: 'POST', headers, body: '{}' })).json()
        await fetch(base + '/' + id, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ title: `记录 ${index}` }),
        })
      }
    })
    const rail = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    const handle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
    const width = (pixels) => handle.and(page.locator(`[aria-valuenow="${pixels}"]`))
    async function startResize() {
      await handle.hover()
      const box = await handle.boundingBox()
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await page.mouse.move(point.x, point.y)
      await page.mouse.down()
      return point
    }
    await width(232).waitFor()
    await handle.press('ArrowRight')
    await width(248).waitFor()
    const pointer = await startResize()
    await page.mouse.move(pointer.x + 52, pointer.y, { steps: 5 })
    await page.mouse.up()
    await width(300).waitFor()
    await page.reload()
    await width(300).waitFor()
    assert.equal((await rail.boundingBox()).width, 300)
    const rowStyle = (row) =>
      row.evaluate((element) => {
        const { fontFamily, fontSize, fontWeight, lineHeight, minHeight } =
          window.getComputedStyle(element)
        return { fontFamily, fontSize, fontWeight, lineHeight, minHeight }
      })
    assert.deepEqual(
      await rowStyle(rail.getByRole('button', { name: '新建对话', exact: true })),
      await rowStyle(history.getByRole('button', { name: '记录 25', exact: true })),
    )
    await handle.press('Home')
    await width(200).waitFor()
    await handle.press('End')
    await width(400).waitFor()
    await page.setViewportSize({ width: 820, height: 600 })
    await width(260).waitFor()
    const limited = await startResize()
    await page.mouse.move(limited.x + 30, limited.y)
    await page.mouse.up()
    await page.setViewportSize({ width: 1280, height: 600 })
    await width(400).waitFor()
    const canceled = await startResize()
    await page.mouse.move(canceled.x - 50, canceled.y)
    await width(350).waitFor()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await width(400).waitFor()
    await handle.dblclick()
    await width(232).waitFor()

    const open = page.getByRole('button', { name: '展开侧栏', exact: true })
    const close = page.getByRole('button', { name: '收起侧栏', exact: true })
    const focused = page.locator(':focus')
    const searchButton = page.getByRole('button', { name: '搜索对话', exact: true })
    const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
    const search = palette.getByRole('combobox', { name: '搜索对话标题', exact: true })
    const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
    const row = (name) => history.getByRole('button', { name, exact: true })
    await row('记录 26').waitFor()
    assert.ok(
      (await handle.boundingBox()).x >=
        (await history.evaluate((list) => list.getBoundingClientRect().right)),
    )
    const top = await scrollHalfway(history)
    const scrollTop = () => history.evaluate((list) => list.scrollTop)
    await searchButton.click()
    await search.and(focused).waitFor()
    const fullPaletteBox = await palette.evaluate((el) => ({
      width: el.offsetWidth,
      height: el.offsetHeight,
    }))
    assert.equal(fullPaletteBox.width, 640)
    assert.ok(fullPaletteBox.height >= 360)
    await search.fill('记录 19')
    await results.getByRole('option', { name: '记录 19', exact: true }).waitFor()
    assert.equal(await results.getByRole('option', { name: '记录 26', exact: true }).count(), 0)
    const filteredPaletteBox = await palette.evaluate((el) => ({
      width: el.offsetWidth,
      height: el.offsetHeight,
    }))
    assert.equal(filteredPaletteBox.width, 640)
    assert.ok(filteredPaletteBox.height >= 360)
    await mkdir(cacheDir, { recursive: true })
    await page.screenshot({ path: join(cacheDir, 'athena-web-chat-search.png') })
    await palette.getByRole('button', { name: '清除搜索词', exact: true }).click()
    await results.getByRole('option', { name: '记录 26', exact: true }).waitFor()
    assert.equal(await scrollTop(), top)
    await search.fill('没有此会话')
    await palette.getByRole('button', { name: '清除搜索', exact: true }).click()
    await search.press('Escape')
    await palette.waitFor({ state: 'hidden' })
    await searchButton.and(focused).waitFor()
    assert.equal(await scrollTop(), top)

    // Global desktop shortcuts: Ctrl+K (palette), Ctrl+B (sidebar), Ctrl+N (new draft), Ctrl+, (settings).
    await page.keyboard.press('Control+k')
    await search.and(focused).waitFor()
    await search.fill('记录 19')
    await search.press('Enter')
    await palette.waitFor({ state: 'hidden' })
    await page.getByRole('heading', { name: '记录 19', exact: true }).waitFor()
    await page.keyboard.press('Control+b')
    await open.and(focused).waitFor()
    await page.keyboard.press('Control+b')
    await close.and(focused).waitFor()
    assert.equal(await scrollTop(), top)
    await page.keyboard.press('Control+n')
    await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
    await page.keyboard.press('Control+,')
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
    await row('记录 26').waitFor()
    assert.equal(await scrollTop(), top)

    await page.setViewportSize({ width: 390, height: 600 })
    await open.click()
    await history.waitFor()
    assert.equal(await scrollTop(), top)
    await searchButton.click()
    await search.and(focused).waitFor()
    await search.fill('记录 19')
    await results.getByRole('option', { name: '记录 19', exact: true }).waitFor()
    const drawer = page.getByRole('dialog', { name: '会话导航' })
    await search.press('Escape')
    await palette.waitFor({ state: 'hidden' })
    await searchButton.and(focused).waitFor()
    assert.equal(await scrollTop(), top)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await drawer.evaluate((panel) => window.getComputedStyle(panel).transitionDuration),
      '0s',
    )
    await drawer.getByRole('button', { name: '收起侧栏', exact: true }).click()
    await drawer.waitFor({ state: 'hidden' })
  },
)

test(
  'Athena uses fixed colors and restores its display mode in Web',
  { timeout: 30_000 },
  async (t) => {
    const { page, input } = await fixture(t, undefined, {
      colorScheme: 'light',
      storageState: {
        cookies: [],
        origins: [
          {
            origin: origin(),
            localStorage: [
              {
                name: 'learn-electron.appearance.v1',
                value: JSON.stringify({ palette: 'clay', textSize: 'large', density: 'compact' }),
              },
            ],
          },
        ],
      },
    })
    assert.equal(await page.evaluate(() => typeof window.electronAPI), 'undefined')
    const canvasColor = () =>
      page.locator('body').evaluate((body) => window.getComputedStyle(body).backgroundColor)
    assert.equal(await canvasColor(), 'rgb(253, 253, 253)')
    assert.equal(await input.evaluate((field) => window.getComputedStyle(field).fontSize), '16px')
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('link', { name: '外观', exact: true }).click()
    const mode = page.getByRole('group', { name: '显示模式', exact: true })
    const darkTheme = page.locator('html.dark')
    await mode.getByRole('button', { name: '深色', exact: true }).click()
    assert.equal(await page.getByRole('group', { name: /主题预设|对话字号|消息密度/ }).count(), 0)
    await darkTheme.waitFor()
    assert.equal(await canvasColor(), 'rgb(31, 31, 31)')
    await page.reload()
    await darkTheme.waitFor()
    await mode.getByRole('button', { name: '深色', exact: true, pressed: true }).waitFor()
    await page.getByRole('button', { name: '恢复默认' }).click()
    await page.locator('html:not(.dark)').waitFor()
    await mode.getByRole('button', { name: '跟随系统', exact: true, pressed: true }).waitFor()
    await page.emulateMedia({ colorScheme: 'dark' })
    await darkTheme.waitFor()
  },
)
