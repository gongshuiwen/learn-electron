import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { after, before } from 'node:test'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { fakeApi } from './fake-api.mjs'

export const cacheDir = fileURLToPath(new URL('../../../../.cache/', import.meta.url))

export function createBrowserHarness({ eventsPath } = {}) {
  let server
  let browser
  let serveEvents

  before(async () => {
    const plugins = eventsPath
      ? [
          {
            name: 'events-fixture',
            configurePreviewServer({ middlewares }) {
              middlewares.use(eventsPath, (_request, response, next) => {
                if (serveEvents) serveEvents(response)
                else next()
              })
            },
          },
        ]
      : []
    server = await preview({
      configFile: false,
      root: fileURLToPath(new URL('../../', import.meta.url)),
      build: { outDir: fileURLToPath(new URL('../../../../out/web/', import.meta.url)) },
      preview: { port: 0, host: '127.0.0.1' },
      plugins,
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

  return {
    fixture,
    origin: () => new URL(server.resolvedUrls.local[0]).origin,
    setEventStreamHandler(handler) {
      serveEvents = handler
    },
  }
}

export async function send(page, message) {
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
}

export async function conversationAction(page, name) {
  await page.getByRole('button', { name: '对话操作', exact: true }).click()
  await page.getByRole('button', { name, exact: true }).click()
}

export async function rename(page, title) {
  await conversationAction(page, '重命名对话')
  await page.getByRole('textbox', { name: '对话标题' }).fill(title)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByRole('textbox', { name: '对话标题' }).waitFor({ state: 'hidden' })
}

export async function scrollHalfway(viewport) {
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
