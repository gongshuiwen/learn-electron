import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { DeferredRead, FakeApi } from '../helpers/fake-api'
import { fakeApi } from '../helpers/fake-api'
import { renderApp } from './harness'
import { worker } from './msw'

interface FetchTracker {
  urls: string[]
  trackAbort: (path: string) => { started: Promise<void>; aborted: Promise<void> }
  waitForResponse: (predicate: (url: string, method: string) => boolean) => Promise<Response>
  restore: () => void
}

function spyFetch(): FetchTracker {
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

async function openChatApp(configure?: (api: FakeApi) => void) {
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

async function send(message: string): Promise<void> {
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill(message)
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
}

async function conversationAction(name: string): Promise<void> {
  await page.getByRole('button', { name: /，对话操作$/ }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

async function rename(title: string): Promise<void> {
  await conversationAction('重命名')
  await page.getByRole('textbox', { name: '对话标题' }).fill(title)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect.element(page.getByRole('textbox', { name: '对话标题' })).not.toBeInTheDocument()
}

test('confirms a new run with a read started after submission', async () => {
  const { api } = await openChatApp()
  await send('第一轮')
  await expect
    .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
    .toBeVisible()
  await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect
    .element(page.getByRole('heading', { name: '模型', exact: true, level: 1 }))
    .toBeVisible()

  const tracker = spyFetch()
  const abortedRead = tracker.trackAbort('/api/v1/conversations/conversation-1')
  const oldRead = api.deferNextRead<globalThis.Request>('/conversations/conversation-1')
  try {
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await oldRead.started
    api.setBehavior('hold')
    const submitted = tracker.waitForResponse(
      (url, method) => method === 'POST' && url.endsWith('/runs'),
    )
    await send('第二轮')
    await submitted
    await abortedRead.aborted
    oldRead.resume()
    await expect
      .element(page.getByRole('article', { name: '你的消息' }).getByText('第二轮', { exact: true }))
      .toBeVisible()
    await expect.element(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
    expect(api.runCount).toBe(2)
    await expect
      .element(page.getByRole('textbox', { name: '发送消息', exact: true }))
      .toHaveValue('')
    await page.getByRole('button', { name: '停止生成', exact: true }).click()
    await expect.element(page.getByText('回复已停止', { exact: true })).toBeVisible()
  } finally {
    tracker.restore()
    oldRead.resume()
  }
})

for (const confirmation of ['success', 'failure'] as const) {
  test(`preserves an in-flight write confirmation across navigation (${confirmation})`, async () => {
    const { api, input, sidebar } = await openChatApp()
    await send('已完成的一轮')
    await expect
      .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
      .toBeVisible()
    await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    api.setBehavior('hold')
    const writeRead = api.deferNextRead<globalThis.Request>('/conversations/conversation-1')
    let navigationRead: DeferredRead<globalThis.Request> | undefined
    // oxlint-disable-next-line typescript/unbound-method
    const originalIdbPut = window.IDBObjectStore.prototype.put
    try {
      await send('等待确认的一轮')
      await writeRead.started
      const requestId = api.lastRequest?.requestId
      navigationRead = api.deferNextRead<globalThis.Request>('/conversations/conversation-1')
      await page.getByRole('link', { name: '设置', exact: true }).click()
      await navigationRead.started
      await page.getByRole('button', { name: '关闭设置', exact: true }).click()
      await expect.element(page.getByRole('heading', { name: '新对话', exact: true })).toBeVisible()
      await expect.element(input).toHaveValue('等待确认的一轮')
      await expect.element(input).toBeDisabled()
      await expect
        .poll(
          () => sidebar.element().querySelector<HTMLButtonElement>('.conversation-item')?.disabled,
        )
        .toBe(true)

      if (confirmation === 'failure') {
        writeRead.resume({
          status: 503,
          json: { error: { code: 'unavailable', message: '确认读取暂不可用' } },
        })
        await expect
          .element(page.getByRole('alert').filter({ hasText: '确认读取暂不可用' }))
          .toBeVisible()
        await expect.element(input).toBeEnabled()
        await expect.element(input).toHaveValue('等待确认的一轮')
        api.setBehavior('complete')
        // Delay the IndexedDB draft clear to verify the confirmed message and
        // cleared composer commit together in the same render.
        window.IDBObjectStore.prototype.put = function (draft: unknown, ...args: [IDBValidKey?]) {
          const request = originalIdbPut.call(this, draft, ...args)
          const record = draft as {
            scope?: string
            text?: string
            pendingRequestId?: string
          } | null
          if (
            record?.scope === 'conversation:conversation-1' &&
            record.text === '' &&
            !record.pendingRequestId
          ) {
            window.IDBObjectStore.prototype.put = originalIdbPut
            const complete = this.transaction.oncomplete
            if (typeof complete === 'function') {
              this.transaction.oncomplete = (event) => {
                window.setTimeout(() => {
                  complete.call(this.transaction, event)
                }, 150)
              }
            }
          }
          return request
        }
        await page.getByRole('button', { name: '发送消息', exact: true }).click()
      } else {
        writeRead.resume()
      }

      await expect
        .element(
          page
            .getByRole('article', { name: '你的消息' })
            .getByText('等待确认的一轮', { exact: true }),
        )
        .toBeVisible()
      await expect.element(input).toHaveValue('')
      expect(api.lastRequest?.requestId).toBe(requestId)
      expect(api.runCount).toBe(2)
      navigationRead.resume()
      if (confirmation === 'success') {
        await page.getByRole('button', { name: '停止生成', exact: true }).click()
        await expect.element(page.getByText('回复已停止', { exact: true })).toBeVisible()
      } else {
        await expect
          .element(page.getByRole('button', { name: '发送消息', exact: true }))
          .toBeVisible()
        await expect
          .poll(() => page.getByRole('article', { name: '你的消息' }).elements().length)
          .toBe(2)
      }
    } finally {
      window.IDBObjectStore.prototype.put = originalIdbPut
      writeRead.resume()
      navigationRead?.resume()
    }
  })
}

for (const operation of ['create', 'delete'] as const) {
  test(`preserves ${operation} when a stale conversation list is in flight`, async () => {
    const { api, sidebar } = await openChatApp()
    await page.getByRole('button', { name: '新建对话', exact: true }).click()
    await send('现有会话的消息')
    await rename('现有会话')

    worker.use(
      http.get(
        '/api/v1/meta',
        () =>
          HttpResponse.json(
            { error: { code: 'unavailable', message: '暂时无法读取服务信息' } },
            { status: 503 },
          ),
        { once: true },
      ),
    )
    window.location.hash = ''
    await expect
      .element(page.getByRole('alert').filter({ hasText: '暂时无法读取服务信息' }))
      .toBeVisible()

    const tracker = spyFetch()
    const abortedRead = tracker.trackAbort('/api/v1/conversations')
    const oldRead = api.deferNextRead<globalThis.Request>('/conversations')
    try {
      window.location.hash = '/'
      await oldRead.started
      if (operation === 'create') {
        await page.getByRole('button', { name: '新建对话', exact: true }).click()
        await send('新会话的消息')
        await expect
          .element(
            page
              .getByRole('article', { name: '你的消息' })
              .getByText('新会话的消息', { exact: true }),
          )
          .toBeVisible()
      } else {
        await conversationAction('删除对话')
        await page
          .getByRole('dialog', { name: '删除对话', exact: true })
          .getByRole('button', { name: '删除对话', exact: true })
          .click()
        await expect
          .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
          .toBeVisible()
      }
      oldRead.resume()
      await abortedRead.aborted
      await expect
        .poll(() => sidebar.element().querySelectorAll('.conversation-item').length)
        .toBe(operation === 'create' ? 2 : 0)
      await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('新对话')
    } finally {
      tracker.restore()
      oldRead.resume()
    }
  })
}

test('isolates renames from delayed HTTP and equal-sequence SSE snapshots', async () => {
  const { api, sidebar } = await openChatApp((mock) => mock.setBehavior('hold'))
  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  const tracker = spyFetch()
  const submitted = tracker.waitForResponse(
    (url, method) => method === 'POST' && url.endsWith('/runs'),
  )
  await send('重命名时继续生成')
  const run = (await (await submitted).json()) as { id: string; conversationId: string }
  await expect
    .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
    .toBeVisible()

  const abortedEvents = tracker.trackAbort(`/api/v1/runs/${run.id}/events`)
  const oldEvents = api.deferNextRead<globalThis.Request>(`/runs/${run.id}/events`)
  const abortedRead = tracker.trackAbort(`/api/v1/conversations/${run.conversationId}`)
  const oldRead = api.deferNextRead<globalThis.Request>(`/conversations/${run.conversationId}`)
  let incremental: DeferredRead<globalThis.Request> | undefined
  let completion: DeferredRead<globalThis.Request> | undefined
  let afterTerminal: DeferredRead<globalThis.Request> | undefined
  try {
    await oldEvents.started
    window.location.hash = ''
    await oldRead.started
    api.appendNextDelta(' 重连后收到的新内容')
    incremental = api.deferNextRead<globalThis.Request>(`/runs/${run.id}/events`)
    const resumed = tracker.waitForResponse((url) => url === `/api/v1/runs/${run.id}/events`)
    const headerTrigger = page.getByRole('button', { name: /，对话操作$/ })
    await headerTrigger.click()
    const headerMenu = page.getByRole('menu')
    const deleteDuringStream = headerMenu.getByRole('menuitem', { name: '删除对话', exact: true })
    await expect.element(deleteDuringStream).toBeDisabled()
    await expect.element(deleteDuringStream).toHaveAttribute('title', '生成期间无法删除对话')
    await expect
      .element(headerMenu.getByRole('menuitem', { name: '重命名', exact: true }))
      .toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    await expect
      .element(headerMenu.getByRole('menuitem', { name: '置顶会话', exact: true }))
      .toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    await expect
      .element(headerMenu.getByRole('menuitem', { name: '重命名', exact: true }))
      .toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect.element(headerTrigger).toHaveFocus()
    await rename('生成中的新标题')
    await Promise.all([abortedEvents.aborted, abortedRead.aborted])
    oldRead.resume()
    oldEvents.resume()
    await incremental.started
    completion = api.deferNextRead<globalThis.Request>(`/runs/${run.id}/events`)
    api.setBehavior('complete')
    incremental.resume()
    await resumed
    await expect
      .element(page.getByRole('article', { name: '助手回复' }).getByText(/重连后收到的新内容/))
      .toBeVisible()
    await expect.element(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
    await completion.started
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('生成中的新标题')
    await expect
      .poll(
        () =>
          sidebar.element().querySelector('.conversation-item .conversation-title')?.textContent,
      )
      .toBe('生成中的新标题')
    expect(page.getByRole('article', { name: '助手回复' }).elements()).toHaveLength(1)
    expect(api.runCount).toBe(1)
    // A later reconnect must not hide failure to consume this terminal frame.
    afterTerminal = api.deferNextRead<globalThis.Request>(`/runs/${run.id}/events`)
    completion.resume()
    await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    await expect
      .element(page.getByRole('button', { name: '停止生成', exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('生成中的新标题')
  } finally {
    tracker.restore()
    oldRead.resume()
    oldEvents.resume()
    incremental?.resume()
    completion?.resume()
    afterTerminal?.resume()
  }
})

test('preserves a rejected draft and displays a subsequent generation failure', async () => {
  const { api, input, sidebar } = await openChatApp((mock) => mock.setBehavior('request-error'))
  await send('请求失败后保留草稿')
  await expect
    .element(page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' }))
    .toBeVisible()
  await expect.element(input).toHaveValue('请求失败后保留草稿')
  expect(sidebar.element().querySelectorAll('.conversation-item')).toHaveLength(0)
  api.setBehavior('run-error')
  await send('生成中出错')
  await expect
    .element(page.getByRole('alert').filter({ hasText: '生成过程中发生错误' }))
    .toBeVisible()
  await expect
    .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
    .toBeVisible()
})

test('isolates a delayed submission and unlocks navigation once it settles', async () => {
  const { api, sidebar, input } = await openChatApp()
  await send('原会话的消息')
  await rename('保存的想法')
  await page.getByRole('button', { name: '新建对话' }).click()
  await expect.element(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  api.setBehavior('hold')
  const delayed = api.deferNextRun()
  try {
    await send('延迟请求隔离')
    await delayed.started
    await expect.element(input).toBeDisabled()
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click({ force: true })
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('新对话')
    expect(sidebar.element().querySelectorAll('.conversation-item')).toHaveLength(1)
    delayed.resume()
    await expect
      .element(
        page.getByRole('article', { name: '你的消息' }).getByText('延迟请求隔离', { exact: true }),
      )
      .toBeVisible()
    await expect.element(page.getByRole('button', { name: '停止生成' })).toBeVisible()
    await expect.element(input).toBeEnabled()
    await expect.element(input).toHaveValue('')
    await input.fill('生成期间继续写的草稿')
    await expect
      .poll(
        () =>
          sidebar.element().querySelector('.conversation-item .conversation-title')?.textContent,
      )
      .toBe('新对话')
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
    await expect
      .element(page.getByRole('heading', { name: '保存的想法', exact: true }))
      .toBeVisible()
    expect(page.getByRole('article', { name: '你的消息' }).elements()).toHaveLength(1)
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await expect
      .element(
        page.getByRole('article', { name: '你的消息' }).getByText('延迟请求隔离', { exact: true }),
      )
      .toBeVisible()
    await expect.element(input).toHaveValue('生成期间继续写的草稿')
    await page.getByRole('button', { name: '停止生成' }).click()
    await expect.element(page.getByText('回复已停止', { exact: true })).toBeVisible()
  } finally {
    delayed.resume()
  }
})

for (const behavior of ['incompatible-events', 'invalid-payload', 'event-errors'] as const) {
  test(`reports ${behavior} and resumes the same run only after retry`, async () => {
    const { api, sidebar } = await openChatApp((mock) => mock.setBehavior(behavior))
    const tracker = spyFetch()
    try {
      await send(`校验回复流 ${behavior}`)
      const alert = page.getByRole('alert').filter({ hasText: /服务端事件.*不兼容|任务不存在/ })
      await expect.element(alert).toBeVisible()
      if (behavior === 'invalid-payload') {
        await conversationAction('置顶会话')
        await expect
          .poll(() =>
            sidebar.element().querySelector('.conversation-item[aria-description="已置顶"]'),
          )
          .not.toBeNull()
        await expect.element(alert).toBeVisible()
      }
      // Exceed the initial reconnect delay to catch an unintended retry loop.
      await new Promise((resolve) => window.setTimeout(resolve, 1100))
      const attempts = behavior === 'event-errors' ? 2 : 1
      expect(api.eventReads).toBe(attempts)
      const streamUrls = tracker.urls.filter((url) => url.endsWith('/events'))
      const streamUrl = streamUrls[0]!

      api.setBehavior('complete')
      await alert.getByRole('button', { name: '重试', exact: true }).click()
      await expect
        .element(page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }))
        .toBeVisible()
      await expect
        .element(page.getByRole('button', { name: '发送消息', exact: true }))
        .toBeVisible()
      expect(tracker.urls.filter((url) => url.endsWith('/events'))).toEqual(
        Array(attempts + 1).fill(streamUrl),
      )
      expect(api.runCount).toBe(1)
    } finally {
      tracker.restore()
    }
  })
}
