import { expect, test } from './fixtures'

test('Ashore ships multi-size favicon and loads font subsets on demand', async ({ openApp }) => {
  const { page, api, input } = await openApp({ contextOptions: { colorScheme: 'light' } })
  await expect(page).toHaveTitle('Ashore')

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

  await input.fill('🚀 ✅ ⌘ ⌃ ā ─')
  const afterSymbolWoff2Count = await page.evaluate(async () => {
    await window.document.fonts.ready
    return performance.getEntriesByType('resource').filter(({ name }) => name.endsWith('.woff2'))
      .length
  })
  expect(afterSymbolWoff2Count).toBe(1)

  api.appendNextDelta("```ts\nconst message = '你好，龘'\n```")
  await input.fill('展示一段 TypeScript')
  await input.press('Enter')
  await expect(page.getByRole('article', { name: '助手回复' }).locator('pre code')).toBeVisible()
  await page.waitForFunction(() =>
    performance
      .getEntriesByType('resource')
      .some(({ name }) => name.includes('/assets/jetbrains-mono-')),
  )
})

test('Ashore restores sidebar width across reloads and recovers interrupted drags', async ({
  openApp,
}) => {
  const { page } = await openApp({
    contextOptions: { viewport: { width: 1280, height: 600 } },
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
})

test('Ashore applies 3-seed themes, contrast, and restores before React mounts in Web', async ({
  openApp,
}) => {
  const { page } = await openApp({
    contextOptions: {
      colorScheme: 'light',
    },
  })
  expect(await page.evaluate(() => typeof window.electronAPI)).toBe('undefined')
  const sampledBackground = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const canvas = window.document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = window.getComputedStyle(el).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return `rgb(${r}, ${g}, ${b})`
    })
  const shellColor = () => sampledBackground('body')
  const canvasColor = () => sampledBackground('[data-slot="chat-primary"]')
  expect(await shellColor()).toBe('rgb(245, 245, 245)')
  expect(await canvasColor()).toBe('rgb(255, 255, 255)')

  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByRole('link', { name: '通用', exact: true }).click()
  const mode = page.getByRole('group', { name: '显示模式', exact: true })
  const contrast = page.getByRole('group', { name: '对比度', exact: true })
  const darkPreset = page.getByRole('combobox', { name: '深色主题预设', exact: true })
  const darkTheme = page.locator('html.dark')

  await mode.getByRole('button', { name: '深色', exact: true }).click()
  await expect(darkTheme).toBeAttached()
  expect(await shellColor()).toBe('rgb(18, 18, 18)')
  expect(await canvasColor()).not.toBe('rgb(18, 18, 18)')

  await darkPreset.click()
  await page.getByRole('option', { name: '矿石海松青', exact: true }).click()
  await contrast.getByRole('button', { name: '增强', exact: true }).click()
  await expect(page.locator('html.dark[data-contrast="strong"]')).toBeAttached()
  expect(await shellColor()).toBe('rgb(22, 24, 24)')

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
  expect(await shellColor()).toBe('rgb(22, 24, 24)')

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
  expect(await shellColor()).toBe('rgb(245, 245, 245)')
  expect(await canvasColor()).toBe('rgb(255, 255, 255)')

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(darkTheme).toBeAttached()
  expect(await shellColor()).toBe('rgb(18, 18, 18)')
})

test('Ashore persists workbench split width and layout preset across reloads', async ({
  openApp,
}) => {
  const { page, api, input } = await openApp({
    contextOptions: { viewport: { width: 1280, height: 760 } },
  })
  api.appendNextDelta('# 工作台布局校验\n\n用于在真实构建产物中验证工作台宽度与预设跨刷新持久化。')
  await input.fill('生成一份架构文档')
  await input.press('Enter')
  await expect(page.getByRole('article', { name: '助手回复' })).toContainText('工作台布局校验')

  const toggle = page.getByRole('button', { name: '展开产物画布', exact: true })
  await expect(toggle).toBeEnabled()
  await toggle.click()

  const canvas = page.getByRole('complementary', { name: '产物画布', exact: true })
  await expect(canvas).toBeVisible()
  const handle = page.getByRole('separator', { name: '调整产物画布宽度', exact: true })
  await expect(handle).toHaveAttribute('aria-valuenow', '48')
  await handle.focus()
  await handle.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '51')

  await canvas.getByRole('button', { name: '切换工作台布局预设', exact: true }).click()
  await page.getByRole('menuitemradio', { name: /宽工作台/ }).click()
  await expect(page.locator('.desktop-sidebar-frame')).toHaveAttribute('data-collapsed', 'true')

  await page.reload()
  await expect(page.getByRole('article', { name: '助手回复' })).toContainText('工作台布局校验')
  await page.getByRole('button', { name: '展开产物画布', exact: true }).click()
  await expect(canvas).toBeVisible()
  await expect(page.locator('.desktop-sidebar-frame')).toHaveAttribute('data-collapsed', 'true')
  await expect(handle).toHaveAttribute('aria-valuenow', '62')

  await canvas.getByRole('button', { name: '切换工作台布局预设', exact: true }).click()
  await page.getByRole('menuitemradio', { name: /标准分栏/ }).click()
  await expect(handle).toHaveAttribute('aria-valuenow', '51')
})
