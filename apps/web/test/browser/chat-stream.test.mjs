import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  cacheDir,
  conversationAction,
  createBrowserHarness,
  rename,
  send,
} from '../helpers/browser.mjs'

const { fixture } = createBrowserHarness()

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
    await page
      .getByRole('dialog', { name: '删除对话', exact: true })
      .getByRole('button', { name: '删除对话', exact: true })
      .click()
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
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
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
      assert.deepEqual(
        await page.evaluate(() => ({
          doc:
            window.document.documentElement.scrollHeight -
            window.document.documentElement.clientHeight,
          transcript:
            window.document.querySelector('.transcript').scrollHeight -
            window.document.querySelector('.transcript').clientHeight,
        })),
        { doc: 0, transcript: 0 },
      )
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
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await page.getByRole('link', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await page.getByRole('link', { name: '返回对话', exact: true }).click()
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
    await page.getByRole('heading', { name: '模型', exact: true, level: 1 }).waitFor()
    const oldRead = api.deferNextRead('/conversations/conversation-1')
    try {
      await page.getByRole('link', { name: '返回对话', exact: true }).click()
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
        await page.getByRole('link', { name: '返回对话', exact: true }).click()
        await page.getByRole('heading', { name: '新对话', exact: true }).waitFor()
        assert.equal(await input.inputValue(), '等待确认的一轮')
        assert.equal(await input.isDisabled(), true)
        assert.equal(await sidebar.locator('.conversation-item').first().isDisabled(), true)
        if (confirmation === 'failure') {
          writeRead.resume({
            status: 503,
            json: { error: { code: 'unavailable', message: '确认读取暂不可用' } },
          })
          await page.getByRole('alert').filter({ hasText: '确认读取暂不可用' }).waitFor()
          assert.equal(await input.isDisabled(), false)
          assert.equal(await input.inputValue(), '等待确认的一轮')
          api.setBehavior('complete')
          // Delay the IndexedDB draft clear to verify the confirmed message and
          // cleared composer commit together in the same render.
          await page.evaluate(() => {
            const put = window.IDBObjectStore.prototype.put
            window.IDBObjectStore.prototype.put = function (draft, ...args) {
              const request = put.call(this, draft, ...args)
              if (
                draft?.scope === 'conversation:conversation-1' &&
                draft.text === '' &&
                !draft.pendingRequestId
              ) {
                window.IDBObjectStore.prototype.put = put
                const complete = this.transaction.oncomplete
                if (typeof complete === 'function') {
                  this.transaction.oncomplete = (event) => {
                    window.setTimeout(() => complete.call(this.transaction, event), 150)
                  }
                }
              }
              return request
            }
          })
          await page.getByRole('button', { name: '发送消息', exact: true }).click()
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
          await page
            .getByRole('article', { name: '你的消息' })
            .getByText('新会话的消息', { exact: true })
            .waitFor()
        } else {
          await conversationAction(page, '删除对话')
          await page
            .getByRole('dialog', { name: '删除对话', exact: true })
            .getByRole('button', { name: '删除对话', exact: true })
            .click()
          await page.getByRole('heading', { name: '从哪里开始？', exact: true }).waitFor()
        }
        oldRead.resume()
        await cancelled
        assert.equal(
          await sidebar.locator('.conversation-item').count(),
          operation === 'create' ? 2 : 0,
        )
        assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), '新对话')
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
      const headerTrigger = page.getByRole('button', { name: /，对话操作$/ })
      await headerTrigger.click()
      const headerMenu = page.getByRole('menu')
      const deleteDuringStream = headerMenu.getByRole('menuitem', { name: '删除对话', exact: true })
      assert.equal(await deleteDuringStream.isDisabled(), true)
      assert.equal(await deleteDuringStream.getAttribute('title'), '生成期间无法删除对话')
      await headerMenu
        .getByRole('menuitem', { name: '重命名', exact: true })
        .and(page.locator(':focus'))
        .waitFor()
      await page.keyboard.press('ArrowDown')
      await headerMenu
        .getByRole('menuitem', { name: '置顶会话', exact: true })
        .and(page.locator(':focus'))
        .waitFor()
      await page.keyboard.press('ArrowDown')
      await headerMenu
        .getByRole('menuitem', { name: '重命名', exact: true })
        .and(page.locator(':focus'))
        .waitFor()
      await page.keyboard.press('Escape')
      await headerTrigger.and(page.locator(':focus')).waitFor()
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
    assert.equal(await input.isDisabled(), true)
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click({ force: true })
    assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), '新对话')
    assert.equal(await sidebar.locator('.conversation-item').count(), 1)
    delayed.resume()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('延迟请求隔离', { exact: true })
      .waitFor()
    await page.getByRole('button', { name: '停止生成' }).waitFor()
    assert.equal(await input.isDisabled(), false)
    assert.equal(await input.inputValue(), '')
    await input.fill('生成期间继续写的草稿')
    assert.equal(await sidebar.locator('.conversation-item').first().textContent(), '新对话')
    await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
    await page.getByRole('heading', { name: '保存的想法', exact: true }).waitFor()
    assert.equal(await page.getByRole('article', { name: '你的消息' }).count(), 1)
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await page
      .getByRole('article', { name: '你的消息' })
      .getByText('延迟请求隔离', { exact: true })
      .waitFor()
    assert.equal(await input.inputValue(), '生成期间继续写的草稿')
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
        await conversationAction(page, '置顶会话')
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

test(
  'Web defaults thinking level to medium, switches mid-conversation and streams collapsible thinking',
  { timeout: 30_000 },
  async (t) => {
    const { page, api } = await fixture(t, (api) => {
      api.setThinkingLevels(['off', 'low', 'medium', 'high', 'xhigh'])
      api.appendNextThinking('先拆解问题，再检查边界条件。', { hold: true })
      api.setBehavior('hold')
    })
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.evaluate(() => {
      window.navigator.clipboard.writeText = async (text) => {
        window.copiedAnswer = text
      }
    })
    const thinkingTrigger = page.getByRole('button', { name: '选择思考等级', exact: true })
    await thinkingTrigger.waitFor()
    assert.match(await thinkingTrigger.textContent(), /中/)

    await send(page, '分析一段架构设计')
    const reply = page.getByRole('article', { name: '助手回复' })
    const disclosure = reply.locator('.thinking-disclosure')
    await disclosure.getByText('正在思考…', { exact: true }).waitFor()
    assert.equal(api.lastRequest.thinkingLevel, 'medium')
    assert.equal(await disclosure.evaluate((el) => el.open), true)
    await disclosure.getByText('先拆解问题，再检查边界条件。', { exact: true }).waitFor()

    api.appendNextDelta('这是最终结论。')
    api.setBehavior('complete')
    await reply.getByText('这是最终结论。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '发送消息', exact: true }).waitFor()
    await disclosure.getByText('思考过程', { exact: true }).waitFor()
    assert.equal(await disclosure.evaluate((el) => el.open), false)

    await disclosure.locator('summary').click()
    assert.equal(await disclosure.evaluate((el) => el.open), true)
    await reply.getByRole('button', { name: '复制回复' }).click()
    assert.equal(await page.evaluate(() => window.copiedAnswer), '这是最终结论。')

    await thinkingTrigger.click()
    const thinkingMenu = page.getByRole('listbox', { name: '思考等级', exact: true })
    await thinkingMenu.waitFor()
    await mkdir(cacheDir, { recursive: true })
    await page.screenshot({ path: join(cacheDir, 'composer-thinking-picker.png') })
    await thinkingMenu.getByRole('option', { name: /高.*深入分析/ }).click()
    await thinkingMenu.waitFor({ state: 'hidden' })
    assert.match(await thinkingTrigger.textContent(), /高/)
    assert.equal(
      await page.getByRole('article', { name: '助手回复' }).count(),
      1,
      'Changing thinking level must stay inside the existing conversation',
    )

    api.appendNextThinking('第二次更高强度的推理。')
    api.appendNextDelta('第二轮回答。')
    await send(page, '继续深入')
    await reply.nth(1).getByText('第二轮回答。', { exact: true }).waitFor()
    assert.equal(api.lastRequest.thinkingLevel, 'high')

    await page.reload()
    await reply.nth(1).getByText('第二轮回答。', { exact: true }).waitFor()
    assert.match(await thinkingTrigger.textContent(), /高/)
    const restoredDisclosure = reply.nth(1).locator('.thinking-disclosure')
    assert.equal(await restoredDisclosure.evaluate((el) => el.open), false)
    await restoredDisclosure.locator('summary').click()
    await restoredDisclosure.getByText('第二次更高强度的推理。', { exact: true }).waitFor()

    await page.setViewportSize({ width: 390, height: 844 })
    await thinkingTrigger.click()
    await thinkingMenu.waitFor()
    await page.screenshot({ path: join(cacheDir, 'composer-thinking-picker-mobile.png') })
    await page.keyboard.press('Escape')
    await thinkingMenu.waitFor({ state: 'hidden' })
  },
)
