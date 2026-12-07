import { http } from 'msw'
import { expect, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { FakeApi } from '../helpers/fake-api'
import { fakeApi } from '../helpers/fake-api'
import { renderApp } from './harness'

export interface FetchTracker {
  urls: string[]
  trackAbort: (path: string) => { started: Promise<void>; aborted: Promise<void> }
  waitForResponse: (predicate: (url: string, method: string) => boolean) => Promise<Response>
  restore: () => void
}

export function spyFetch(): FetchTracker {
  const realFetch = window.fetch.bind(window)
  const urls: string[] = []
  const abortWatchers = new Map<
    string,
    { started: PromiseWithResolvers<void>; aborted: PromiseWithResolvers<void> }
  >()
  const responseWatchers: Array<{
    predicate: (url: string, method: string) => boolean
    resolver: PromiseWithResolvers<Response>
  }> = []

  const spy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const parsed = new URL(raw, window.location.origin)
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    urls.push(parsed.pathname)

    const watcher = abortWatchers.get(parsed.pathname)
    if (watcher) {
      abortWatchers.delete(parsed.pathname)
      watcher.started.resolve()
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
      if (signal?.aborted) watcher.aborted.resolve()
      else signal?.addEventListener('abort', () => watcher.aborted.resolve(), { once: true })
    }

    const promise = realFetch(input, init)
    const matchIndex = responseWatchers.findIndex((item) => item.predicate(parsed.pathname, method))
    if (matchIndex >= 0) {
      const [matched] = responseWatchers.splice(matchIndex, 1)
      void promise.then(
        (response) => matched!.resolver.resolve(response.clone()),
        () => {},
      )
    }
    return promise
  })

  return {
    urls,
    trackAbort(path: string) {
      const started = Promise.withResolvers<void>()
      const aborted = Promise.withResolvers<void>()
      abortWatchers.set(path, { started, aborted })
      return { started: started.promise, aborted: aborted.promise }
    },
    waitForResponse(predicate) {
      const resolver = Promise.withResolvers<Response>()
      responseWatchers.push({ predicate, resolver })
      return resolver.promise
    },
    restore: () => spy.mockRestore(),
  }
}

export async function openChatApp(configure?: (api: FakeApi) => void) {
  const api = fakeApi()
  configure?.(api)
  await renderApp({
    viewport: { width: 1280, height: 720 },
    handlers: [http.all('/api/v1/*', ({ request }) => api.handleFetch(request))],
  })
  return {
    api,
    input: page.getByRole('textbox', { name: '发送消息', exact: true }),
    sidebar: page.getByRole('navigation', { name: '对话列表' }),
  }
}

export async function send(message: string): Promise<void> {
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
}

export async function conversationAction(name: string): Promise<void> {
  await page.getByRole('button', { name: /，对话操作$/ }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

export async function rename(title: string): Promise<void> {
  await conversationAction('重命名')
  await page.getByRole('textbox', { name: '对话标题' }).fill(title)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect.element(page.getByRole('textbox', { name: '对话标题' })).not.toBeInTheDocument()
}
