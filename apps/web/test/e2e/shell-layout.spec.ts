import type { Locator } from '@playwright/test'
import { expect, scrollHalfway, test } from './fixtures'

test('Ashore keeps chat and navigation usable at desktop and phone widths', async ({ openApp }) => {
  const { page, api, input } = await openApp({ contextOptions: { colorScheme: 'light' } })
  await page.setViewportSize({ width: 1440, height: 960 })

  const sidebar = page.getByRole('complementary', { name: '会话侧栏' })
  const composer = page.locator('.composer')
  const welcome = page.getByRole('heading', { name: '从哪里开始？' })
  await expect(page).toHaveTitle('Ashore')
  await page.waitForFunction(
    () =>
      (window.document.querySelector<SVGGraphicsElement>('.ashore-mark')?.getBBox().width ?? 0) > 0,
  )
  const emptyCircles = await page
    .locator('.welcome-heading .ashore-mark circle')
    .evaluateAll((circles) =>
      circles.map((circle) => window.getComputedStyle(circle).fill === 'none'),
    )
  expect(emptyCircles).toEqual([true, false])
  const railBrandCircles = await sidebar
    .locator('[data-slot="workspace-rail-brand"] .ashore-mark circle')
    .evaluateAll((circles) =>
      circles.map((circle) => window.getComputedStyle(circle).fill === 'none'),
    )
  expect(railBrandCircles).toEqual([true, false])

  const tabIcon = page.locator('link[rel="icon"]')
  await expect(tabIcon).toHaveAttribute('sizes', '16x16 32x32')
  const tabIconSizes = await tabIcon.evaluate(async (link) => {
    const response = await window.fetch((link as HTMLLinkElement).href)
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
  expect(tabIconSizes).toEqual([
    [16, 16, 16, 16],
    [32, 32, 32, 32],
  ])
  expect((await sidebar.boundingBox())!.width).toBe(288)
  const [heading, form] = await Promise.all([welcome.boundingBox(), composer.boundingBox()])
  expect(form!.width).toBe(736)
  expect(Math.abs(heading!.x + heading!.width / 2 - form!.x - form!.width / 2)).toBeLessThanOrEqual(
    1,
  )
  const initialFonts = await page.evaluate(async () => {
    await window.document.fonts.ready
    const assets = performance.getEntriesByType('resource').map(({ name }) => name)
    return {
      interCount: assets.filter((name) => name.includes('/assets/inter-latin-wght-normal-')).length,
      woff2Count: assets.filter((name) => name.endsWith('.woff2')).length,
      monoCount: assets.filter((name) => name.includes('/assets/jetbrains-mono-')).length,
    }
  })
  expect(initialFonts.interCount).toBe(1)
  expect(initialFonts.woff2Count).toBe(1)
  expect(initialFonts.monoCount).toBe(0)

  const spaceRail = sidebar.getByRole('navigation', { name: '空间导航', exact: true })
  await expect(spaceRail).toBeVisible()
  await expect(spaceRail.getByRole('button', { name: '全部对话', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(spaceRail.getByRole('button', { name: '已置顶', exact: true })).toBeVisible()
  const historyNav = sidebar.getByRole('navigation', { name: '对话列表' })
  await expect(historyNav.getByText('暂无对话', { exact: true })).toBeVisible()
  await expect(historyNav.locator('[data-slot="history-group"]')).toHaveCount(0)

  const focusStyles = () =>
    composer.evaluate((formEl) => {
      const style = window.getComputedStyle(formEl)
      return {
        border: style.borderTopColor,
        outlineStyle: style.outlineStyle,
        outline: style.outlineWidth,
        offset: style.outlineOffset,
      }
    })
  const settings = spaceRail.getByRole('link', { name: '设置', exact: true })
  await expect(settings).toBeVisible()
  await expect(sidebar.locator('.sidebar-footer')).toHaveCount(0)
  const widthHandle = page.getByRole('separator', { name: '侧栏宽度', exact: true })

  for (const mode of ['light', 'dark'] as const) {
    if (mode === 'dark') {
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('html.dark')).toBeAttached()
    }
    await input.blur()
    const idle = await focusStyles()
    await input.click()
    const clicked = await focusStyles()
    expect(clicked.border).not.toBe(idle.border)
    expect(clicked.outlineStyle).toBe('none')
    await widthHandle.focus()
    await expect(widthHandle).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(input).toBeFocused()
    const keyboard = await focusStyles()
    expect(keyboard.border).toBe(clicked.border)
    expect(keyboard.outlineStyle).toBe('solid')
    expect(keyboard.outline).toBe('2px')
    expect(keyboard.offset).toBe('2px')
  }
  await input.click()
  await input.press('End')
  expect((await focusStyles()).outlineStyle).toBe('none')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html:not(.dark)')).toBeAttached()

  await page.getByRole('button', { name: '梳理想法', exact: true }).click()
  await expect(input).toHaveValue('我有个想法，')
  await expect(input).toBeFocused()
  expect((await focusStyles()).outlineStyle).toBe('none')
  const oneLine = (await input.boundingBox())!.height
  await input.fill('第 1 行\n第 2 行\n第 3 行')
  const threeLineTop = (await composer.boundingBox())!.y
  await input.fill('第 1 行\n第 2 行\n第 3 行\n第 4 行')
  await expect(page.getByRole('button', { name: '梳理想法', exact: true })).toBeHidden()
  const fourLineTop = (await composer.boundingBox())!.y
  expect(Math.abs(fourLineTop - threeLineTop)).toBeLessThanOrEqual(24)
  await expect(welcome).toBeVisible()
  await input.fill('多行草稿\n'.repeat(20))
  expect((await input.boundingBox())!.height).toBeGreaterThan(oneLine)
  expect(await input.evaluate((field) => field.scrollHeight > field.clientHeight)).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  const toggle = page.getByRole('button', { name: '展开侧栏', exact: true })
  const drawer = page.getByRole('dialog', { name: '会话导航' })
  await expect(sidebar).toBeHidden()
  await toggle.click()
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(toggle).toBeFocused()
  await expect(input).toHaveValue('多行草稿\n'.repeat(20))
  await input.clear()
  await expect(page.getByRole('button', { name: '梳理想法', exact: true })).toBeVisible()

  await input.fill('🚀 ✅ ⌘ ⌃ ā ─')
  const afterSymbolWoff2Count = await page.evaluate(async () => {
    await window.document.fonts.ready
    return performance.getEntriesByType('resource').filter(({ name }) => name.endsWith('.woff2'))
      .length
  })
  expect(afterSymbolWoff2Count).toBe(1)

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const code = "const message = '你好，龘'\n"
  api.appendNextDelta(
    [
      '## 代码示例',
      '',
      '路径 `exports/年度定价.csv` 如下：',
      '',
      '```ts',
      code.trimEnd(),
      '```',
    ].join('\n'),
  )
  await input.fill('展示一段 TypeScript')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('展示一段 TypeScript\n')
  expect(api.runCount).toBe(0)
  await input.press('Enter')

  const reply = page.getByRole('article', { name: '助手回复' })
  const message = page.getByRole('article', { name: '你的消息' })
  await expect(reply.getByRole('heading', { name: '代码示例' })).toBeVisible()
  await expect(input).toBeFocused()
  const inlineCodeFont = await reply
    .locator(':not(pre) > code')
    .evaluate((element) => window.getComputedStyle(element).fontFamily)
  expect(inlineCodeFont).toMatch(/JetBrains Mono.*PingFang SC.*Microsoft YaHei/)
  const codeBlock = reply.locator('pre code')
  await expect(codeBlock).toHaveText(code)
  expect(
    await codeBlock.evaluate((element) => window.getComputedStyle(element).fontFamily),
  ).toMatch(/JetBrains Mono.*PingFang SC.*Microsoft YaHei/)
  await page.waitForFunction(() =>
    performance
      .getEntriesByType('resource')
      .some(({ name }) => name.includes('/assets/jetbrains-mono-')),
  )
  await reply.getByRole('button', { name: '复制代码', exact: true }).click()
  await expect(reply.getByText('已复制代码', { exact: true })).toBeVisible()
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(
    code,
  )
  await message.hover()
  await message.getByRole('button', { name: '复制消息', exact: true }).click()
  await expect(message.getByText('已复制消息', { exact: true })).toBeVisible()
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(
    '展示一段 TypeScript',
  )
  const box = (await composer.boundingBox())!
  const turnHeader = (await message.boundingBox())!
  expect(Math.abs(turnHeader.x + turnHeader.width - (box.x + box.width))).toBeLessThanOrEqual(1)
  expect(turnHeader.width).toBeGreaterThan(0)
  expect(turnHeader.x).toBeGreaterThanOrEqual(box.x - 1)
  expect(await page.evaluate(() => window.document.documentElement.scrollWidth)).toBe(390)
  // Global topbar degrades cleanly to non-overlapping flex layout at narrow 390px and 640px widths.
  for (const width of [390, 640]) {
    await page.setViewportSize({ width, height: 844 })
    const topBarMetrics = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>('[data-slot="app-topbar"]')!
      const leading = document.querySelector<HTMLElement>('[data-slot="app-topbar-leading"]')!
      const center = document.querySelector<HTMLElement>('[data-slot="app-topbar-center"]')!
      const trailing = document.querySelector<HTMLElement>('[data-slot="app-topbar-trailing"]')!
      return {
        scrollWidth: document.documentElement.scrollWidth,
        barHeight: bar.getBoundingClientRect().height,
        leadingRight: leading.getBoundingClientRect().right,
        centerLeft: center.getBoundingClientRect().left,
        centerRight: center.getBoundingClientRect().right,
        trailingLeft: trailing.getBoundingClientRect().left,
      }
    })
    expect(topBarMetrics.scrollWidth).toBe(width)
    expect(topBarMetrics.barHeight).toBe(40)
    expect(topBarMetrics.leadingRight).toBeLessThanOrEqual(topBarMetrics.centerLeft + 1)
    expect(topBarMetrics.centerRight).toBeLessThanOrEqual(topBarMetrics.trailingLeft + 1)
  }
})

test('Ashore can send a long draft with attachments in a 390 px short window', async ({
  openApp,
}) => {
  const { page, api, input } = await openApp({
    contextOptions: {
      colorScheme: 'dark',
      viewport: { width: 390, height: 460 },
    },
  })
  await expect(page.locator('html.dark')).toBeAttached()
  const draft = ['短窗发送验证', ...Array.from({ length: 20 }, () => '换行后的长草稿')].join('\n')
  await input.fill(draft)
  const files = Array.from({ length: 4 }, (_, index) => ({
    name: `需要在短窗里核对的附件 ${index + 1}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from(String(index + 1)),
  }))
  await page.getByLabel('选择附件', { exact: true }).setInputFiles(files)
  const attachments = page.getByRole('list', { name: '待发送附件', exact: true })
  await expect(attachments.getByRole('listitem')).toHaveCount(4)
  await input.press('Shift+Tab')
  await expect(attachments.getByRole('button').last()).toBeFocused()
  expect(await attachments.evaluate((list) => list.scrollLeft > 0)).toBe(true)
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  expect(await input.evaluate((field) => field.scrollHeight > field.clientHeight)).toBe(true)
  await expect(page.getByRole('button', { name: '梳理想法', exact: true })).toHaveCount(0)
  const sendButton = page.getByRole('button', { name: '发送消息', exact: true })
  expect(
    await sendButton.evaluate((button) => {
      const { top, bottom, left, width, height } = button.getBoundingClientRect()
      return (
        top >= 0 &&
        bottom <= window.innerHeight &&
        button.contains(window.document.elementFromPoint(left + width / 2, top + height / 2))
      )
    }),
  ).toBe(true)
  await sendButton.click()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByRole('list', { name: '附件' }),
  ).toBeVisible()
  expect(api.lastRequest?.message).toBe(draft)
  expect(api.lastRequest?.attachments?.length).toBe(4)
})

test('Ashore restores sidebar width, history scroll and search focus', async ({ openApp }) => {
  const { page, sidebar: history } = await openApp({
    contextOptions: { viewport: { width: 1280, height: 600 } },
  })
  await page.evaluate(async () => {
    const base = '/api/v1/conversations'
    const headers = { 'Content-Type': 'application/json' }
    for (let index = 1; index <= 26; index++) {
      const response = await fetch(base, { method: 'POST', headers, body: '{}' })
      const { id } = (await response.json()) as { id: string }
      await fetch(`${base}/${id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ title: `记录 ${index}` }),
      })
    }
  })

  const rail = page.getByRole('complementary', { name: '会话侧栏', exact: true })
  const handle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
  const width = (pixels: number) => handle.and(page.locator(`[aria-valuenow="${pixels}"]`))
  async function startResize() {
    await handle.hover()
    const box = (await handle.boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    return point
  }

  const composeButton = rail
    .locator('[data-slot="workspace-rail"]')
    .getByRole('button', { name: '新建对话', exact: true })
  await expect(composeButton).toBeVisible()
  const initialComposeBox = (await composeButton.boundingBox())!

  await expect(width(236)).toBeVisible()
  await handle.press('ArrowRight')
  await expect(width(252)).toBeVisible()
  const pointer = await startResize()
  await page.mouse.move(pointer.x + 48, pointer.y, { steps: 5 })
  await page.mouse.up()
  await expect(width(300)).toBeVisible()
  await page.reload()
  await expect(width(300)).toBeVisible()
  expect((await rail.boundingBox())!.width).toBe(352)

  const rowTypography = (row: Locator) =>
    row.evaluate((element) => {
      const { fontFamily, fontSize, lineHeight } = window.getComputedStyle(element)
      return { fontFamily, fontSize, lineHeight }
    })
  expect(
    await rowTypography(history.getByRole('button', { name: '记录 26', exact: true })),
  ).toEqual(await rowTypography(history.getByRole('button', { name: '记录 25', exact: true })))
  await expect(composeButton).toBeVisible()
  expect(await composeButton.boundingBox()).toEqual(initialComposeBox)

  await handle.press('Home')
  await expect(width(200)).toBeVisible()
  await handle.press('End')
  await expect(width(360)).toBeVisible()
  await page.setViewportSize({ width: 820, height: 600 })
  await expect(width(208)).toBeVisible()
  const limited = await startResize()
  await page.mouse.move(limited.x + 30, limited.y)
  await page.mouse.up()
  await page.setViewportSize({ width: 1280, height: 600 })
  await expect(width(360)).toBeVisible()
  const canceled = await startResize()
  await page.mouse.move(canceled.x - 50, canceled.y)
  await expect(width(310)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(width(360)).toBeVisible()
  const interrupted = await startResize()
  await page.mouse.move(interrupted.x - 40, interrupted.y)
  await expect(width(320)).toBeVisible()
  await page.setViewportSize({ width: 820, height: 600 })
  await expect(width(208)).toBeVisible()
  await page.mouse.up()
  await page.setViewportSize({ width: 1280, height: 600 })
  await expect(width(360)).toBeVisible()
  await handle.dblclick()
  await expect(width(236)).toBeVisible()

  const open = page.getByRole('button', { name: '展开侧栏', exact: true })
  const close = page.getByRole('button', { name: '收起侧栏', exact: true })
  const searchButton = page.getByRole('button', { name: '搜索对话', exact: true })
  const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索对话标题', exact: true })
  const results = palette.getByRole('listbox', { name: '对话搜索结果', exact: true })
  const row = (name: string) => history.getByRole('button', { name, exact: true })
  await expect(row('记录 26')).toBeVisible()
  expect((await handle.boundingBox())!.x).toBeGreaterThanOrEqual(
    await history.evaluate((list) => list.getBoundingClientRect().right),
  )

  const top = await scrollHalfway(history)
  const scrollTop = () =>
    page.locator('nav[aria-label="对话列表"]').evaluate((list) => list.scrollTop)
  await searchButton.click()
  await expect(search).toBeFocused()
  const fullPaletteBox = await palette.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }))
  expect(fullPaletteBox.width).toBe(640)
  expect(fullPaletteBox.height).toBeGreaterThanOrEqual(360)
  await search.fill('记录 19')
  await expect(results.getByRole('option', { name: '记录 19', exact: true })).toBeVisible()
  await expect(results.getByRole('option', { name: '记录 26', exact: true })).toHaveCount(0)
  const filteredPaletteBox = await palette.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }))
  expect(filteredPaletteBox.width).toBe(640)
  expect(filteredPaletteBox.height).toBeGreaterThanOrEqual(360)
  await palette.getByRole('button', { name: '清除搜索词', exact: true }).click()
  await expect(results.getByRole('option', { name: '记录 26', exact: true })).toBeVisible()
  expect(await scrollTop()).toBe(top)
  await search.fill('没有此会话')
  await palette.getByRole('button', { name: '清除搜索', exact: true }).click()
  await search.press('Escape')
  await expect(palette).toBeHidden()
  await expect(searchButton).toBeFocused()
  expect(await scrollTop()).toBe(top)

  // Global Web shortcuts: Ctrl+K (palette), Ctrl+B (sidebar), Ctrl+Shift+O (new draft), Ctrl+, (settings).
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await search.fill('记录 19')
  await search.press('Enter')
  await expect(palette).toBeHidden()
  await expect(page.getByRole('heading', { name: '记录 19', exact: true })).toBeVisible()
  await page.keyboard.press('Control+b')
  await expect(open).toBeFocused()
  expect(await composeButton.boundingBox()).toEqual(initialComposeBox)
  await page.keyboard.press('Control+b')
  await expect(close).toBeFocused()
  expect(await composeButton.boundingBox()).toEqual(initialComposeBox)
  expect(await scrollTop()).toBe(top)
  await page.keyboard.press('Control+Shift+O')
  await expect(page.getByRole('heading', { name: '从哪里开始？', exact: true })).toBeVisible()
  await page.keyboard.press('Control+,')
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect(
    settingsDialog.getByRole('heading', { name: '模型', exact: true, level: 1 }),
  ).toBeVisible()
  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect(settingsDialog).toBeHidden()
  await expect(row('记录 26')).toBeVisible()
  expect(await scrollTop()).toBe(top)

  await page.setViewportSize({ width: 390, height: 600 })
  await open.click()
  const drawer = page.getByRole('dialog', { name: '会话导航' })
  await expect(drawer.getByRole('navigation', { name: '空间导航', exact: true })).toBeVisible()
  await expect(history).toBeVisible()
  expect(await scrollTop()).toBe(top)
  // Switching rail scope inside narrow drawer keeps drawer open.
  await drawer.getByRole('button', { name: '已置顶', exact: true }).click()
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: '全部对话', exact: true }).click()
  await expect(drawer).toBeVisible()
  expect(await scrollTop()).toBe(top)
  await searchButton.click()
  await expect(search).toBeFocused()
  await search.fill('记录 19')
  await expect(results.getByRole('option', { name: '记录 19', exact: true })).toBeVisible()
  await search.press('Escape')
  await expect(palette).toBeHidden()
  await expect(searchButton).toBeFocused()
  expect(await scrollTop()).toBe(top)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await drawer.evaluate((panel) => window.getComputedStyle(panel).transitionDuration)).toBe(
    '0s',
  )
  await drawer.getByRole('button', { name: '收起侧栏', exact: true }).click()
  await expect(drawer).toBeHidden()
})

test('Ashore applies 3-seed themes, contrast, and restores before React mounts in Web', async ({
  openApp,
}) => {
  const { page, input } = await openApp({
    contextOptions: {
      colorScheme: 'light',
    },
  })
  expect(await page.evaluate(() => typeof window.electronAPI)).toBe('undefined')
  const canvasColor = () =>
    page.locator('body').evaluate((body) => window.getComputedStyle(body).backgroundColor)
  expect(await canvasColor()).toBe('rgb(255, 255, 255)')
  expect(await input.evaluate((field) => window.getComputedStyle(field).fontSize)).toBe('15px')
  expect(
    await page.evaluate(() => {
      const style = window.getComputedStyle(document.documentElement)
      return { weight: style.fontSynthesisWeight, style: style.fontSynthesisStyle }
    }),
  ).toEqual({ weight: 'none', style: 'auto' })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByRole('link', { name: '通用', exact: true }).click()
  const mode = page.getByRole('group', { name: '显示模式', exact: true })
  const contrast = page.getByRole('group', { name: '对比度', exact: true })
  const darkPreset = page.getByRole('combobox', { name: '深色主题预设', exact: true })
  const darkTheme = page.locator('html.dark')

  await mode.getByRole('button', { name: '深色', exact: true }).click()
  await expect(darkTheme).toBeAttached()
  expect(await canvasColor()).toBe('rgb(18, 18, 18)')

  await darkPreset.click()
  await page.getByRole('option', { name: '矿石海松青', exact: true }).click()
  await contrast.getByRole('button', { name: '增强', exact: true }).click()
  await expect(page.locator('html.dark[data-contrast="strong"]')).toBeAttached()
  expect(await canvasColor()).toBe('rgb(22, 24, 24)')

  const hover = await darkTheme.evaluate((el) => el.style.getPropertyValue('--seed-primary-hover'))
  expect(hover).toMatch(/^#[0-9a-f]{6}$/)
  let preReactTheme: {
    dark: boolean
    contrast: string | undefined
    seedBg: string
    hover: string
  } | null = null
  await page.route('**/assets/index-*.js', async (route) => {
    preReactTheme = await page.evaluate(() => ({
      dark: document.documentElement.classList.contains('dark'),
      contrast: document.documentElement.dataset.contrast,
      seedBg: document.documentElement.style.getPropertyValue('--seed-bg'),
      hover: document.documentElement.style.getPropertyValue('--seed-primary-hover'),
    }))
    await route.continue()
  })
  await page.reload()
  await page.unroute('**/assets/index-*.js')
  expect(preReactTheme).toEqual({ dark: true, contrast: 'strong', seedBg: '#161818', hover })
  await expect(page.locator('html.dark[data-contrast="strong"]')).toBeAttached()
  await expect(mode.getByRole('button', { name: '深色', exact: true, pressed: true })).toBeVisible()
  await expect(darkPreset).toHaveText('矿石海松青')
  expect(await canvasColor()).toBe('rgb(22, 24, 24)')

  await page.getByRole('button', { name: '恢复默认外观', exact: true }).click()
  await expect(page.locator('html:not(.dark):not([data-contrast])')).toBeAttached()
  await expect(
    mode.getByRole('button', { name: '跟随系统', exact: true, pressed: true }),
  ).toBeVisible()
  await expect(page.getByRole('combobox', { name: '浅色主题预设', exact: true })).toHaveText(
    '默认极简',
  )
  await page
    .getByRole('group', { name: '编辑的主题模式', exact: true })
    .getByRole('button', { name: '深色主题', exact: true })
    .click()
  await expect(darkPreset).toHaveText('默认极简')
  expect(await canvasColor()).toBe('rgb(255, 255, 255)')

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(darkTheme).toBeAttached()
  expect(await canvasColor()).toBe('rgb(18, 18, 18)')
})
