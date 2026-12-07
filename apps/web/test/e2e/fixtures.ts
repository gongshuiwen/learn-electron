import type { ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import {
  expect,
  test as base,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test'
import { preview } from 'vite'
import { fakeApi, type FakeApi } from '../helpers/fake-api'

export { expect, fakeApi, type FakeApi }

export type EventStreamHandler = (response: ServerResponse) => void

export interface OpenAppOptions {
  configure?: (api: FakeApi) => void
  contextOptions?: BrowserContextOptions
  preparePage?: (page: Page) => Promise<void> | void
}

export interface AppFixture {
  page: Page
  context: BrowserContext
  api: FakeApi
  input: Locator
  sidebar: Locator
  origin: string
}

type WorkerFixtures = {
  previewServer: {
    url: string
    origin: string
    setEventStreamHandler: (path: string, handler?: EventStreamHandler) => void
  }
}

type TestFixtures = {
  openApp: (options?: OpenAppOptions) => Promise<AppFixture>
  setEventStreamHandler: (path: string, handler?: EventStreamHandler) => void
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  previewServer: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const handlers = new Map<string, EventStreamHandler>()
      const server = await preview({
        configFile: false,
        root: fileURLToPath(new URL('../../', import.meta.url)),
        build: { outDir: fileURLToPath(new URL('../../../../out/web/', import.meta.url)) },
        preview: { port: 0, host: '127.0.0.1' },
        plugins: [
          {
            name: 'e2e-events-fixture',
            configurePreviewServer({ middlewares }) {
              middlewares.use((request, response, next) => {
                const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
                const handler = handlers.get(pathname)
                if (handler) handler(response)
                else next()
              })
            },
          },
        ],
      })
      const url = server.resolvedUrls?.local[0]
      if (!url) throw new Error('Vite preview server did not expose a local URL')
      await use({
        url,
        origin: new URL(url).origin,
        setEventStreamHandler(path, handler) {
          if (handler) handlers.set(path, handler)
          else handlers.delete(path)
        },
      })
      await new Promise<void>((resolve, reject) =>
        server.httpServer.close((error) => (error ? reject(error) : resolve())),
      )
    },
    { scope: 'worker' },
  ],

  setEventStreamHandler: async ({ previewServer }, use) => {
    const registered = new Set<string>()
    await use((path, handler) => {
      if (handler) {
        registered.add(path)
        previewServer.setEventStreamHandler(path, handler)
      } else {
        registered.delete(path)
        previewServer.setEventStreamHandler(path, undefined)
      }
    })
    for (const path of registered) previewServer.setEventStreamHandler(path, undefined)
  },

  openApp: async ({ browser, previewServer }, use) => {
    const contexts: BrowserContext[] = []
    const errors: string[] = []
    await use(async ({ configure, contextOptions, preparePage } = {}) => {
      const context = await browser.newContext(contextOptions)
      contexts.push(context)
      const page = await context.newPage()
      page.on('pageerror', (error) => errors.push(error.message))
      const api = fakeApi()
      configure?.(api)
      await page.route('**/api/v1/**', (route) => api.handle(route))
      await preparePage?.(page)
      await page.goto(previewServer.url)
      await expect(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
      return {
        page,
        context,
        api,
        input: page.getByRole('textbox', { name: '发送消息', exact: true }),
        sidebar: page.getByRole('navigation', { name: '对话列表' }),
        origin: previewServer.origin,
      }
    })
    for (const context of contexts) await context.close()
    expect(errors).toEqual([])
  },
})

export async function send(page: Page, message: string): Promise<void> {
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
}

export async function conversationAction(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /，对话操作$/ }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

export async function rename(page: Page, title: string): Promise<void> {
  await conversationAction(page, '重命名')
  await page.getByRole('textbox', { name: '对话标题' }).fill(title)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '对话标题' })).toBeHidden()
}

export async function scrollHalfway(viewport: Locator): Promise<number> {
  const top = await viewport.evaluate((element) => {
    const next = Math.floor((element.scrollHeight - element.clientHeight) / 2)
    if (next <= 0) return 0
    if (element.scrollTop === next) return next
    return new Promise<number>((resolve) => {
      element.addEventListener('scroll', () => resolve(element.scrollTop), { once: true })
      element.scrollTop = next
    })
  })
  expect(top).toBeGreaterThan(0)
  return top
}
