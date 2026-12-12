import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Run } from '@/api'
import type { DeferredRead } from '../helpers/fake-api'
import { conversationAction, openChatApp, rename, send, spyFetch } from './chat-stream-helpers'
import { worker } from './msw'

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
          .getByRole('alertdialog', { name: '删除对话', exact: true })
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
          sidebar.element().querySelector('.conversation-item [data-slot="conversation-title"]')
            ?.textContent,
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

test('updates conversation order on rename and isolates pin state from delayed stream snapshots', async () => {
  const { api, sidebar } = await openChatApp()
  await send('第一条消息')
  await rename('保存的想法')
  await page.getByRole('button', { name: '新建对话', exact: true }).click()
  await send('第二条消息')
  await rename('最近的对话')

  // Same-title rename updates updatedAt and moves the conversation to the top.
  const first = sidebar.getByRole('button', { name: '保存的想法', exact: true })
  await first.click()
  await rename('保存的想法')
  await expect
    .poll(
      () =>
        sidebar.element().querySelector('.conversation-item [data-slot="conversation-title"]')
          ?.textContent,
    )
    .toBe('保存的想法')

  // Pinning during an active stream survives a delayed older SSE snapshot.
  api.setBehavior('hold')
  const tracker = spyFetch()
  const runCreated = tracker.waitForResponse(
    (url, method) => method === 'POST' && url.endsWith('/runs'),
  )
  let oldEvents: ReturnType<typeof api.deferNextRead> | undefined
  try {
    await send('生成期间置顶')
    const run = (await (await runCreated).json()) as Run
    oldEvents = api.deferNextRead(`/runs/${run.id}/events`)
    await oldEvents.started
    await conversationAction('置顶会话')
    await expect.element(first).toHaveAttribute('aria-description', '已置顶')
    api.setBehavior('complete')
    oldEvents.resume()
    await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    await expect.element(first).toHaveAttribute('aria-description', '已置顶')
  } finally {
    tracker.restore()
    oldEvents?.resume()
  }
})

test('automatically reconnects inside the same reply without moving the reader and regenerates in place with idempotent retry', async () => {
  const { api, input } = await openChatApp((mock) => mock.setBehavior('hold'))
  await page.viewport(390, 844)
  api.appendNextDelta(
    Array.from({ length: 40 }, (_, index) => `第 ${index + 1} 段流式回复，用户正在向上阅读。`).join(
      '\n\n',
    ),
  )
  await send('生成一段可以滚动的回复')
  const replies = page.getByRole('article', { name: '助手回复' })
  const firstReply = replies.first()
  await expect
    .element(firstReply.getByText('第 40 段流式回复，用户正在向上阅读。', { exact: true }))
    .toBeVisible()
  await expect.element(firstReply.getByRole('button', { name: '立即重连' })).toBeVisible()

  const scroller = document.querySelector<HTMLElement>('[data-slot="messages-scroll"]')!
  scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - 220
  const position = scroller.scrollTop
  expect(position).toBeGreaterThan(0)
  await expect.element(page.getByRole('button', { name: '回到底部' })).toBeVisible()

  api.appendNextDelta('\n\n现在已自动重连。')
  api.setBehavior('complete')
  await expect.element(firstReply.getByText('现在已自动重连。', { exact: true })).toBeVisible()
  await expect.element(firstReply.getByRole('button', { name: '立即重连' })).not.toBeInTheDocument()
  expect(api.runCount).toBe(1)
  expect(Math.abs(scroller.scrollTop - position)).toBeLessThanOrEqual(2)

  // Failed turn regenerates in place, reuses the same requestId after confirmation failure, and keeps draft text.
  await page.viewport(1280, 720)
  api.setBehavior('run-error')
  await send('需要重新生成')
  await expect
    .element(replies.last().getByText('生成过程中发生错误', { exact: true }))
    .toBeVisible()
  await expect
    .element(replies.first().getByRole('button', { name: '重新生成' }))
    .not.toBeInTheDocument()

  await input.fill('保留尚未发送的草稿')
  api.setBehavior('snapshot-error-once')
  const regenerate = replies.last().getByRole('button', { name: '重新生成', exact: true })
  await replies.last().hover()
  await regenerate.click()
  await expect.element(page.getByRole('alert').filter({ hasText: 'Failed to fetch' })).toBeVisible()
  const firstAttempt = api.lastRequest
  expect(Object.keys(firstAttempt ?? {})).toEqual(['requestId'])

  api.setBehavior('complete')
  api.appendNextDelta('重新生成的答案')
  await replies.last().hover()
  await regenerate.click()
  await expect.element(replies.last().getByText('重新生成的答案', { exact: true })).toBeVisible()
  expect(api.lastRequest).toEqual(firstAttempt)
  expect(api.runCount).toBe(3)
  expect(replies.elements()).toHaveLength(2)
  await expect.element(input).toHaveValue('保留尚未发送的草稿')
})
