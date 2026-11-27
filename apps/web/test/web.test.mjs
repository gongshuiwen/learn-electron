import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { observeDraftSaves } from '../../../scripts/test/helpers/draft-saves.mjs'
import { fakeApi } from './fake-api.mjs'

let server
let browser
let serveAgentEvents

before(async () => {
  server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    build: { outDir: fileURLToPath(new URL('../../../out/web/', import.meta.url)) },
    preview: { port: 0, host: '127.0.0.1' },
    plugins: [
      {
        name: 'agent-events-fixture',
        configurePreviewServer({ middlewares }) {
          middlewares.use(agentEventsPath, (_request, response, next) => {
            if (serveAgentEvents) serveAgentEvents(response)
            else next()
          })
        },
      },
    ],
  })
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' })
})

after(async () => {
  await browser?.close()
  if (server) {
    await new Promise((resolve, reject) =>
      server.httpServer.close((error) => (error ? reject(error) : resolve())),
    )
  }
})

async function fixture(t, configure = () => {}, contextOptions, preparePage) {
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  const api = fakeApi()
  configure(api)
  await page.route('**/api/v1/**', (route) => api.handle(route))
  await preparePage?.(page)
  await page.goto(server.resolvedUrls.local[0])
  await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
  return {
    page,
    api,
    input: page.getByRole('textbox', { name: '发送消息', exact: true }),
    sidebar: page.getByRole('navigation', { name: '对话列表' }),
  }
}

async function send(page, message) {
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
}

async function blockDraftStorageOnLoad(page) {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('draft-storage-restored')) return
    const open = window.indexedDB.open
    window.indexedDB.open = function (name, ...args) {
      if (name === 'learn-electron.chat-drafts')
        throw new DOMException('测试草稿存储不可用', 'InvalidStateError')
      return open.call(this, name, ...args)
    }
    window.restoreDraftStorage = () => {
      window.indexedDB.open = open
      window.sessionStorage.setItem('draft-storage-restored', 'true')
    }
  })
}

async function conversationAction(page, name) {
  await page.getByRole('button', { name: '对话操作', exact: true }).click()
  await page.getByRole('button', { name, exact: true }).click()
}

async function rename(page, title) {
  await conversationAction(page, '重命名对话')
  await page.getByRole('textbox', { name: '对话标题' }).fill(title)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByRole('textbox', { name: '对话标题' }).waitFor({ state: 'hidden' })
}

const catalogPath = '/api/v1/model-providers/account-a/models'

test(
  'Athena keeps chat and navigation usable at desktop and phone widths',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input } = await fixture(t, undefined, { colorScheme: 'light' })
    await page.setViewportSize({ width: 1440, height: 960 })
    const output = fileURLToPath(new URL('../../../.cache/', import.meta.url))
    await mkdir(output, { recursive: true })
    const sidebar = page.getByRole('complementary', { name: '会话侧栏' })
    const composer = page.locator('.composer')
    const welcome = page.getByRole('heading', { name: '从哪里开始？' })
    assert.equal(await page.title(), 'Athena')
    await page.waitForFunction(
      () => window.document.querySelector('.athena-mark')?.getBBox().width > 0,
    )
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
    await input.fill('多行草稿\n'.repeat(20))
    assert.ok((await input.boundingBox()).height > oneLine)
    assert.ok(await input.evaluate((field) => field.scrollHeight > field.clientHeight))

    await page.setViewportSize({ width: 390, height: 844 })
    const toggle = page.getByRole('button', { name: '打开侧栏', exact: true })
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
  const output = fileURLToPath(new URL('../../../.cache/', import.meta.url))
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
      await rowStyle(history.getByRole('button', { name: '记录 26', exact: true })),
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

    const open = page.getByRole('button', { name: '打开侧栏', exact: true })
    const close = page.getByRole('button', { name: '收起侧栏', exact: true })
    const focused = page.locator(':focus')
    const searchButton = page.getByRole('button', { name: '搜索对话', exact: true })
    const search = page.getByRole('searchbox', { name: '搜索对话标题', exact: true })
    const row = (name) => history.getByRole('button', { name, exact: true })
    await row('记录 26').waitFor()
    assert.ok(
      (await handle.boundingBox()).x >=
        (await history.evaluate((list) => list.getBoundingClientRect().right)),
    )
    const top = await scrollHalfway(history)
    const scrollTop = () => history.evaluate((list) => list.scrollTop)
    await searchButton.click()
    await search.fill('记录 19')
    await row('记录 19').waitFor()
    await row('记录 26').waitFor({ state: 'hidden' })
    assert.equal(await scrollTop(), 0)
    await page.getByRole('button', { name: '清除搜索词', exact: true }).click()
    await row('记录 26').waitFor()
    assert.equal(await scrollTop(), top)
    await search.fill('没有此会话')
    await page.getByRole('button', { name: '清除搜索', exact: true }).click()
    await search.press('Escape')
    await searchButton.and(focused).waitFor()
    assert.equal(await scrollTop(), top)
    await close.press('Enter')
    await open.and(focused).waitFor()
    await open.press('Enter')
    await close.and(focused).waitFor()
    assert.equal(await scrollTop(), top)
    await rail.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await row('记录 26').waitFor()
    assert.equal(await scrollTop(), top)

    await page.setViewportSize({ width: 390, height: 600 })
    await open.click()
    await history.waitFor()
    assert.equal(await scrollTop(), top)
    await searchButton.click()
    await search.fill('记录 19')
    const drawer = page.getByRole('dialog', { name: '会话导航' })
    await drawer.getByRole('button', { name: '关闭侧栏', exact: true }).click()
    await drawer.waitFor({ state: 'hidden' })
    await open.click()
    await search.and(focused).waitFor()
    assert.equal(await search.inputValue(), '记录 19')
    await search.press('Escape')
    await searchButton.and(focused).waitFor()
    assert.equal(await scrollTop(), top)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await drawer.evaluate((panel) => window.getComputedStyle(panel).transitionDuration),
      '0s',
    )
  },
)

async function modelFixture(t) {
  const account = {
    id: 'account-a',
    kind: 'chatgpt',
    vendor: 'openai',
    name: 'Account A',
    status: 'connected',
    planUsage: true,
  }
  const model = { id: 'model-a', name: 'Model A', contextWindow: 32768, maxOutputTokens: 4096 }
  const catalog = { models: [model] }
  const selection = { instanceId: account.id, modelId: model.id }
  const { page } = await fixture(t, (api) => {
    const handle = api.handle.bind(api)
    api.handle = async (route) => {
      if (route.request().method() !== 'GET') return handle(route)
      const path = new URL(route.request().url()).pathname
      if (path === '/api/v1/meta')
        return route.fulfill({
          json: {
            apiVersion: 1,
            engine: 'pi',
            model: { provider: 'test', id: model.id },
            configured: account.status === 'connected',
            selection,
            target: selection,
            capabilities: { tools: false },
          },
        })
      if (path === '/api/v1/model-providers')
        return route.fulfill({
          json: {
            defaultSelection: selection,
            chatgpt: { enabled: true },
            instances: [account],
          },
        })
      if (path === catalogPath) return route.fulfill({ json: await catalog.models })
      return handle(route)
    }
  })
  return { page, account, model, catalog }
}

test('Web cancels picker reads and recovers on reopen', { timeout: 20_000 }, async (t) => {
  const { page, model, catalog } = await modelFixture(t)
  await page.setViewportSize({ width: 390, height: 560 })
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  try {
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    await reading
    const panel = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    assert.equal(
      await panel.getByRole('link', { name: '管理模型', exact: true }).getAttribute('href'),
      '#/settings',
    )
    const bounds = await panel.boundingBox()
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390)
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 560)
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith(catalogPath),
    })
    await page.keyboard.press('Escape')
    await cancelled
    gate.resolve([model])
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    await panel
      .getByRole('group', { name: '当前模型' })
      .getByRole('option', { name: model.name, selected: true })
      .waitFor()
  } finally {
    gate.resolve([model])
  }
})

test('Web recovers model queries and shows refresh errors', { timeout: 20_000 }, async (t) => {
  const { page, model, catalog } = await modelFixture(t)
  await page.route(
    '**/api/v1/model-providers',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: 'unavailable', message: '暂时无法读取供应商' } },
      }),
    { times: 1 },
  )
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByText('无法读取供应商。', { exact: true }).waitFor()
  await page.getByRole('link', { name: '返回聊天', exact: true }).click()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  const cachedModel = page
    .getByRole('group', { name: '可用模型目录' })
    .getByRole('radio', { name: new RegExp(model.name) })
  await cachedModel.waitFor()
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  await page.route('**/api/v1/model-providers/account-a/test', (route) =>
    route.fulfill({ status: 204 }),
  )
  try {
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await reading
    await page.getByRole('button', { name: '测试连接', exact: true }).click()
    await page.getByText('连接测试成功。', { exact: true }).waitFor()
    gate.resolve({ invalid: true })
    await page.getByText('模型目录暂不可用，请点击刷新模型重试。', { exact: true }).waitFor()
    assert.equal(await cachedModel.isVisible(), true)
    assert.equal(
      await page.getByRole('button', { name: '刷新模型', exact: true }).isEnabled(),
      true,
    )
    assert.equal(await page.getByText('连接测试成功。', { exact: true }).isVisible(), true)
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    await page.getByText('无法读取模型目录，请重试或前往设置。', { exact: true }).waitFor()
    assert.equal(await page.getByRole('listbox', { name: '聊天模型列表' }).count(), 0)
  } finally {
    gate.resolve({ invalid: true })
  }
})

test('Web cancels reads when an account signs out', { timeout: 20_000 }, async (t) => {
  const { page, account, model, catalog } = await modelFixture(t)
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  await page.route('**/api/v1/model-providers/account-a/auth/logout', (route) => {
    account.status = 'signed_out'
    account.planUsage = false
    return route.fulfill({ json: { revoked: true } })
  })
  try {
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await reading
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith(catalogPath),
    })
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await cancelled
    gate.resolve([model])
    await page.getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true }).waitFor()
    assert.equal(
      await page.getByRole('group', { name: '可用模型目录' }).getByRole('radio').count(),
      0,
    )
    assert.equal(await page.getByRole('button', { name: '设为默认模型' }).isDisabled(), true)
  } finally {
    gate.resolve([model])
  }
})

test('Web preserves a refreshed catalog against older reads', { timeout: 20_000 }, async (t) => {
  const { page, model, catalog } = await modelFixture(t)
  const refreshed = { ...model, id: 'model-refreshed', name: 'Model refreshed' }
  const gate = Promise.withResolvers()
  catalog.models = gate.promise
  await page.route('**/api/v1/model-providers/account-a/models/refresh', (route) => {
    catalog.models = [refreshed]
    return route.fulfill({ json: catalog.models })
  })
  try {
    const reading = page.waitForRequest('**' + catalogPath)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await reading
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith(catalogPath),
    })
    await page.getByRole('button', { name: '获取模型', exact: true }).click()
    await cancelled
    gate.resolve([model])
    const select = page.getByRole('group', { name: '可用模型目录' })
    await select.getByRole('radio', { name: /Model refreshed/ }).waitFor()
    assert.equal(
      await select.getByRole('radio', { checked: true }).count(),
      0,
      'A missing default model is not silently replaced',
    )
    assert.equal(await page.getByRole('button', { name: '设为默认模型' }).isDisabled(), true)
  } finally {
    gate.resolve([model])
  }
})

for (const operation of ['polling', 'cancelling']) {
  test(
    `Web recovers a missing ChatGPT login while ${operation}`,
    { timeout: 30_000 },
    async (t) => {
      const authorizationUrl = `https://auth.openai.com/api/accounts/authorize?${new URLSearchParams(
        {
          client_id: 'test-client',
          response_type: 'code',
          redirect_uri: 'http://127.0.0.1:12345/auth/callback',
          state: 'state',
          nonce: 'nonce',
          code_challenge: 'challenge',
          code_challenge_method: 'S256',
        },
      )}`
      let pendingLogin = {
        id: 'old-login',
        status: 'pending',
        authorizationUrl,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      }
      let oldReads = 0
      let cancelCalls = 0
      const starts = []
      const accounts = [
        {
          id: 'old-account',
          kind: 'chatgpt',
          vendor: 'openai',
          name: 'Old',
          status: 'authorizing',
          planUsage: false,
        },
      ]
      const { page } = await fixture(t, (api) => {
        const handle = api.handle.bind(api)
        api.handle = async (route) => {
          const request = route.request()
          const path = new URL(request.url()).pathname.replace('/api/v1', '')
          const json = (body, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
          const missing = () => {
            pendingLogin = null
            accounts[0].status = 'signed_out'
            return json(
              { error: { code: 'login_not_found', message: '登录请求不存在，请重新登录' } },
              404,
            )
          }
          if (path === '/meta')
            return json({
              apiVersion: 1,
              engine: 'pi',
              model: { provider: 'openai', id: 'unconfigured' },
              configured: false,
              selection: null,
              target: null,
              capabilities: { tools: false },
              authMode: 'chatgpt',
            })
          if (path === '/model-providers') {
            if (request.method() === 'POST')
              accounts.push({
                id: 'new-account',
                kind: 'chatgpt',
                vendor: 'openai',
                name: 'New',
                status: 'signed_out',
                planUsage: false,
              })
            return json({
              defaultSelection: null,
              instances: accounts,
              chatgpt: { enabled: true, ...(pendingLogin ? { pendingLogin } : {}) },
            })
          }
          if (
            path === '/model-providers/new-account/auth/attempts' &&
            request.method() === 'POST'
          ) {
            assert.equal(pendingLogin, null)
            starts.push(request.method())
            accounts.at(-1).status = 'authorizing'
            pendingLogin = {
              id: 'new-login',
              status: 'pending',
              authorizationUrl,
              expiresAt: new Date(Date.now() + 900_000).toISOString(),
            }
            return json(pendingLogin, 201)
          }
          if (
            path === '/model-auth-attempts/old-login' ||
            path === '/model-auth-attempts/old-login/cancel'
          ) {
            if (request.method() === 'POST') {
              if (++cancelCalls === 1)
                return json({ error: { code: 'unavailable', message: '取消暂不可用' } }, 503)
              return missing()
            }
            oldReads++
            if (operation === 'polling') {
              if (oldReads === 1)
                return json({ error: { code: 'unavailable', message: '服务暂不可用' } }, 503)
              return missing()
            }
            return pendingLogin ? json(pendingLogin) : missing()
          }
          if (path === '/model-auth-attempts/new-login') return json(pendingLogin)
          return handle(route)
        }
      })
      await page
        .context()
        .route('https://auth.openai.com/api/accounts/authorize?**', (route) =>
          route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>新的登录请求</p>' }),
        )
      await page.getByRole('link', { name: '设置', exact: true }).click()
      const reauthorize = page.getByRole('button', { name: '重新授权 ChatGPT', exact: true })
      const cancel = page.getByRole('button', { name: '取消登录', exact: true })
      await cancel.waitFor()
      if (operation === 'polling') {
        await page.getByText('登录状态暂不可用，正在重新连接…', { exact: true }).waitFor()
        assert.equal(await reauthorize.isDisabled(), true)
        assert.equal(await cancel.isVisible(), true)
        await page.getByText('登录请求已失效，请重新登录。', { exact: true }).waitFor()
      } else {
        await cancel.click()
        await page.getByText('取消暂不可用', { exact: true }).waitFor()
        assert.equal(await reauthorize.isDisabled(), true)
        assert.equal(await cancel.isVisible(), true)
        await cancel.click()
      }
      await cancel.waitFor({ state: 'hidden' })
      const readsAfterRecovery = oldReads
      await page.getByRole('button', { name: '添加账号', exact: true }).click()
      const form = page.getByRole('dialog', { name: '添加模型提供商' })
      assert.equal(await form.getByLabel('提供商预设').inputValue(), 'chatgpt')
      const popupEvent = page.context().waitForEvent('page')
      const newPoll = page.waitForResponse((response) =>
        response.url().endsWith('/model-auth-attempts/new-login'),
      )
      await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
      await (await popupEvent).getByText('新的登录请求', { exact: true }).waitFor()
      await newPoll
      assert.deepEqual(starts, ['POST'])
      assert.equal(await cancel.isVisible(), true)
      assert.equal(oldReads, readsAfterRecovery)
    },
  )
}

test(
  'Web reuses the newly created ChatGPT account after login startup fails',
  { timeout: 20_000 },
  async (t) => {
    const accounts = []
    const attempts = []
    let createFailures = 1
    const retryStarted = Promise.withResolvers()
    const retryGate = Promise.withResolvers()
    const { page } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = async (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname.replace('/api/v1', '')
        const json = (body, status = 200) =>
          route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
        if (path === '/meta')
          return json({
            apiVersion: 1,
            engine: 'pi',
            model: { provider: 'unconfigured', id: 'unconfigured' },
            configured: false,
            selection: null,
            target: null,
            capabilities: { tools: false },
          })
        if (path === '/model-providers') {
          if (request.method() === 'POST') {
            if (createFailures-- > 0)
              return json({ error: { code: 'unavailable', message: '创建暂不可用' } }, 503)
            accounts.push({
              id: 'account-' + (accounts.length + 1),
              kind: 'chatgpt',
              vendor: 'openai',
              name: '未完成的连接 ' + (accounts.length + 1),
              status: 'signed_out',
              planUsage: false,
            })
          }
          return json({ defaultSelection: null, instances: accounts, chatgpt: { enabled: true } })
        }
        if (path.endsWith('/auth/attempts')) {
          attempts.push(path)
          if (attempts.length === 2) {
            retryStarted.resolve()
            await retryGate.promise
          }
          return json({ error: { code: 'unavailable', message: '授权暂不可用' } }, 503)
        }
        return handle(route)
      }
    })
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '添加提供商', exact: true }).click()
    const form = page.getByRole('dialog', { name: '添加模型提供商' })
    await form.getByLabel('提供商预设').selectOption('chatgpt')
    await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
    await form.getByRole('alert').filter({ hasText: '创建暂不可用' }).waitFor()
    assert.equal(accounts.length, 0)
    await form.getByRole('button', { name: 'Continue with ChatGPT', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: '授权暂不可用' }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · 未完成的连接 1', exact: true }).waitFor()
    const retry = page.waitForResponse((response) => response.url().endsWith('/auth/attempts'))
    try {
      await page.getByRole('button', { name: '重新授权 ChatGPT', exact: true }).click()
      await retryStarted.promise
      await page.getByRole('button', { name: '添加提供商', exact: true }).click()
      assert.equal(
        await form.getByRole('button', { name: '保存连接', exact: true }).isDisabled(),
        true,
      )
      await form.getByRole('button', { name: '取消', exact: true }).click()
      await form.waitFor({ state: 'hidden' })
    } finally {
      retryGate.resolve()
    }
    await retry
    await page.getByRole('alert').filter({ hasText: '授权暂不可用' }).waitFor()
    assert.deepEqual(attempts, [
      '/model-providers/account-1/auth/attempts',
      '/model-providers/account-1/auth/attempts',
    ])
    assert.equal(accounts.length, 1)
  },
)

test(
  'Web browses provider instances without selecting a default and scopes account logout',
  { timeout: 20_000 },
  async (t) => {
    let defaultSelection = { instanceId: 'account-a', modelId: 'model-account-a' }
    let connectionReads = 0
    const signedOut = new Set()
    const selections = []
    const profiles = ['account-a', 'account-b'].map((id) => ({
      id,
      kind: 'chatgpt',
      vendor: 'openai',
      name: id,
      status: 'connected',
      planUsage: true,
    }))
    const keyConnection = {
      id: 'api-connection',
      kind: 'endpoint',
      vendor: 'custom',
      revision: 1,
      name: 'API gateway',
      protocol: 'openai-chat',
      baseUrl: 'https://gateway.example/v1',
      authentication: 'api-key',
      compatibility: {},
      models: [{ id: 'api-model', name: 'API model', contextWindow: 32768, maxOutputTokens: 4096 }],
      hasCredential: true,
      hasHeaders: false,
    }
    const { page } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname.replace('/api/v1', '')
        const json = (body) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
        const meta = () => ({
          apiVersion: 1,
          engine: 'pi',
          model: { provider: 'test', id: defaultSelection.modelId },
          configured: !signedOut.has(defaultSelection.instanceId),
          selection: null,
          target: null,
          capabilities: { tools: false },
        })
        if (path === '/meta') return json(meta())
        api.handleModelState = () =>
          json({
            defaultSelection,
            chatgpt: { enabled: true },
            instances: [
              keyConnection,
              ...profiles.map((profile) =>
                signedOut.has(profile.id)
                  ? { ...profile, status: 'signed_out', planUsage: false }
                  : profile,
              ),
            ],
          })
        if (path === '/model-providers') {
          connectionReads++
          return api.handleModelState()
        }
        const models = /^\/model-providers\/(account-[ab])\/models$/.exec(path)
        if (models)
          return json([
            {
              id: 'model-' + models[1],
              name: 'Model ' + models[1],
              contextWindow: 32768,
              maxOutputTokens: 4096,
            },
          ])
        if (path === '/model' && request.method() === 'PUT') {
          defaultSelection = request.postDataJSON()
          assert.equal(
            defaultSelection.modelId,
            defaultSelection.instanceId === 'api-connection'
              ? 'api-model'
              : 'model-' + defaultSelection.instanceId,
          )
          selections.push(defaultSelection)
          return api.handleModelState()
        }
        if (path === '/model-providers/account-b/auth/logout') {
          assert.equal(request.method(), 'POST')
          signedOut.add('account-b')
          return json({ revoked: true })
        }
        return handle(route)
      }
    })
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const models = page.getByRole('group', { name: '可用模型目录' })
    await models.getByRole('radio', { name: /Model account-a/ }).waitFor()
    assert.equal(connectionReads, 1, 'One authoritative initial connection read')
    await page.getByRole('button', { name: '选择 ChatGPT · account-b', exact: true }).click()
    await models.getByRole('radio', { name: /Model account-b/ }).waitFor()
    assert.equal(
      defaultSelection.instanceId,
      'account-a',
      'Browsing an account does not activate it',
    )
    assert.deepEqual(selections, [])
    await page.getByRole('button', { name: '设为默认模型', exact: true }).click()
    await page.getByText('新会话默认：account-b · model-account-b', { exact: true }).waitFor()
    assert.equal(connectionReads, 2)
    await page.getByRole('button', { name: '选择 API gateway', exact: true }).click()
    await page.getByRole('button', { name: '设为默认模型', exact: true }).click()
    await page.getByText('新会话默认：API gateway · api-model', { exact: true }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · account-b', exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(defaultSelection.instanceId, 'api-connection')
    assert.equal(connectionReads, 4)
    assert.deepEqual(selections, [
      { instanceId: 'account-b', modelId: 'model-account-b' },
      { instanceId: 'api-connection', modelId: 'api-model' },
    ])
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    assert.equal(
      await page.getByRole('textbox', { name: '发送消息', exact: true }).isDisabled(),
      false,
    )
    const gate = Promise.withResolvers()
    let reply
    await page.route('**' + catalogPath, (route) => {
      reply = gate.promise.then(() =>
        route.fulfill({
          json: [{ id: 'late-a', name: 'Late A', contextWindow: 32768, maxOutputTokens: 4096 }],
        }),
      )
      return reply
    })
    try {
      const reading = page.waitForRequest('**' + catalogPath)
      await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
      const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
      const scope = picker.getByRole('combobox', { name: '供应商实例', exact: true })
      const options = picker.getByRole('listbox', { name: '聊天模型列表' }).getByRole('option')
      await scope.selectOption('account-a')
      await reading
      await options.filter({ hasText: 'model-account-a' }).waitFor()
      await scope.selectOption('account-b')
      await picker.getByText('该实例尚未授权，请前往设置更新凭据。', { exact: true }).waitFor()
      gate.resolve()
      await reply
      assert.equal(await options.count(), 0)
      assert.equal(selections.length, 2, 'Offline browsing and late catalogs never change defaults')
    } finally {
      gate.resolve()
      await reply
    }
  },
)

test(
  'Web shows availability for each ChatGPT account without disabling other models',
  { timeout: 20_000 },
  async (t) => {
    const endpoint = {
      id: 'gateway',
      kind: 'endpoint',
      revision: 1,
      vendor: 'custom',
      name: 'Gateway',
      protocol: 'openai-chat',
      baseUrl: 'https://gateway.example/v1',
      authentication: 'none',
      compatibility: {},
      models: [
        { id: 'gateway-model', name: 'Gateway model', contextWindow: 32768, maxOutputTokens: 4096 },
      ],
      hasCredential: false,
      hasHeaders: false,
    }
    const needsKey = { ...endpoint, id: 'needs-key', name: 'Needs key', authentication: 'api-key' }
    const noModels = { ...endpoint, id: 'no-models', name: 'Empty catalog', models: [] }
    const profiles = [
      { id: 'account-a', status: 'authorizing' },
      { id: 'account-b', status: 'busy' },
      { id: 'account-c', status: 'connected' },
    ].map((profile) => ({
      ...profile,
      kind: 'chatgpt',
      vendor: 'openai',
      name: profile.id,
      planUsage: true,
    }))
    const selection = { instanceId: endpoint.id, modelId: endpoint.models[0].id }
    const pendingLogin = {
      id: 'pending-login',
      status: 'pending',
      authorizationUrl: 'https://auth.openai.com/api/accounts/authorize',
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    }
    let completed = false
    let polls = 0
    let holdNextPoll = false
    const loginRead = Promise.withResolvers()
    const releaseLogin = Promise.withResolvers()
    t.after(() => releaseLogin.resolve())
    const { page } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = async (route) => {
        const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
        const json = (body) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
        if (path === '/meta')
          return json({
            apiVersion: 1,
            engine: 'pi',
            model: { provider: endpoint.name, id: selection.modelId },
            configured: true,
            selection,
            target: selection,
            capabilities: { tools: false },
          })
        if (path === '/model-providers')
          return json({
            defaultSelection: selection,
            instances: [endpoint, needsKey, noModels, ...profiles],
            chatgpt: { enabled: true, ...(!completed ? { pendingLogin } : {}) },
          })
        if (
          ['/model-providers/account-a/models', '/model-providers/account-c/models'].includes(path)
        )
          return json(
            Array.from({ length: path.includes('account-c') ? 25 : 1 }, (_, index) => ({
              id: `chat-model-${index + 1}`,
              name: `Chat model ${index + 1}`,
              contextWindow: 32768,
              maxOutputTokens: 4096,
            })),
          )
        if (path === '/model-auth-attempts/pending-login') {
          polls++
          if (holdNextPoll) {
            holdNextPoll = false
            loginRead.resolve()
            await releaseLogin.promise
          }
          if (!completed) return json(pendingLogin)
          profiles[0].status = 'connected'
          return json({ ...pendingLogin, status: 'completed', instanceId: 'account-a' })
        }
        return handle(route)
      }
    })
    await page.getByRole('button', { name: '选择聊天模型', exact: true }).click()
    const picker = page.getByRole('dialog', { name: '聊天模型选择', exact: true })
    const select = picker.getByRole('combobox', { name: '供应商实例', exact: true })
    const search = picker.getByRole('combobox', { name: '搜索聊天模型或供应商' })
    await search.fill('gateway-model')
    const result = picker.getByRole('listbox', { name: '聊天模型列表' }).getByRole('option')
    await result.filter({ hasText: 'Gateway model' }).waitFor()
    assert.equal(await result.count(), 1, 'The unauthenticated gateway is not a shortcut')
    await search.fill('')
    await select.selectOption('account-a')
    await picker.getByText('该账号正在授权，请完成或取消登录。', { exact: true }).waitFor()
    assert.equal(await result.count(), 0)
    await select.selectOption('account-b')
    await picker.getByText('该账号正在更新，请稍后再试。', { exact: true }).waitFor()
    assert.equal(await result.count(), 0)
    await select.selectOption('account-c')
    const more = picker.getByRole('button', { name: '显示更多模型', exact: true })
    await more.waitFor()
    assert.equal(await result.count(), 24)
    await more.click()
    await result.filter({ hasText: 'Chat model 25' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '选择 Needs key', exact: true }).click()
    await page.getByText('请先编辑连接并补充 API Key，才能使用此连接。', { exact: true }).waitFor()
    assert.equal(
      await page.getByRole('button', { name: '刷新模型', exact: true }).isDisabled(),
      true,
    )
    await page.getByRole('button', { name: '选择 Empty catalog', exact: true }).click()
    await page.getByText('暂无模型，请获取模型或编辑连接手动添加。', { exact: true }).waitFor()
    assert.equal(
      await page.getByRole('button', { name: '获取模型', exact: true }).isEnabled(),
      true,
    )
    assert.equal(
      await page.getByRole('button', { name: '测试连接', exact: true }).isDisabled(),
      true,
    )
    await page.getByRole('button', { name: '选择 ChatGPT · account-a', exact: true }).click()
    await page.getByText('请在系统浏览器中完成此账号的授权…', { exact: true }).waitFor()
    await page.getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true }).waitFor()
    holdNextPoll = true
    await loginRead.promise
    const accountBox = await page.getByRole('region', { name: 'ChatGPT 连接' }).boundingBox()
    const modelBox = await page
      .getByText('请先完成 ChatGPT 授权，再选择模型。', { exact: true })
      .boundingBox()
    assert.ok(accountBox.y + accountBox.height <= modelBox.y)
    await page.getByRole('button', { name: '选择 ChatGPT · account-b', exact: true }).click()
    await page.getByText('此账号正在更新，请稍后再试。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · account-c', exact: true }).click()
    await page.getByText('已授权 · 可使用 ChatGPT 计划', { exact: true }).waitFor()
    const gateway = page.getByRole('button', { name: '选择 Gateway', exact: true })
    await gateway.click()
    assert.equal(await page.getByRole('region', { name: 'ChatGPT 连接' }).count(), 0)
    completed = true
    releaseLogin.resolve()
    await page
      .getByRole('button', { name: '选择 ChatGPT · account-a', exact: true })
      .getByText('ChatGPT · 已授权', { exact: true })
      .waitFor()
    assert.ok(polls > 0, 'Login continues while another provider is selected')
    assert.equal(await gateway.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.getByRole('region', { name: 'ChatGPT 连接' }).count(), 0)
    await page.getByText('ChatGPT 登录成功，可在供应商列表中查看账号。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '选择 ChatGPT · account-c', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: '知道了', exact: true }).count(), 0)
    await page.getByRole('button', { name: '选择 ChatGPT · account-a', exact: true }).click()
    await page.getByRole('button', { name: '知道了', exact: true }).waitFor()
  },
)

test(
  'Web ignores stale model status and sends the visible selection when the default changes',
  { timeout: 30_000 },
  async (t) => {
    const a = { instanceId: 'provider-a', modelId: 'model-a' }
    const b = { instanceId: 'provider-b', modelId: 'model-b' }
    let selected = a
    let phase = 'initial'
    let oldHeld = false
    let returnHeld = false
    const oldStarted = Promise.withResolvers()
    const oldGate = Promise.withResolvers()
    const oldDone = Promise.withResolvers()
    const newDone = Promise.withResolvers()
    const returnStarted = Promise.withResolvers()
    const returnGate = Promise.withResolvers()
    const submitted = Promise.withResolvers()
    t.after(() => {
      oldGate.resolve()
      returnGate.resolve()
    })
    const instances = [a, b].map((ref) => ({
      id: ref.instanceId,
      kind: 'endpoint',
      revision: 1,
      vendor: 'custom',
      name: ref === a ? 'Gateway A' : 'Gateway B',
      protocol: 'openai-chat',
      baseUrl: 'https://gateway.example/v1',
      authentication: 'none',
      compatibility: {},
      models: [{ id: ref.modelId, name: ref.modelId, contextWindow: 32768, maxOutputTokens: 4096 }],
      hasCredential: false,
      hasHeaders: false,
    }))
    const modelStatus = (target) => ({
      model: {
        provider: target.instanceId === a.instanceId ? 'Gateway A' : 'Gateway B',
        id: target.modelId,
      },
      configured: true,
      selection: target,
      target,
    })
    const { page, input, api } = await fixture(t, (api) => {
      const handle = api.handle.bind(api)
      api.handle = async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        const path = url.pathname.replace('/api/v1', '')
        const json = (body) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
        const state = () => ({ defaultSelection: selected, instances, chatgpt: { enabled: true } })
        if (path === '/meta') {
          const snapshot = {
            apiVersion: 1,
            engine: 'pi',
            ...modelStatus(selected),
            capabilities: { tools: false },
          }
          if (phase === 'old' && !oldHeld) {
            oldHeld = true
            oldStarted.resolve()
            await oldGate.promise
            await json(snapshot)
            oldDone.resolve()
            return
          }
          if (phase === 'return' && !returnHeld) {
            returnHeld = true
            returnStarted.resolve()
            await returnGate.promise
            return json(snapshot)
          }
          await json(snapshot)
          if (phase === 'old' && snapshot.target.instanceId === b.instanceId) newDone.resolve()
          return
        }
        if (path === '/model-providers') return json(state())
        if (path === '/model' && request.method() === 'PUT') {
          selected = request.postDataJSON()
          return json(state())
        }
        if (path === '/model') return json(modelStatus(Object.fromEntries(url.searchParams)))
        if (path === '/runs' && request.method() === 'POST')
          submitted.resolve(request.postDataJSON())
        return handle(route)
      }
    })
    await page.getByTitle('Gateway A / model-a', { exact: true }).waitFor()
    phase = 'old'
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await oldStarted.promise
    await page.getByRole('button', { name: '选择 Gateway B', exact: true }).click()
    await page.getByRole('button', { name: '设为默认模型', exact: true }).click()
    await page.getByText('新会话默认：Gateway B · model-b', { exact: true }).waitFor()
    await newDone.promise
    oldGate.resolve()
    await oldDone.promise
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)),
        ),
    )
    phase = 'return'
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await returnStarted.promise
    await page.getByTitle('Gateway B / model-b', { exact: true }).waitFor()
    selected = a
    api.setBehavior('lost-run-response')
    await input.fill('发送给当前显示的模型')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    const first = await submitted.promise
    assert.deepEqual(first.expectedTarget, b)
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    returnGate.resolve()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.getByTitle('Gateway B / model-b', { exact: true }).waitFor()
    api.setBehavior('complete')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('发送给当前显示的模型')
      .waitFor()
    assert.deepEqual(api.lastRequest, first)
    assert.equal(api.runCount, 1)
  },
)

test(
  'Web settings has its own route, preserves drafts across history navigation and restores after reload',
  { timeout: 20_000 },
  async (t) => {
    const { page, input } = await fixture(t)
    await input.fill('保留在聊天中的草稿')
    const timeOrigin = await page.evaluate(() => performance.timeOrigin)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    assert.equal(new URL(page.url()).hash, '#/settings')
    assert.equal(await input.count(), 0)
    await page.goBack()
    assert.equal(await input.inputValue(), '保留在聊天中的草稿')
    assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin)
    await page.goForward()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.waitForFunction(
      () => window.document.querySelector('#message').value === '保留在聊天中的草稿',
    )
    await page.getByRole('button', { name: '新建对话', exact: true }).click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(new URL(page.url()).hash, '#/')
  },
)

test('Web settings search reveals controls on desktop and in the drawer', async (t) => {
  const { page } = await settingsFixture(t)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByRole('heading', { name: 'Gateway A', exact: true }).waitFor()
  const trigger = page.getByRole('button', { name: '搜索设置', exact: true })
  const search = page.getByRole('combobox', { name: '搜索设置项', exact: true })
  const focus = page.locator(':focus')
  await trigger.click()
  await search.and(focus).waitFor()
  const first = await search.getAttribute('aria-activedescendant')
  await search.press('ArrowDown')
  assert.notEqual(await search.getAttribute('aria-activedescendant'), first)
  assert.equal(await page.getByRole('option', { name: /主题预设|对话字号|消息密度/ }).count(), 0)
  await search.fill('深色')
  const output = fileURLToPath(new URL('../../../.cache/', import.meta.url))
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: join(output, 'athena-web-settings-search.png') })
  await search.press('Enter')
  await page.getByRole('group', { name: '显示模式', exact: true }).and(focus).waitFor()
  await page.waitForURL(/#\/settings\/appearance$/)

  await page.setViewportSize({ width: 390, height: 560 })
  const openSidebar = page.getByRole('button', { name: '打开侧栏', exact: true })
  await openSidebar.click()
  await trigger.click()
  await search.fill('自定义 请求头')
  await page.getByRole('option', { name: /自定义请求头/ }).waitFor()
  await search.press('Enter')
  const form = page.getByRole('dialog', { name: '编辑供应商实例', exact: true })
  await page.getByRole('dialog', { name: '设置导航', exact: true }).waitFor({ state: 'hidden' })
  const headers = form.getByRole('textbox', { name: '自定义请求头', exact: true })
  await form.waitFor()
  await headers.and(focus).waitFor()
  await form.getByRole('button', { name: '取消', exact: true }).click()
  await form.waitFor({ state: 'hidden' })
  await page.waitForURL(/#\/settings$/)

  await openSidebar.click()
  await trigger.click()
  await search.fill('API 地址')
  await search.press('Enter')
  await form.getByRole('textbox', { name: 'API 地址', exact: true }).and(focus).waitFor()
  await form.getByRole('button', { name: '取消', exact: true }).click()
  await form.waitFor({ state: 'hidden' })
})

test(
  'Web restores provider browsing and settings scroll positions across navigation',
  { timeout: 30_000 },
  async (t) => {
    const { page } = await settingsFixture(t)
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const providerA = page.getByRole('button', { name: '选择 Gateway A', exact: true })
    const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
    const providerSearch = page.getByRole('searchbox', { name: '搜索供应商', exact: true })
    const modelSearch = page.getByRole('searchbox', { name: '搜索可用模型', exact: true })
    const rows = page.locator('.model-rows')
    const directory = page.getByRole('navigation', { name: '供应商实例', exact: true })
    const connection = page.getByRole('button', { name: '连接配置', exact: true })
    const models = page.getByRole('button', { name: '可用模型', exact: true })
    const edit = page.getByRole('button', { name: '编辑连接', exact: true })
    const form = page.getByRole('dialog', { name: '编辑供应商实例', exact: true })
    const advanced = form.locator('details')

    await providerA.click()
    await providerSearch.fill('Gateway')
    await modelSearch.fill('Alpha')
    const modelTop = await scrollHalfway(rows)
    await page.setViewportSize({ width: 1280, height: 3000 })
    await page.waitForFunction(
      () => globalThis.document.querySelector('.model-rows')?.scrollTop === 0,
    )
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.waitForFunction(
      (top) => globalThis.document.querySelector('.model-rows')?.scrollTop === top,
      modelTop,
    )
    await providerB.click()
    await modelSearch.fill('Beta 2')
    await providerA.click()
    assert.equal(await modelSearch.inputValue(), 'Alpha')
    assert.equal(await rows.evaluate((element) => element.scrollTop), modelTop)

    await edit.click()
    await form.getByText('高级设置', { exact: true }).click()
    await form.getByRole('textbox', { name: '图片输入模型', exact: true }).waitFor()
    await form.getByRole('button', { name: '取消', exact: true }).click()
    await connection.click()
    const directoryTop = await scrollHalfway(directory)
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: 'Gateway A', exact: true }).waitFor()
    assert.equal(await connection.getAttribute('aria-pressed'), 'true')
    assert.equal(await providerSearch.inputValue(), 'Gateway')
    assert.equal(await directory.evaluate((element) => element.scrollTop), directoryTop)
    await edit.click()
    assert.equal(await advanced.evaluate((element) => element.open), true)
    await form.getByRole('button', { name: '取消', exact: true }).click()
    await models.click()
    assert.equal(await modelSearch.inputValue(), 'Alpha')

    await page.setViewportSize({ width: 390, height: 460 })
    const openSidebar = page.getByRole('button', { name: '打开侧栏', exact: true })
    const drawer = page.getByRole('dialog', { name: '设置导航', exact: true })
    async function openSection(name) {
      await openSidebar.click()
      await drawer.getByRole('link', { name, exact: true }).click()
    }
    const providerBack = page.getByRole('button', { name: '返回供应商', exact: true })
    await providerBack.waitFor()
    const scrolling = page.locator('.settings-scroll')
    const settingsTop = await scrollHalfway(scrolling)
    await openSection('外观')
    await page.getByRole('group', { name: '显示模式', exact: true }).waitFor()
    await openSection('模型')
    await providerBack.waitFor()
    assert.ok(await modelSearch.isVisible())
    assert.equal(await scrolling.evaluate((element) => element.scrollTop), settingsTop)
  },
)

async function settingsFixture(t) {
  const provider = (id, name, prefix, count) => ({
    id,
    kind: 'endpoint',
    revision: 1,
    vendor: 'custom',
    name,
    protocol: 'openai-chat',
    baseUrl: `https://${id}.example/v1`,
    authentication: 'none',
    compatibility: {},
    models: Array.from({ length: count }, (_, index) => ({
      id: `${prefix.toLowerCase()}-${index + 1}`,
      name: `${prefix} ${index + 1}`,
      contextWindow: 32768,
      maxOutputTokens: 4096,
    })),
    hasCredential: false,
    hasHeaders: false,
  })
  const a = provider('gateway-a', 'Gateway A', 'Alpha', 30)
  const b = provider('gateway-b', 'Gateway B', 'Beta', 30)
  const instances = [
    a,
    b,
    ...Array.from({ length: 20 }, (_, i) => provider(`gateway-${i}`, `Gateway ${i}`, 'Model', 1)),
  ]
  let selection = { instanceId: a.id, modelId: a.models[0].id }
  return fixture(t, (api) => {
    const handle = api.handle.bind(api)
    api.handle = (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const json = (body) => route.fulfill({ json: body })
      if (path === '/api/v1/meta')
        return json({
          apiVersion: 1,
          engine: 'pi',
          model: { provider: 'Gateway', id: selection.modelId },
          configured: true,
          selection,
          target: selection,
          capabilities: { tools: false },
        })
      if (path === '/api/v1/model') selection = request.postDataJSON()
      if (path === '/api/v1/model-providers' || path === '/api/v1/model')
        return json({ defaultSelection: selection, chatgpt: { enabled: true }, instances })
      return handle(route)
    }
  })
}

async function scrollHalfway(viewport) {
  const top = await viewport.evaluate((element) => {
    const next = Math.floor((element.scrollHeight - element.clientHeight) / 2)
    if (next <= 0) return 0
    if (element.scrollTop === next) return next
    return new Promise((resolve) => {
      element.addEventListener('scroll', () => resolve(element.scrollTop), { once: true })
      element.scrollTop = next
    })
  })
  assert.ok(top > 0)
  return top
}

test(
  'Web confirms unsaved settings before changing provider, closing a form or navigating history',
  { timeout: 30_000 },
  async (t) => {
    const { page } = await settingsFixture(t)
    await page.getByRole('link', { name: '设置', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: '放弃未保存的更改？', exact: true })
    const keep = confirm.getByRole('button', { name: '继续编辑', exact: true })
    const discard = confirm.getByRole('button', { name: '放弃更改', exact: true })
    const providerB = page.getByRole('button', { name: '选择 Gateway B', exact: true })
    const alpha = page.getByRole('radio', { name: 'Alpha 2', exact: true })
    await alpha.check()
    await page.getByRole('button', { name: '搜索设置', exact: true }).click()
    const settingSearch = page.getByRole('combobox', { name: '搜索设置项', exact: true })
    await settingSearch.fill('显示模式')
    await settingSearch.press('Enter')
    await keep.click()
    await page.waitForURL(/#\/settings$/)
    assert.equal(await alpha.isChecked(), true)
    await providerB.click()
    await keep.click()
    assert.equal(await alpha.isChecked(), true)
    await providerB.click()
    await discard.click()

    const edit = page.getByRole('button', { name: '编辑连接', exact: true })
    const form = page.getByRole('dialog', { name: '编辑供应商实例', exact: true })
    const name = form.getByRole('textbox', { name: '实例名称', exact: true })
    const canUnload = () =>
      page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    await edit.click()
    await name.fill('待保存名称')
    assert.equal(await canUnload(), false)
    await page.keyboard.press('Escape')
    await keep.click()
    assert.equal(await name.inputValue(), '待保存名称')
    await page.goBack()
    await keep.click()
    await page.waitForURL(/#\/settings$/)
    assert.equal(await name.inputValue(), '待保存名称')
    await page.goBack()
    await discard.click()
    await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
    await page.goForward()
    await edit.click()
    assert.equal(await name.inputValue(), 'Gateway B')
    await name.fill('临时名称')
    await name.fill('Gateway B')
    assert.equal(await canUnload(), true)
    await form.getByRole('button', { name: '取消', exact: true }).click()
    await form.waitFor({ state: 'hidden' })

    const beta = page.getByRole('radio', { name: 'Beta 2', exact: true })
    const accounts = page.getByRole('link', { name: '账户', exact: true })
    await accounts.click()
    await page.goBack()
    await beta.check()
    await page.goForward()
    await keep.click()
    await page.waitForURL(/#\/settings$/)
    assert.equal(await beta.isChecked(), true)
    await accounts.click()
    await keep.click()
    assert.equal(await beta.isChecked(), true)
    await accounts.click()
    await discard.click()
    await page.getByRole('heading', { name: '账户', exact: true }).waitFor()
    await page.goBack()
    await beta.waitFor()
    assert.equal(await beta.isChecked(), false)
    await beta.check()
    await page.getByRole('button', { name: '设为默认模型', exact: true }).click()
    await page.getByText('新会话默认：Gateway B · beta-2', { exact: true }).waitFor()
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
    assert.equal(await confirm.count(), 0)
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
            origin: new URL(server.resolvedUrls.local[0]).origin,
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

test(
  'Web manages conversations and restores safely rendered HTTP chat history',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, sidebar } = await fixture(t)
    await send(page, '第一条消息')
    const reply = page.getByRole('article', { name: '助手回复' })
    await reply.getByText('你好', { exact: true }).waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    assert.equal(api.lastRequest.message, '第一条消息')
    assert.match(api.lastRequest.requestId, /^[\w-]{8,128}$/)
    assert.deepEqual(Object.keys(api.lastRequest).sort(), ['draftId', 'message', 'requestId'])
    // Sending messages preserves the server-owned title until an explicit rename.
    assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), '新对话')
    await page.reload()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('第一条消息', { exact: true })
      .waitFor()
    assert.equal(await reply.count(), 1)
    assert.equal(await reply.locator('img').count(), 0)
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await rename(page, '保存的想法')
    await page.getByRole('button', { name: '新建对话' }).click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('第一条消息', { exact: true })
      .waitFor()
    await conversationAction(page, '删除对话')
    await page.getByRole('button', { name: '确认删除', exact: true }).click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(await sidebar.locator('.conversation-item').count(), 0)
  },
)

test(
  'Web reconnects and reloads an active stream without duplicating replies, then cancels',
  { timeout: 30_000 },
  async (t) => {
    const { page, api } = await fixture(t, (api) => api.setBehavior('hold'))
    await send(page, '请生成一段较长回复')
    await page.getByRole('button', { name: '停止生成' }).waitFor()
    await page
      .getByRole('article', { name: '助手回复' })
      .getByText('你好', { exact: true })
      .waitFor()
    await page.waitForResponse((response) => response.url().endsWith('/events'))
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('生成时保留的草稿')
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    await page.getByRole('link', { name: '返回聊天', exact: true }).click()
    await page.getByRole('button', { name: '停止生成', exact: true }).waitFor()
    assert.equal(
      await page.getByRole('textbox', { name: '发送消息', exact: true }).inputValue(),
      '生成时保留的草稿',
    )
    assert.equal(api.runCount, 1)
    assert.equal(await page.getByRole('article', { name: '助手回复' }).count(), 1)
    const before = api.eventReads
    const resumed = page.waitForResponse((response) => response.url().endsWith('/events'))
    await page.reload()
    await resumed
    await page
      .getByRole('article', { name: '助手回复' })
      .getByText('你好', { exact: true })
      .waitFor()
    assert.ok(api.eventReads > before, 'refresh must subscribe to the active run')
    assert.equal(await page.getByRole('article', { name: '助手回复' }).count(), 1)
    await page.getByRole('button', { name: '停止生成' }).click()
    await page.getByText('回复已停止', { exact: true }).waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
  },
)

test(
  'Web restores each conversation reading position and remembers following the bottom',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, sidebar } = await fixture(t)
    const size = { width: 1280, height: 720 }
    await page.setViewportSize(size)
    const viewport = page.locator('.messages-scroll')
    const jump = page.getByRole('button', { name: '回到底部', exact: true })
    const titles = ['阅读位置甲', '阅读位置乙']
    const positions = new Map()

    for (const [index, title] of titles.entries()) {
      if (index) {
        await page.getByRole('button', { name: '新建对话', exact: true }).click()
        await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
      }
      const paragraphs = Array.from({ length: 48 }, (_, i) => `${title}第 ${i + 1} 段。`)
      api.appendNextDelta(paragraphs.join('\n\n'))
      await send(page, title)
      await page.getByText(paragraphs.at(-1), { exact: true }).waitFor()
      await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
      await rename(page, title)
      const position = await viewport.evaluate((element, atStart) => {
        const bottom = element.scrollHeight - element.clientHeight
        element.scrollTop = atStart ? 0 : Math.floor(bottom / 2)
        return { top: element.scrollTop, bottom }
      }, index === 1)
      if (index) assert.equal(position.top, 0)
      else assert.ok(position.top > 48)
      await jump.waitFor()
      positions.set(title, position)
    }

    async function open(title) {
      await sidebar.getByRole('button', { name: title, exact: true }).click()
      await page.getByText(`${title}第 48 段。`, { exact: true }).waitFor()
    }

    const { top, bottom } = positions.get(titles[0])
    await page.setViewportSize({ ...size, height: size.height + bottom - top + 60 })
    await open(titles[0])
    await jump.waitFor()
    assert.ok((await viewport.evaluate((element) => element.scrollTop)) < top)
    await page.setViewportSize(size)
    await page.waitForFunction((expected) => {
      const element = window.document.querySelector('.messages-scroll')
      return element && Math.abs(element.scrollTop - expected) <= 2
    }, top)

    for (const [title, position] of positions) {
      await open(title)
      await jump.waitFor()
      assert.ok(
        Math.abs((await viewport.evaluate((element) => element.scrollTop)) - position.top) <= 2,
      )
    }

    await jump.click()
    await open(titles[0])
    await open(titles[1])
    assert.ok(
      await viewport.evaluate(
        (element) => element.scrollHeight - element.clientHeight - element.scrollTop <= 1,
      ),
    )
    assert.equal(await jump.count(), 0)
  },
)

test(
  'Web automatically reconnects inside the same reply without moving the reader',
  { timeout: 30_000 },
  async (t) => {
    const { page, api } = await fixture(t, (api) => api.setBehavior('hold'))
    await page.setViewportSize({ width: 390, height: 844 })
    api.appendNextDelta(
      Array.from(
        { length: 40 },
        (_, index) => `第 ${index + 1} 段流式回复，用户正在向上阅读。`,
      ).join('\n\n'),
    )
    await send(page, '生成一段可以滚动的回复')
    const reply = page.getByRole('article', { name: '助手回复' })
    await reply.getByText('第 40 段流式回复，用户正在向上阅读。', { exact: true }).waitFor()
    await reply.getByRole('status').filter({ hasText: '正在重连' }).waitFor()
    await reply.getByRole('button', { name: '立即重连' }).waitFor()
    const viewport = page.locator('.messages-scroll')
    const position = await viewport.evaluate((element) => {
      element.scrollTop = element.scrollHeight - element.clientHeight - 220
      return element.scrollTop
    })
    assert.ok(position > 0)
    const jump = page.getByRole('button', { name: '回到底部' })
    await jump.waitFor()
    api.appendNextDelta('\n\n现在已自动重连。')
    api.setBehavior('complete')
    await reply.getByText('现在已自动重连。', { exact: true }).waitFor()
    await reply.getByRole('button', { name: '立即重连' }).waitFor({ state: 'hidden' })
    assert.equal(api.runCount, 1)
    assert.equal(await reply.count(), 1)
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
    const restored = await viewport.evaluate((element) => element.scrollTop)
    assert.ok(
      Math.abs(restored - position) <= 2,
      `reading position changed from ${position} to ${restored}`,
    )
    await page.getByRole('button', { name: '打开侧栏', exact: true }).click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('main', { name: '设置' }).getByRole('link', { name: '返回聊天' }).click()
    await viewport.waitFor()
    assert.ok(Math.abs((await viewport.evaluate((element) => element.scrollTop)) - position) <= 2)
    await jump.click()
    await jump.waitFor({ state: 'hidden' })
    assert.ok(
      await viewport.evaluate(
        (element) => element.scrollHeight - element.clientHeight - element.scrollTop <= 1,
      ),
    )
  },
)

test(
  'Web manually reconnects and keeps an interrupted reply copyable after sending again and reloading',
  { timeout: 30_000 },
  async (t) => {
    const { page, api } = await fixture(t, (api) => api.setBehavior('hold'))
    await page.evaluate(() => {
      window.navigator.clipboard.writeText = async (text) => {
        window.copiedReply = text
      }
    })
    const partial = '这段内容在服务中断前已经收到'
    api.appendNextDelta(partial)
    await send(page, '开始一轮会被中断的生成')
    const replies = page.getByRole('article', { name: '助手回复' })
    const reply = replies.first()
    await reply.getByText(partial, { exact: true }).waitFor()
    const reconnect = reply.getByRole('button', { name: '立即重连' })
    await reconnect.waitFor()
    const previousReads = api.eventReads
    api.setBehavior('interrupted')
    await reconnect.click()
    const status = reply.getByText('服务中断，已保留部分回复', { exact: true })
    await status.waitFor()
    assert.ok(api.eventReads > previousReads)
    assert.equal(api.runCount, 1)
    assert.equal(await replies.count(), 1)
    assert.equal(await reply.evaluate((element) => element === window.document.activeElement), true)
    const copy = reply.getByRole('button', { name: '复制回复' })
    await copy.click()
    await reply.getByText('已复制回复', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.copiedReply), partial)

    api.setBehavior('complete')
    await send(page, '服务恢复后继续提问')
    await replies.nth(1).getByText('你好', { exact: true }).waitFor()
    assert.equal(api.runCount, 2)
    await status.waitFor()
    await page.reload()
    await status.waitFor()
    assert.equal(await replies.count(), 2)
    assert.equal(await reply.getByText(partial, { exact: true }).count(), 1)
    assert.equal(await copy.isEnabled(), true)
  },
)

test(
  'Web confirms a new run with a read started after submission',
  { timeout: 30_000 },
  async (t) => {
    const { page, api } = await fixture(t)
    await send(page, '第一轮')
    await page
      .getByRole('article', { name: '助手回复' })
      .getByText('你好', { exact: true })
      .waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    const oldRead = api.deferNextRead('/conversations/conversation-1')
    try {
      await page.getByRole('link', { name: '返回聊天', exact: true }).click()
      const request = await oldRead.started
      const cancelled = page.waitForEvent('requestfailed', {
        predicate: (item) => item === request,
      })
      api.setBehavior('hold')
      const submitted = page.waitForResponse(
        (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
      )
      await send(page, '第二轮')
      await submitted
      await cancelled
      oldRead.resume()
      await page
        .getByRole('article', { name: '你的消息' })
        .getByText('第二轮', { exact: true })
        .waitFor()
      await page.getByRole('button', { name: '停止生成', exact: true }).waitFor()
      assert.equal(api.runCount, 2)
      assert.equal(
        await page.getByRole('textbox', { name: '发送消息', exact: true }).inputValue(),
        '',
      )
      await page.getByRole('button', { name: '停止生成', exact: true }).click()
      await page.getByText('回复已停止', { exact: true }).waitFor()
    } finally {
      oldRead.resume()
    }
  },
)

for (const confirmation of ['success', 'failure']) {
  test(
    `Web preserves an in-flight write confirmation across navigation (${confirmation})`,
    { timeout: 30_000 },
    async (t) => {
      const { page, api, input, sidebar } = await fixture(t)
      await send(page, '已完成的一轮')
      await page
        .getByRole('article', { name: '助手回复' })
        .getByText('你好', { exact: true })
        .waitFor()
      await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
      api.setBehavior('hold')
      const writeRead = api.deferNextRead('/conversations/conversation-1')
      let navigationRead
      try {
        await send(page, '等待确认的一轮')
        await writeRead.started
        const requestId = api.lastRequest.requestId
        navigationRead = api.deferNextRead('/conversations/conversation-1')
        await page.getByRole('link', { name: '设置', exact: true }).click()
        await navigationRead.started
        await page.getByRole('link', { name: '返回聊天', exact: true }).click()
        await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
        assert.equal(await input.inputValue(), '等待确认的一轮')
        assert.equal(await sidebar.locator('.conversation-item').first().isDisabled(), true)
        if (confirmation === 'failure') {
          writeRead.resume({
            status: 503,
            json: { error: { code: 'unavailable', message: '确认读取暂不可用' } },
          })
          await page.getByText('发送结果待确认', { exact: true }).waitFor()
          assert.equal(await input.inputValue(), '等待确认的一轮')
          api.setBehavior('complete')
          await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
        } else {
          writeRead.resume()
        }
        await page
          .getByRole('article', { name: '你的消息' })
          .getByText('等待确认的一轮', { exact: true })
          .waitFor()
        assert.equal(await input.inputValue(), '')
        assert.equal(api.lastRequest.requestId, requestId)
        assert.equal(api.runCount, 2)
        navigationRead.resume()
        if (confirmation === 'success') {
          await page.getByRole('button', { name: '停止生成', exact: true }).click()
          await page.getByText('回复已停止', { exact: true }).waitFor()
        } else {
          await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
          assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 2)
        }
      } finally {
        writeRead.resume()
        navigationRead?.resume()
      }
    },
  )
}

for (const operation of ['create', 'delete']) {
  test(
    `Web preserves ${operation} when a stale conversation list is in flight`,
    { timeout: 30_000 },
    async (t) => {
      let failMeta = false
      const { page, api, sidebar } = await fixture(t, (api) => {
        const handle = api.handle.bind(api)
        api.handle = (route) => {
          if (failMeta && new URL(route.request().url()).pathname.endsWith('/meta')) {
            failMeta = false
            return route.fulfill({
              status: 503,
              json: { error: { code: 'unavailable', message: '暂时无法读取服务信息' } },
            })
          }
          return handle(route)
        }
      })
      await page.getByRole('button', { name: '新建对话', exact: true }).click()
      await send(page, '现有会话的消息')
      await rename(page, '现有会话')
      failMeta = true
      await page.evaluate(() => {
        window.location.hash = ''
      })
      await page.getByRole('alert').filter({ hasText: '暂时无法读取服务信息' }).waitFor()
      const oldRead = api.deferNextRead('/conversations')
      try {
        await page.evaluate(() => {
          window.location.hash = '/'
        })
        const request = await oldRead.started
        const cancelled = page.waitForEvent('requestfailed', {
          predicate: (item) => item === request,
        })
        if (operation === 'create') {
          await page.getByRole('button', { name: '新建对话', exact: true }).click()
          await send(page, '新会话的消息')
          await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
        } else {
          await conversationAction(page, '删除对话')
          await page.getByRole('button', { name: '确认删除', exact: true }).click()
          await page.getByRole('heading', { name: 'Athena', exact: true }).waitFor()
        }
        oldRead.resume()
        await cancelled
        assert.equal(
          await sidebar.locator('.conversation-item').count(),
          operation === 'create' ? 2 : 0,
        )
        assert.equal(
          await page.getByRole('heading', { level: 1 }).textContent(),
          operation === 'create' ? '新对话' : 'Athena',
        )
      } finally {
        oldRead.resume()
      }
    },
  )
}

test(
  'Web isolates renames from delayed HTTP and equal-sequence SSE snapshots',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, sidebar } = await fixture(t, (api) => api.setBehavior('hold'))
    await page.getByRole('button', { name: '新建对话', exact: true }).click()
    const submitted = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
    )
    await send(page, '重命名时继续生成')
    const run = await (await submitted).json()
    await page
      .getByRole('article', { name: '助手回复' })
      .getByText('你好', { exact: true })
      .waitFor()
    const oldEvents = api.deferNextRead(`/runs/${run.id}/events`)
    const oldRead = api.deferNextRead(`/conversations/${run.conversationId}`)
    let incremental
    let completion
    let afterTerminal
    try {
      const streamRequest = await oldEvents.started
      await page.evaluate(() => {
        window.location.hash = ''
      })
      const snapshotRequest = await oldRead.started
      const cancelled = Promise.all(
        [streamRequest, snapshotRequest].map((request) =>
          page.waitForEvent('requestfailed', { predicate: (item) => item === request }),
        ),
      )
      const resumed = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/runs/${run.id}/events`) && response.request() !== streamRequest,
      )
      api.appendNextDelta(' 重连后收到的新内容')
      incremental = api.deferNextRead(`/runs/${run.id}/events`)
      await rename(page, '生成中的新标题')
      await cancelled
      oldRead.resume()
      oldEvents.resume()
      await incremental.started
      completion = api.deferNextRead(`/runs/${run.id}/events`)
      api.setBehavior('complete')
      incremental.resume()
      await resumed
      await page
        .getByRole('article', { name: '助手回复' })
        .getByText(/重连后收到的新内容/)
        .waitFor()
      await page.getByRole('button', { name: '停止生成', exact: true }).waitFor()
      await completion.started
      assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), '生成中的新标题')
      assert.equal(
        await sidebar.locator('.conversation-item').first().textContent(),
        '生成中的新标题',
      )
      assert.equal(await page.getByRole('article', { name: '助手回复' }).count(), 1)
      assert.equal(api.runCount, 1)
      // A later reconnect must not hide failure to consume this terminal frame.
      afterTerminal = api.deferNextRead(`/runs/${run.id}/events`)
      completion.resume()
      await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: '停止生成', exact: true }).count(), 0)
      assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), '生成中的新标题')
    } finally {
      oldRead.resume()
      oldEvents.resume()
      incremental?.resume()
      completion?.resume()
      afterTerminal?.resume()
    }
  },
)

test(
  'Web preserves a rejected draft and displays a subsequent generation failure',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input, sidebar } = await fixture(t, (api) =>
      api.setBehavior('request-error'),
    )
    await send(page, '请求失败后保留草稿')
    await page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' }).waitFor()
    assert.equal(await input.inputValue(), '请求失败后保留草稿')
    assert.equal(await sidebar.locator('.conversation-item').count(), 0)
    api.setBehavior('run-error')
    await send(page, '生成中出错')
    await page.getByRole('alert').filter({ hasText: '生成过程中发生错误' }).waitFor()
    await page
      .getByRole('article', { name: '助手回复' })
      .getByText('你好', { exact: true })
      .waitFor()
  },
)

test('Web links a repairable failed reply to its bound model', { timeout: 20_000 }, async (t) => {
  const target = { instanceId: 'repair-instance', modelId: 'vendor/model+preview' }
  const timestamp = new Date().toISOString()
  const conversation = {
    id: 'repair-conversation',
    title: '检查失败回复',
    binding: target,
    createdAt: timestamp,
    updatedAt: timestamp,
    pinned: false,
  }
  const snapshot = {
    conversation,
    model: {
      model: { provider: 'Gateway', id: target.modelId },
      configured: true,
      selection: target,
      target,
    },
    messages: [
      {
        id: 'repair-reply',
        role: 'assistant',
        content: '已接收的部分回复',
        createdAt: timestamp,
        status: 'interrupted',
        finishReason: 'failed',
      },
    ],
    run: {
      id: 'repair-run',
      conversationId: conversation.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      status: 'failed',
      errorCode: 'permission_missing',
      target,
    },
    sequence: 1,
  }
  const { page, sidebar } = await fixture(t, (api) => api.enableProjects())
  await page.route('**/api/v1/conversations', (route) => route.fulfill({ json: [conversation] }))
  await page.route(`**/api/v1/conversations/${conversation.id}`, (route) =>
    route.fulfill({ json: snapshot }),
  )
  await page.reload()

  await sidebar.getByRole('button', { name: conversation.title, exact: true }).click()
  const link = page
    .getByRole('article', { name: '助手回复', exact: true })
    .getByRole('link', { name: '检查连接', exact: true })
  assert.equal(
    await link.getAttribute('href'),
    '#/settings?instance=repair-instance&model=vendor%2Fmodel%2Bpreview',
  )
})

test(
  'Web keeps one ordinary draft and reuses its first submission after a lost response',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input, sidebar } = await fixture(t)
    await send(page, '另一会话的消息')
    await rename(page, '另一会话')
    const create = page.getByRole('button', { name: '新建对话', exact: true })
    const other = sidebar.getByRole('button', { name: '另一会话', exact: true })
    await create.click()
    await create.click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    api.setBehavior('lost-run-response')
    await send(page, '网络中断后重试同一次提交')
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    assert.equal(await input.inputValue(), '网络中断后重试同一次提交')
    const firstAttemptId = api.lastRequest.requestId
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    await other.click()
    await page.getByRole('heading', { name: '另一会话', exact: true }).waitFor()
    assert.equal(await input.inputValue(), '')
    await input.fill('另一会话的草稿')
    await create.click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    assert.equal(await input.inputValue(), '网络中断后重试同一次提交')
    await input.fill('确认原消息前编辑的草稿')
    api.setBehavior('complete')
    await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('网络中断后重试同一次提交', { exact: true })
      .waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    assert.equal(await input.inputValue(), '确认原消息前编辑的草稿')
    assert.equal(api.lastRequest.requestId, firstAttemptId)
    assert.equal(api.runCount, 2, 'the UI must retry the same submission')
    assert.equal(await sidebar.locator('.conversation-item').count(), 2)
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
    const submitted = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
    )
    await send(page, '网络中断后重试同一次提交')
    await submitted
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    assert.notEqual(api.lastRequest.requestId, firstAttemptId)
    assert.equal(api.runCount, 3)
    await other.click()
    await page.reload()
    await page.waitForFunction(
      () => window.document.querySelector('#message').value === '另一会话的草稿',
    )
  },
)

test('Web looks up an accepted first send once at the 15-second deadline', async (t) => {
  const { page, api, input, sidebar } = await fixture(t)
  await page.clock.install()
  const delayed = api.deferNextRun({ afterAcceptance: true })
  try {
    await send(page, '已接纳但响应迟到')
    await delayed.started
    await input.fill('等待期间编辑')
    assert.equal(await sidebar.locator('.conversation-item').count(), 0)
    await page.clock.fastForward(15_000)
    await page.getByRole('article', { name: '你的消息' }).getByText('已接纳但响应迟到').waitFor()
    assert.equal(api.recoveryReads, 1)
    assert.equal(api.runCount, 1)
    assert.equal(await input.inputValue(), '等待期间编辑')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
  } finally {
    delayed.resume()
  }
})

test('Web keeps one conversation when a modified draft wins and the original arrives late', async (t) => {
  const { page, api, sidebar } = await fixture(t)
  await page.clock.install()
  const original = api.deferNextRun()
  try {
    await send(page, '迟到的原稿')
    await original.started
    const first = api.lastRequest
    await page.clock.fastForward(15_000)
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    assert.equal(api.recoveryReads, 1)
    assert.equal(api.runCount, 0)
    await send(page, '修改稿先接纳')
    const messages = page.getByRole('article', { name: '你的消息' })
    await messages.getByText('修改稿先接纳', { exact: true }).waitFor()
    assert.equal(await messages.count(), 1)
    assert.equal(api.lastRequest.draftId, first.draftId)
    assert.notEqual(api.lastRequest.requestId, first.requestId)
    await page.getByRole('button', { name: '新建对话', exact: true }).click()
    const input = page.getByRole('textbox', { name: '发送消息', exact: true })
    await input.fill('下一份草稿')
    const response = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/runs') &&
        response.request().postDataJSON().requestId === first.requestId,
    )
    original.resume()
    assert.equal((await (await response).json()).requestId, api.lastRequest.requestId)
    assert.equal(api.runCount, 1)
    assert.equal(await input.inputValue(), '下一份草稿')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
  } finally {
    original.resume()
  }
})

test('Web checks a lost first receipt on reload and only resubmits on explicit retry', async (t) => {
  const { page, api, input } = await fixture(t)
  api.setBehavior('lost-run-response')
  await send(page, '重启前已接纳')
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  const first = api.lastRequest
  api.setBehavior('complete')
  await page.reload()
  await page.getByRole('article', { name: '你的消息' }).getByText('重启前已接纳').waitFor()
  assert.equal(await input.inputValue(), '')
  assert.equal(api.recoveryReads, 1)
  assert.equal(api.runCount, 1)
  assert.equal(api.lastRequest, first)

  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  api.setBehavior('lost-before-acceptance')
  await send(page, '重启前未接纳')
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  const unaccepted = api.lastRequest
  await page.reload()
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), '重启前未接纳')
  assert.equal(api.runCount, 1)
  api.setBehavior('complete')
  await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
  await page.getByRole('article', { name: '你的消息' }).getByText('重启前未接纳').waitFor()
  assert.deepEqual(api.lastRequest, unaccepted)
  assert.equal(api.runCount, 2)

  api.setBehavior('lost-run-response')
  await send(page, '续聊响应丢失')
  await page.getByText('发送结果待确认', { exact: true }).waitFor()
  const followUp = api.lastRequest
  assert.equal(followUp.draftId, undefined)
  api.setBehavior('complete')
  await page.reload()
  await page.getByRole('article', { name: '你的消息' }).getByText('续聊响应丢失').waitFor()
  await page.getByText('发送结果待确认', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await input.inputValue(), '')
  assert.equal(api.lastRequest, followUp)
  assert.equal(api.runCount, 3)
})

test('Web windows in the same profile submit through the same new draft', async (t) => {
  const { page, api } = await fixture(t)
  const other = await page.context().newPage()
  other.setDefaultTimeout(8000)
  await other.route('**/api/v1/**', (route) => api.handle(route))
  await other.goto(page.url())
  await other.getByRole('heading', { name: '从哪里开始？' }).waitFor()
  const delayed = api.deferNextRun()
  try {
    await send(page, '第一个窗口')
    await delayed.started
    const first = api.lastRequest
    await send(other, '第二个窗口')
    await other.getByRole('article', { name: '你的消息' }).getByText('第二个窗口').waitFor()
    assert.equal(api.lastRequest.draftId, first.draftId)
    assert.notEqual(api.lastRequest.requestId, first.requestId)
    delayed.resume()
    await page.getByRole('article', { name: '你的消息' }).getByText('第二个窗口').waitFor()
    assert.equal(api.runCount, 1)
  } finally {
    delayed.resume()
  }
})

test('Web merges unsent text and files from both windows when the first send confirms', async (t) => {
  const { page, api, input, sidebar } = await fixture(t)
  const delayed = api.deferNextRun({ afterAcceptance: true })
  try {
    await send(page, '已经接纳的首条消息')
    await delayed.started
    await input.fill('首发窗口的补充')
    await page.getByLabel('选择附件', { exact: true }).setInputFiles({
      name: '首发窗口.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('first window'),
    })

    const other = await page.context().newPage()
    other.setDefaultTimeout(8000)
    await other.route('**/api/v1/**', (route) => api.handle(route))
    await other.route('**/api/v1/runs/drafts/**', (route) => route.abort())
    await other.goto(page.url())
    await other.getByRole('navigation', { name: '对话列表' }).locator('.conversation-item').click()
    await observeDraftSaves(other)
    await other.getByRole('textbox', { name: '发送消息', exact: true }).fill('会话窗口的补充')
    await other.getByLabel('选择附件', { exact: true }).setInputFiles({
      name: '会话窗口.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('conversation window'),
    })
    await other.waitForFunction(
      () =>
        window.savedChatDraft?.text === '会话窗口的补充' &&
        window.savedChatDraft.files.some(({ file }) => file.name === '会话窗口.txt'),
    )

    delayed.resume()
    const message = page.getByRole('article', { name: '你的消息' }).getByText('已经接纳的首条消息')
    await message.waitFor()
    assert.equal(await input.inputValue(), '会话窗口的补充\n\n首发窗口的补充')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    assert.equal(api.runCount, 1)

    await page.reload()
    await message.waitFor()
    const files = page.getByRole('list', { name: '待发送附件', exact: true })
    await files.getByText('首发窗口.txt', { exact: true }).waitFor()
    assert.deepEqual(await files.getByRole('listitem').allTextContents(), [
      '会话窗口.txt',
      '首发窗口.txt',
    ])
    assert.equal(await input.inputValue(), '会话窗口的补充\n\n首发窗口的补充')
  } finally {
    delayed.resume()
  }
})

test('Web saves a memory-only draft on the next edit after draft storage opens again', async (t) => {
  const { page, input } = await fixture(t, undefined, undefined, blockDraftStorageOnLoad)
  const failure = page.getByRole('alert').filter({ hasText: '草稿无法保存' })
  await failure.waitFor()
  await input.fill('存储不可用时的输入')
  await page.getByLabel('选择附件', { exact: true }).setInputFiles({
    name: '待保存.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('local draft'),
  })
  await page.evaluate(() => window.restoreDraftStorage())
  await input.fill('存储不可用时的输入，继续编辑')
  await failure.waitFor({ state: 'hidden' })

  await page.reload()
  await page.getByRole('list', { name: '待发送附件' }).getByText('待保存.txt').waitFor()
  assert.equal(await input.inputValue(), '存储不可用时的输入，继续编辑')
})

test('Web retries saving a memory-only draft and keeps input previously saved for the same scope', async (t) => {
  const { page, input, api } = await fixture(t)
  await observeDraftSaves(page)
  await input.fill('原来已保存的输入')
  await page.waitForFunction(() => window.savedChatDraft?.text === '原来已保存的输入')
  await blockDraftStorageOnLoad(page)
  await page.reload()
  const failure = page.getByRole('alert').filter({ hasText: '草稿无法保存' })
  await failure.waitFor()
  await input.fill('存储不可用时的新输入')
  await page.evaluate(() => window.restoreDraftStorage())
  await failure.getByRole('button', { name: '重试', exact: true }).click()
  await failure.waitFor({ state: 'hidden' })
  assert.equal(api.lastRequest, undefined)

  await page.reload()
  await page.waitForFunction(
    () =>
      window.document.querySelector('#message')?.value ===
      '原来已保存的输入\n\n存储不可用时的新输入',
  )
})

test('Web preserves the input and stops submission when saving the request fails', async (t) => {
  const { page, api, input } = await fixture(t)
  await page.evaluate(() => {
    const put = window.IDBObjectStore.prototype.put
    window.IDBObjectStore.prototype.put = function (draft, ...args) {
      if (draft.pending?.length) throw new DOMException('测试存储写入失败', 'QuotaExceededError')
      return put.call(this, draft, ...args)
    }
  })
  await send(page, '仍留在输入框')
  await page.getByRole('alert').filter({ hasText: '测试存储写入失败' }).waitFor()
  assert.equal(await input.inputValue(), '仍留在输入框')
  assert.equal(api.lastRequest, undefined)
})

test(
  'Web sends attachment bytes, keeps the draft on uncertain writes and renders the saved file',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input } = await fixture(t)
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '添加附件', exact: true }).click()
    const note = Buffer.from('附件正文\nweb fixture', 'utf8')
    await (
      await chooser
    ).setFiles([
      { name: '资料.md', mimeType: 'text/markdown', buffer: note },
      { name: '移除.txt', mimeType: 'text/plain', buffer: Buffer.from('discard') },
      { name: '图.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    ])
    const draft = page.getByRole('list', { name: '待发送附件', exact: true })
    await draft.getByText('资料.md', { exact: true }).waitFor()
    const sendMessage = page.getByRole('button', { name: '发送消息', exact: true })
    await page.getByText('当前模型不支持图片附件，请移除图片或换一个支持图片的模型。').waitFor()
    assert.equal(await sendMessage.isDisabled(), true)
    await draft.getByRole('button', { name: '移除 图.png', exact: true }).click()
    await draft.getByRole('button', { name: '移除 移除.txt', exact: true }).click()
    assert.equal(await input.evaluate((field) => field === field.ownerDocument.activeElement), true)
    await page.reload()
    await draft.getByText('资料.md', { exact: true }).waitFor()

    api.setBehavior('snapshot-error-once')
    await sendMessage.click()
    await page.getByText('发送结果待确认', { exact: true }).waitFor()
    assert.deepEqual(await draft.getByRole('listitem').allTextContents(), ['资料.md'])
    const first = api.lastRequest
    assert.equal(first.message, '')
    assert.deepEqual(first.attachments, [
      { name: '资料.md', mimeType: 'text/plain', data: note.toString('base64') },
    ])
    const picker = page.getByLabel('选择附件', { exact: true })
    api.setBehavior('complete')
    const delayed = api.deferNextRead('/conversations/conversation-1')
    try {
      await page.getByRole('button', { name: '重试上次发送', exact: true }).click()
      await delayed.started
      await draft.getByRole('button', { name: '移除 资料.md', exact: true }).click()
      await picker.setInputFiles({
        name: '资料.md',
        mimeType: 'text/plain',
        buffer: Buffer.from('new copy'),
      })
      await draft.getByText('资料.md', { exact: true }).waitFor()
      await input.fill('下一条消息')
    } finally {
      delayed.resume()
    }
    const sent = page.getByRole('article', { name: '你的消息' }).getByRole('list', {
      name: '附件',
      exact: true,
    })
    await sent.getByText('资料.md', { exact: true }).waitFor()
    assert.deepEqual(await draft.getByRole('listitem').allTextContents(), ['资料.md'])
    assert.equal(await input.inputValue(), '下一条消息')
    assert.deepEqual(await sent.getByRole('listitem').allTextContents(), ['资料.md'])
    assert.equal(api.lastRequest, first)
    assert.equal(api.runCount, 1)

    await page.reload()
    await sent.getByText('资料.md', { exact: true }).waitFor()
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
  },
)

test(
  'Web regenerates the latest reply in place and reuses an unconfirmed request',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, input } = await fixture(t)
    const replies = page.getByRole('article', { name: '助手回复' })
    const questions = page.getByRole('article', { name: '你的消息' })
    const regenerate = replies.last().getByRole('button', { name: '重新生成', exact: true })
    await send(page, '保留的前文')
    await regenerate.waitFor()
    api.setBehavior('run-error')
    await send(page, '需要重新生成')
    await replies.last().getByText('生成过程中发生错误', { exact: true }).waitFor()
    assert.equal(await replies.first().getByRole('button', { name: '重新生成' }).count(), 0)

    await input.fill('保留尚未发送的草稿')
    api.setBehavior('snapshot-error-once')
    await regenerate.click()
    await page.getByRole('alert').filter({ hasText: 'Failed to fetch' }).waitFor()
    const first = api.lastRequest
    assert.deepEqual(Object.keys(first), ['requestId'])
    api.setBehavior('complete')
    api.appendNextDelta('重新生成的答案')
    await regenerate.click()
    await replies.last().getByText('重新生成的答案', { exact: true }).waitFor()
    await regenerate.waitFor()
    assert.deepEqual(api.lastRequest, first)
    assert.equal(api.runCount, 3)
    assert.deepEqual(await questions.allTextContents(), ['保留的前文', '需要重新生成'])
    assert.equal(await replies.count(), 2)
    assert.equal(await input.inputValue(), '保留尚未发送的草稿')

    await page.reload()
    await replies.last().getByText('重新生成的答案', { exact: true }).waitFor()
    assert.deepEqual(await questions.allTextContents(), ['保留的前文', '需要重新生成'])
    assert.equal(await replies.count(), 2)
  },
)

const agentTimestamp = '2026-01-01T00:00:00.000Z'
const agentConversation = {
  id: 'approval-conversation',
  title: '审批回归',
  createdAt: agentTimestamp,
  updatedAt: agentTimestamp,
  pinned: false,
  agent: { projectId: 'sample-project', workspaceName: 'Sample project' },
}
const agentRun = {
  id: 'approval-run',
  conversationId: agentConversation.id,
  createdAt: agentTimestamp,
  updatedAt: agentTimestamp,
}
const agentMessageId = 'approval-message'
const agentEventsPath = `/api/v1/runs/${agentRun.id}/events`
const agentConversationPath = `/api/v1/conversations/${agentConversation.id}`

function agentView(sequence, toolSteps, status = 'running') {
  return {
    conversation: agentConversation,
    messages: [
      {
        id: agentMessageId,
        role: 'assistant',
        content: '',
        createdAt: agentTimestamp,
        status:
          status === 'completed' ? 'complete' : status === 'interrupted' ? status : 'streaming',
        ...(status === 'interrupted' ? { finishReason: status } : {}),
        toolSteps,
      },
    ],
    run: { ...agentRun, status },
    sequence,
  }
}

function agentEvent(event) {
  const data = { apiVersion: 1, conversationId: agentConversation.id, runId: agentRun.id, ...event }
  return `event: ${event.type}\ndata: ${JSON.stringify(data)}\n\n`
}

function agentSnapshotEvent(snapshot) {
  return agentEvent({ type: 'snapshot', snapshot, sequence: snapshot.sequence })
}

function agentToolsEvent(sequence, toolSteps) {
  return agentEvent({
    type: 'message.tools_updated',
    sequence,
    messageId: agentMessageId,
    toolSteps,
  })
}

async function agentPage(t, readSnapshot) {
  const { page } = await fixture(t)
  await page.route('**/api/v1/conversations', (route) =>
    route.fulfill({ json: [agentConversation] }),
  )
  await page.route(`**${agentConversationPath}`, (route) => route.fulfill({ json: readSnapshot() }))
  return page
}

// Keep the HTTP streams open so each test controls when snapshots arrive.
async function agentStreams(t, page, count) {
  const connections = Array.from({ length: count }, () => Promise.withResolvers())
  let next = 0
  serveAgentEvents = (response) => {
    const connection = connections[next++]
    if (!connection) {
      response.writeHead(503).end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.flushHeaders()
    connection.resolve(response)
  }
  t.after(() => {
    serveAgentEvents = undefined
  })
  await page.route(`**${agentEventsPath}`, (route) => route.continue())
  return connections.map(({ promise }) => promise)
}

test(
  'Web pauses Agent approvals until a reconnect snapshot and reconciles decisions with HTTP and SSE',
  { timeout: 30_000 },
  async (t) => {
    const file = 'src/config.txt'
    const diff = `--- ${file}\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-mode = old\n`
    const command = {
      tool: 'run_command',
      path: 'src',
      status: 'waiting_approval',
      approval: {
        id: '00000000-0000-4000-8000-000000000001',
        program: 'C:\\Program Files\\nodejs\\node.exe',
        args: ['--test', '中文 & 空格 "引号"'],
      },
    }
    const deletion = {
      tool: 'delete_file',
      path: file,
      status: 'waiting_approval',
      approval: { id: '00000000-0000-4000-8000-000000000002', diff },
    }
    const rejected = { tool: command.tool, path: command.path, status: 'rejected' }
    const nextSteps = [rejected, deletion]
    const previousSteps = [rejected, { tool: deletion.tool, path: file, status: 'rejected' }]
    const newDeletion = {
      ...deletion,
      approval: { ...deletion.approval, id: '00000000-0000-4000-8000-000000000003' },
    }
    const newSteps = [...previousSteps, newDeletion]
    const initial = agentView(1, [command])
    const next = agentView(2, nextSteps)
    const finished = agentView(
      4,
      [
        ...previousSteps,
        { tool: 'delete_file', path: file, status: 'completed', appliedDiff: diff },
      ],
      'completed',
    )

    let snapshot = initial
    let snapshotReads = 0
    let decisions = 0
    const firstReply = Promise.withResolvers()
    const approvalPath = `/api/v1/runs/${agentRun.id}/approval`
    const page = await agentPage(t, () => {
      snapshotReads++
      return snapshot
    })

    const [initialStream, reconnectedStream, reloadedStream] = await agentStreams(t, page, 3)
    await page.route(`**${approvalPath}`, async (route) => {
      decisions++
      if (decisions === 1) await firstReply.promise
      else if (decisions === 2) {
        await page.route(`**${agentConversationPath}`, (read) => read.fulfill({ status: 503 }), {
          times: 1,
        })
        return route.fulfill({
          status: 409,
          json: { error: { code: 'approval_unavailable', message: '审批已失效' } },
        })
      } else snapshot = finished
      await route.fulfill({ status: 204 })
    })
    const submitDecision = async (button) => {
      const [request] = await Promise.all([
        page.waitForRequest(
          (request) =>
            request.method() === 'POST' && new URL(request.url()).pathname === approvalPath,
        ),
        button.click(),
      ])
      return request.postDataJSON()
    }

    try {
      await page.reload()
      const commandPreview = page.getByRole('region', { name: '命令预览' })
      const approveCommand = commandPreview.getByRole('button', { name: '批准并执行', exact: true })
      const reject = commandPreview.getByRole('button', { name: '拒绝', exact: true })
      assert.equal(await commandPreview.getByLabel('程序').textContent(), command.approval.program)
      await commandPreview.getByText(command.path, { exact: true }).waitFor()
      assert.deepEqual(
        JSON.parse(await commandPreview.getByLabel('命令参数').textContent()),
        command.approval.args,
      )
      const first = await initialStream
      await approveCommand.and(page.locator(':disabled')).waitFor()
      first.write(agentSnapshotEvent(initial))
      await approveCommand.and(page.locator(':enabled')).waitFor()

      first.end()
      const [resumed] = await Promise.all([
        reconnectedStream,
        page.waitForResponse(`**${agentEventsPath}`),
      ])
      const paused = page.getByRole('status').filter({ hasText: '审批已暂停' })
      await paused.waitFor()
      assert.ok(await approveCommand.isDisabled())
      assert.ok(await reject.isDisabled())
      assert.deepEqual(
        JSON.parse(await commandPreview.getByLabel('命令参数').textContent()),
        command.approval.args,
      )
      resumed.write(agentSnapshotEvent(initial))
      await reject.and(page.locator(':enabled')).waitFor()
      assert.deepEqual(await submitDecision(reject), {
        approvalId: command.approval.id,
        decision: 'reject',
      })
      snapshot = next
      resumed.write(agentToolsEvent(next.sequence, nextSteps))

      const patch = page.getByRole('region', { name: '补丁预览' })
      const approve = patch.getByRole('button', { name: '批准并删除', exact: true })
      await commandPreview.waitFor({ state: 'hidden' })
      await patch.getByText(`永久删除 ${file}`, { exact: true }).waitFor()
      assert.equal(await patch.getByLabel('补丁差异').textContent(), diff)
      await approve.and(page.locator(':disabled')).waitFor()
      const readsBeforeReply = snapshotReads
      firstReply.resolve()
      await approve.and(page.locator(':enabled')).waitFor()
      assert.equal(snapshotReads, readsBeforeReply)

      await page.reload()
      const reloaded = await reloadedStream
      reloaded.write(agentSnapshotEvent(next))
      await approve.and(page.locator(':enabled')).waitFor()
      assert.equal(await patch.getByLabel('补丁差异').textContent(), diff)
      assert.deepEqual(await submitDecision(approve), {
        approvalId: deletion.approval.id,
        decision: 'approve',
      })
      await page.getByRole('alert').filter({ hasText: '审批已失效' }).waitFor()
      assert.ok(
        await approve.isDisabled(),
        'an expired approval stays disabled if its refresh fails',
      )
      reloaded.write(agentToolsEvent(3, newSteps))
      await approve.and(page.locator(':enabled')).waitFor()

      const readsBeforeApproval = snapshotReads
      assert.deepEqual(await submitDecision(approve), {
        approvalId: newDeletion.approval.id,
        decision: 'approve',
      })
      await patch.waitFor({ state: 'hidden' })
      assert.equal(snapshotReads, readsBeforeApproval + 1)

      await page.reload()
      await page.getByText(`工具步骤 · 3 · 删除文件 ${file} · 已完成`, { exact: true }).click()
      await page.getByText('查看补丁', { exact: true }).click()
      assert.equal(await page.getByLabel('已应用补丁').textContent(), diff)
      assert.equal(decisions, 3)
    } finally {
      firstReply.resolve()
    }
  },
)

test(
  'Web pauses a file approval and clears it when the reconnect snapshot is interrupted',
  { timeout: 30_000 },
  async (t) => {
    const file = 'recovery.txt'
    const diff = `--- /dev/null\n+++ ${file}\n@@ -0,0 +1,1 @@\n+待审批内容\n`
    const step = { tool: 'create_file', path: file }
    const initial = agentView(1, [
      {
        ...step,
        status: 'waiting_approval',
        approval: { id: '00000000-0000-4000-8000-000000000001', diff },
      },
    ])
    const interrupted = agentView(2, [{ ...step, status: 'interrupted' }], 'interrupted')
    const page = await agentPage(t, () => initial)
    const [initialStream, reconnectedStream] = await agentStreams(t, page, 2)

    await page.reload()
    const first = await initialStream
    first.write(agentSnapshotEvent(initial))
    const reply = page.getByRole('article', { name: '助手回复' })
    const patch = reply.getByRole('region', { name: '补丁预览' })
    const approve = patch.getByRole('button', { name: '批准并创建', exact: true })
    await approve.and(page.locator(':enabled')).waitFor()

    first.end()
    const resumed = await reconnectedStream
    await reply.getByRole('status').filter({ hasText: '审批已暂停' }).waitFor()
    assert.equal(await patch.getByLabel('补丁差异').textContent(), diff)
    assert.ok(await approve.isDisabled())
    assert.ok(await patch.getByRole('button', { name: '拒绝', exact: true }).isDisabled())

    resumed.end(agentSnapshotEvent(interrupted))
    await reply.getByText('服务中断，任务已结束', { exact: true }).waitFor()
    await patch.waitFor({ state: 'hidden' })
    await reply.getByText(`工具步骤 · 1 · 创建文件 ${file} · 已中断`, { exact: true }).waitFor()
    assert.equal(await reply.count(), 1)
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('服务恢复后继续')
    await page
      .getByRole('button', { name: '发送消息', exact: true })
      .and(page.locator(':enabled'))
      .waitFor()
  },
)

for (const [status, toolStatus, result] of [
  ['completed', '已完成', '退出码 0'],
  ['interrupted', '已中断', '命令结果待核对'],
]) {
  test(
    `Web restores an Agent command ${status} while disconnected`,
    { timeout: 30_000 },
    async (t) => {
      const command = { tool: 'run_command', path: '.', status: 'applying' }
      const initial = agentView(1, [command], status === 'interrupted' ? 'cancelling' : 'running')
      const ended = agentView(2, [{ ...command, status, summary: result }], status)
      const page = await agentPage(t, () => initial)
      const latest = Promise.withResolvers()
      let eventReads = 0
      await page.route(`**${agentEventsPath}`, async (route) => {
        const snapshot = eventReads++ === 0 ? initial : await latest.promise
        return route.fulfill({
          contentType: 'text/event-stream',
          body: agentSnapshotEvent(snapshot),
        })
      })
      try {
        await page.reload()
        const reply = page.getByRole('article', { name: '助手回复' })
        const waiting = status === 'interrupted' ? '停止状态待确认' : '执行状态待确认'
        await reply.getByText(`工具步骤 · 1 · 执行命令 . · ${waiting}`, { exact: true }).waitFor()
        assert.equal(await reply.getByText(result, { exact: false }).count(), 0)

        latest.resolve(ended)
        await reply
          .getByText(`工具步骤 · 1 · 执行命令 . · ${toolStatus} · ${result}`, { exact: true })
          .waitFor()
        await reply.getByRole('button', { name: '立即重连' }).waitFor({ state: 'hidden' })
        assert.equal(await reply.count(), 1)
        assert.equal(
          await reply.getByText('服务中断，任务已结束', { exact: true }).count(),
          status === 'interrupted' ? 1 : 0,
        )
      } finally {
        latest.resolve(ended)
      }
    },
  )
}

test('Web groups project conversations and restores them to the project after unpinning', async (t) => {
  const { page, api, sidebar, input } = await fixture(t, (api) => api.enableProjects())
  const canceled = Promise.withResolvers()
  let firstSelection = true
  await page.exposeFunction('chooseFixtureProject', () => {
    if (!firstSelection) return api.registerProject('sample-project', 'Sample project')
    firstSelection = false
    return canceled.promise
  })
  await page.addInitScript(() => {
    const win = globalThis.window
    win.electronAPI = {
      apiBaseUrl: win.location.origin,
      createProject: () => win.chooseFixtureProject(),
      getTheme: async () => 'system',
      setTheme: async (theme) => theme,
      copyText: async () => {},
      openExternalUrl: async () => {},
    }
  })
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.reload()
  await input.fill('原对话草稿')
  const createProject = page.getByRole('button', { name: '新建项目', exact: true })
  const originalUrl = page.url()
  await createProject.click()
  await createProject.and(page.locator(':disabled')).waitFor()
  canceled.resolve(null)
  await createProject.and(page.locator(':enabled')).waitFor()
  assert.equal(await input.inputValue(), '原对话草稿')
  assert.equal(page.url(), originalUrl)

  await page.setViewportSize({ width: 390, height: 720 })
  await page.getByRole('button', { name: '打开侧栏', exact: true }).click()
  await createProject.click()
  const project = sidebar.getByRole('group', { name: 'Sample project', exact: true })
  const add = project.getByRole('button', { name: '在 Sample project 中新建会话', exact: true })
  const toggle = project.getByRole('button', { name: 'Sample project', exact: true })
  await add.and(page.locator(':focus')).waitFor()
  assert.equal(await add.innerText(), '新建会话')
  assert.equal(await sidebar.locator('.conversation-item').count(), 0)
  await add.click()
  await page.getByText('向此项目提问', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), '')

  await page.setViewportSize({ width: 1280, height: 760 })
  assert.equal(await page.getByRole('button', { name: '添加附件' }).count(), 0)
  await observeDraftSaves(page)
  await input.fill('项目首条消息')
  await page.waitForFunction(() => window.savedChatDraft?.text === '项目首条消息')
  await add.click()
  await page.reload()
  await page.waitForFunction(
    () => window.document.querySelector('#message').value === '项目首条消息',
  )
  await add.waitFor()
  assert.equal(await project.locator('.conversation-item').count(), 0)
  assert.deepEqual(
    await page.evaluate(async () => (await fetch('/api/v1/conversations')).json()),
    [],
  )
  api.setBehavior('request-error')
  await send(page, '项目首条消息')
  const failure = page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' })
  await failure.waitFor()
  assert.equal(await input.inputValue(), '项目首条消息')
  assert.equal(await project.locator('.conversation-item').count(), 0)
  const { requestId, draftId } = api.lastRequest
  api.setBehavior('complete')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await page.getByRole('article', { name: '你的消息' }).getByText('项目首条消息').waitFor()
  assert.notEqual(api.lastRequest.requestId, requestId)
  assert.equal(api.lastRequest.draftId, draftId)
  assert.equal(api.lastRequest.projectId, 'sample-project')
  await rename(page, '第一条会话')
  const first = project.getByRole('button', { name: '第一条会话', exact: true })
  await first.waitFor()
  await toggle.click()
  await first.waitFor({ state: 'hidden' })
  assert.equal(await toggle.getAttribute('aria-current'), 'location')
  const projects = sidebar.getByRole('button', { name: '项目', exact: true })
  const aligned = await projects.boundingBox()
  const newChat = await page.getByRole('button', { name: '新建对话', exact: true }).boundingBox()
  assert.equal(aligned.x, newChat.x)
  assert.equal(aligned.width, newChat.width)
  const output = fileURLToPath(new URL('../../../.cache/', import.meta.url))
  await mkdir(output, { recursive: true })
  await page.screenshot({ path: join(output, 'athena-web-project-collapsed.png') })
  await projects.click()
  await project.waitFor({ state: 'hidden' })
  await projects.click()
  await add.click()
  await page.getByText('向此项目提问', { exact: true }).waitFor()
  await send(page, '项目第二次提问')
  await rename(page, '第二条会话')
  const second = project.getByRole('button', { name: '第二条会话', exact: true })
  await second.waitFor()
  assert.deepEqual(await project.locator('.conversation-item').allTextContents(), [
    '第二条会话',
    '第一条会话',
  ])

  await conversationAction(page, '置顶对话')
  await sidebar.getByRole('button', { name: '置顶', exact: true }).waitFor()
  await second.waitFor({ state: 'hidden' })
  assert.equal(await sidebar.getByRole('button', { name: '第二条会话', exact: true }).count(), 1)
  await conversationAction(page, '取消置顶对话')
  await second.waitFor()

  await projects.click()
  await page.getByRole('button', { name: '搜索对话', exact: true }).click()
  const search = page.getByRole('searchbox', { name: '搜索对话或项目', exact: true })
  await search.fill('Sample')
  await first.waitFor()
  await second.waitFor()
  await search.fill('第一条')
  await second.waitFor({ state: 'hidden' })
  await first.waitFor()
  await search.press('Escape')
  await project.waitFor({ state: 'hidden' })
  await projects.click()
  await second.waitFor()

  for (const title of ['第二条会话', '第一条会话']) {
    await project.getByRole('button', { name: title, exact: true }).click()
    await conversationAction(page, '删除对话')
    await page
      .getByRole('dialog', { name: '删除对话', exact: true })
      .getByRole('button', { name: '确认删除', exact: true })
      .click()
    await project.getByRole('button', { name: title, exact: true }).waitFor({ state: 'hidden' })
  }
  await add.waitFor()
  assert.equal(await project.locator('.conversation-item').count(), 0)
})

test('Web updates conversation order after a rename', { timeout: 30_000 }, async (t) => {
  const { page, sidebar } = await fixture(t)
  await send(page, '第一条消息')
  await rename(page, '保存的想法')
  await page.getByRole('button', { name: '新建对话' }).click()
  await send(page, '第二条消息')
  await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
  await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
  await page.getByRole('heading', { name: '保存的想法', exact: true }).waitFor()
  await rename(page, '保存的想法')
  assert.equal(await sidebar.locator('.conversation-item').first().textContent(), '保存的想法')
})

test(
  'Web keeps pins ordered across writes, reloads and conversation streams',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, sidebar } = await fixture(t)
    const create = page.getByRole('button', { name: '新建对话', exact: true })
    const rows = sidebar.locator('.conversation-item')
    const pinned = sidebar.locator('.history-group').filter({
      has: page.getByRole('button', { name: '置顶', exact: true }),
    })
    const older = sidebar.getByRole('button', { name: '较早的对话', exact: true })
    const heading = page.getByRole('heading', { level: 1 })
    await send(page, '较早的会话消息')
    await rename(page, '较早的对话')
    await create.click()
    await send(page, '最近的会话消息')
    await rename(page, '最近的对话')
    await older.click()
    await conversationAction(page, '置顶对话')
    await pinned.getByRole('button', { name: '较早的对话', exact: true }).waitFor()
    assert.deepEqual(await rows.allTextContents(), ['较早的对话', '最近的对话'])
    assert.equal(await older.getAttribute('aria-description'), '已置顶')

    await pinned.getByRole('button', { name: '置顶', exact: true }).click()
    await older.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '搜索对话', exact: true }).click()
    const search = page.getByRole('searchbox', { name: '搜索对话标题', exact: true })
    await search.fill('较早')
    await older.waitFor()
    assert.deepEqual(await rows.allTextContents(), ['较早的对话'])
    await search.press('Escape')
    await older.waitFor({ state: 'hidden' })
    await pinned.getByRole('button', { name: '置顶', exact: true }).click()

    await rows.last().click()
    await rename(page, '新的最近对话')
    assert.deepEqual(await rows.allTextContents(), ['较早的对话', '新的最近对话'])

    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await conversationAction(page, '取消置顶对话')
    await pinned.waitFor({ state: 'hidden' })
    assert.deepEqual(await rows.allTextContents(), ['新的最近对话', '较早的对话'])
    assert.equal(await heading.textContent(), '较早的对话')
    assert.equal(await older.getAttribute('aria-current'), 'page')

    api.setBehavior('hold')
    const submitted = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
    )
    await send(page, '生成期间置顶')
    const run = await (await submitted).json()
    const oldEvents = api.deferNextRead(`/runs/${run.id}/events`)
    try {
      const oldRequest = await oldEvents.started
      const delivered = page.waitForResponse((response) => response.request() === oldRequest)
      await conversationAction(page, '置顶对话')
      await pinned.getByRole('button', { name: '较早的对话', exact: true }).waitFor()
      api.setBehavior('complete')
      oldEvents.resume()
      await delivered
      await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
      await pinned.getByRole('button', { name: '较早的对话', exact: true }).waitFor()
      assert.equal(await older.getAttribute('aria-description'), '已置顶')
    } finally {
      oldEvents.resume()
    }
  },
)

test(
  'Web reorders only pinned chats and refreshes a stale drop target',
  { timeout: 30_000 },
  async (t) => {
    const { page, input, sidebar } = await fixture(t)
    const create = page.getByRole('button', { name: '新建对话', exact: true })
    const rows = sidebar.locator('.conversation-item')
    const pinned = sidebar.locator('.pinned-conversation .conversation-item')
    const grip = sidebar.getByRole('button', { name: '排序「置顶甲」', exact: true })
    const c = sidebar.getByRole('button', { name: '置顶丙', exact: true })
    const requests = []
    page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().endsWith('/pin-order'))
        requests.push(request.postDataJSON())
    })
    for (const title of ['置顶甲', '置顶乙', '置顶丙', '普通会话']) {
      await create.click()
      await send(page, title)
      await rename(page, title)
      if (title !== '普通会话') {
        await conversationAction(page, '置顶对话')
        await sidebar
          .getByRole('button', { name: title, exact: true })
          .and(page.locator('[aria-description="已置顶"]'))
          .waitFor()
      }
    }
    await grip.waitFor()
    assert.deepEqual(await rows.allTextContents(), ['置顶丙', '置顶乙', '置顶甲', '普通会话'])
    await input.fill('排序时保留当前草稿')

    async function startDrag() {
      const { x, y, width, height } = await grip.boundingBox()
      await page.mouse.move(x + width / 2, y + height / 2)
      await page.mouse.down()
    }

    const target = await c.boundingBox()
    await startDrag()
    await page.mouse.move(target.x + 40, target.y + 3, { steps: 6 })
    await sidebar
      .locator('[data-drop="before"]')
      .filter({
        has: page.getByRole('button', { name: '置顶丙', exact: true }),
      })
      .waitFor()
    await page.mouse.up()
    await sidebar.getByText('「置顶甲」已移到置顶第 1 位', { exact: true }).waitFor()
    assert.deepEqual(await rows.allTextContents(), ['置顶甲', '置顶丙', '置顶乙', '普通会话'])
    assert.equal(requests[0].position, 'before')
    assert.equal(await input.inputValue(), '排序时保留当前草稿')
    await page.getByRole('heading', { name: '普通会话', exact: true }).waitFor()

    const last = await sidebar.getByRole('button', { name: '置顶乙', exact: true }).boundingBox()
    await startDrag()
    await page.mouse.move(last.x + 40, last.y + last.height - 3, { steps: 6 })
    await sidebar.locator('[data-drop="after"]').waitFor()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await sidebar.locator('[data-drop]').waitFor({ state: 'hidden' })
    assert.equal(requests.length, 1)

    const recent = await sidebar
      .getByRole('button', { name: '普通会话', exact: true })
      .boundingBox()
    await startDrag()
    await page.mouse.move(recent.x + 40, recent.y + recent.height / 2, { steps: 6 })
    await page.mouse.up()
    assert.equal(requests.length, 1)

    await grip.press('ArrowDown')
    await sidebar.getByText('「置顶甲」已移到置顶第 2 位', { exact: true }).waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['置顶丙', '置顶甲', '置顶乙'])
    await page.waitForFunction(
      () => window.document.activeElement?.getAttribute('aria-label') === '排序「置顶甲」',
    )
    await sidebar.getByRole('button', { name: '置顶乙', exact: true }).click()
    await rename(page, '置顶乙已改名')
    assert.deepEqual(await pinned.allTextContents(), ['置顶丙', '置顶甲', '置顶乙已改名'])

    await page.getByRole('button', { name: '搜索对话', exact: true }).click()
    const search = page.getByRole('searchbox', { name: '搜索对话标题' })
    await search.fill('置顶')
    await grip.waitFor({ state: 'hidden' })
    assert.equal(await rows.count(), 3)
    await search.press('Escape')
    await grip.waitFor()
    await page.reload()
    await grip.waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['置顶丙', '置顶甲', '置顶乙已改名'])

    // Another client unpins the target while this sidebar still shows its old order.
    assert.equal(
      await page.evaluate(async () => {
        const path = '/api/v1/conversations'
        const items = await (await fetch(path)).json()
        const c = items.find(({ title }) => title === '置顶丙')
        return (
          await fetch(`${path}/${c.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pinned: false }),
          })
        ).status
      }),
      200,
    )
    await grip.press('ArrowUp')
    await page.getByRole('alert').filter({ hasText: '置顶列表已变化' }).waitFor()
    assert.deepEqual(await pinned.allTextContents(), ['置顶甲', '置顶乙已改名'])
  },
)

test(
  'Web touch dragging scrolls a narrow pinned list and saves the visible drop',
  { timeout: 25_000 },
  async (t) => {
    const { page } = await fixture(t, undefined, {
      viewport: { width: 390, height: 500 },
      hasTouch: true,
      isMobile: true,
    })
    await page.evaluate(async () => {
      const base = '/api/v1/conversations'
      for (let index = 1; index <= 14; index++) {
        const { id } = await (await fetch(base, { method: 'POST' })).json()
        await fetch(`${base}/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: `置顶会话 ${index}`, pinned: true }),
        })
      }
    })
    await page.reload()
    await page.getByRole('button', { name: '打开侧栏', exact: true }).tap()
    const drawer = page.getByRole('dialog', { name: '会话导航' })
    const history = drawer.getByRole('navigation', { name: '对话列表' })
    const grip = history.getByRole('button', { name: '排序「置顶会话 14」', exact: true })
    await grip.and(page.locator(':not([aria-disabled="true"])')).waitFor()
    await drawer.evaluate(async (panel) => {
      await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished))
    })
    const source = await grip.boundingBox()
    const viewport = await history.boundingBox()
    const x = Math.round(source.x + source.width / 2)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: Math.round(source.y + source.height / 2) }],
    })
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: Math.round(viewport.y + viewport.height - 18) }],
    })
    await history
      .locator('[data-drop="after"]')
      .filter({
        has: page.getByRole('button', { name: '置顶会话 1', exact: true }),
      })
      .waitFor()
    assert.ok((await history.evaluate((element) => element.scrollTop)) > 0)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await history.getByText('「置顶会话 14」已移到置顶第 14 位', { exact: true }).waitFor()
    assert.equal(await history.locator('.conversation-item').last().textContent(), '置顶会话 14')
  },
)

test(
  'Web isolates a delayed submission and unlocks navigation once it settles',
  { timeout: 30_000 },
  async (t) => {
    const { page, api, sidebar, input } = await fixture(t)
    await send(page, '原会话的消息')
    await rename(page, '保存的想法')
    await page.getByRole('button', { name: '新建对话' }).click()
    await page.getByRole('heading', { name: '从哪里开始？' }).waitFor()
    api.setBehavior('hold')
    const delayed = api.deferNextRun()
    await send(page, '延迟请求隔离')
    await delayed.started
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click({ force: true })
    assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), 'Athena')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    await input.fill('提交期间继续写的草稿')
    delayed.resume()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('延迟请求隔离', { exact: true })
      .waitFor()
    await page.getByRole('button', { name: '停止生成' }).waitFor()
    assert.equal(await sidebar.locator('.conversation-item').first().textContent(), '新对话')
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
    await page.getByRole('heading', { name: '保存的想法', exact: true }).waitFor()
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('延迟请求隔离', { exact: true })
      .waitFor()
    assert.equal(await input.inputValue(), '提交期间继续写的草稿')
    await page.getByRole('button', { name: '停止生成' }).click()
    await page.getByText('回复已停止', { exact: true }).waitFor()
  },
)

for (const behavior of ['incompatible-events', 'invalid-payload', 'event-errors']) {
  test(
    `Web reports ${behavior} and resumes the same run only after retry`,
    { timeout: 30_000 },
    async (t) => {
      const { page, api, sidebar } = await fixture(t, (api) => api.setBehavior(behavior))
      const streamUrls = []
      page.on('response', (response) => {
        if (response.url().endsWith('/events')) streamUrls.push(response.url())
      })
      await send(page, `校验回复流 ${behavior}`)
      const alert = page.getByRole('alert').filter({ hasText: /服务端事件.*不兼容|任务不存在/ })
      await alert.waitFor()
      if (behavior === 'invalid-payload') {
        await conversationAction(page, '置顶对话')
        await sidebar.getByRole('button', { name: '置顶', exact: true }).waitFor()
        assert.ok(await alert.isVisible(), 'pinning must leave the reply stream error actionable')
      }
      // Exceed the initial reconnect delay to catch an unintended retry loop.
      await page.waitForTimeout(1100)
      const attempts = behavior === 'event-errors' ? 2 : 1
      assert.equal(api.eventReads, attempts)
      const streamUrl = streamUrls[0]

      api.setBehavior('complete')
      await alert.getByRole('button', { name: '重试', exact: true }).click()
      await page
        .getByRole('article', { name: '助手回复' })
        .getByText('你好', { exact: true })
        .waitFor()
      await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
      assert.deepEqual(streamUrls, Array(attempts + 1).fill(streamUrl))
      assert.equal(api.runCount, 1)
    },
  )
}

test(
  'Web accepts a draft and disables submission when no model is configured',
  { timeout: 30_000 },
  async (t) => {
    const { page, input, api } = await fixture(t, (api) => api.setConfigured(false))
    await page.getByRole('status').filter({ hasText: '会话模型不可用' }).waitFor()
    await input.fill('配置完成后发送')
    assert.equal(
      await page.getByRole('button', { name: '发送消息', exact: true }).isDisabled(),
      true,
    )
    await input.press('Enter')
    assert.equal(await input.inputValue(), '配置完成后发送')
    assert.equal(api.runCount, 0)
  },
)

test(
  'Web disables sending when the HTTP API version is incompatible',
  { timeout: 30_000 },
  async (t) => {
    const { page, input } = await fixture(t, (api) => api.setApiVersion(2))
    await page.getByRole('alert').filter({ hasText: '服务端 API 版本不兼容，需要 v1' }).waitFor()
    assert.equal(await input.isDisabled(), true)
  },
)
