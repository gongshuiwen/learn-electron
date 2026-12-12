import type { ServerResponse } from 'node:http'
import type { Run } from '@/api'
import { expect, send, test } from './fixtures'

interface ClipboardTestWindow extends Window {
  copiedReply?: string
}

test('Web reconnects and reloads an active stream without duplicating replies, then cancels', async ({
  openApp,
}) => {
  const { page, api } = await openApp({ configure: (mock) => mock.setBehavior('hold') })
  await send(page, '请生成一段较长回复')
  await expect(page.getByRole('button', { name: '停止生成' })).toBeVisible()
  await expect(
    page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }),
  ).toBeVisible()
  await page.waitForResponse((response) => response.url().endsWith('/events'))
  expect(api.runCount).toBe(1)
  await expect(page.getByRole('article', { name: '助手回复' })).toHaveCount(1)

  const before = api.eventReads
  const resumed = page.waitForResponse((response) => response.url().endsWith('/events'))
  await page.reload()
  await resumed
  await expect(
    page.getByRole('article', { name: '助手回复' }).getByText('你好', { exact: true }),
  ).toBeVisible()
  expect(api.eventReads, 'refresh must subscribe to the active run').toBeGreaterThan(before)
  await expect(page.getByRole('article', { name: '助手回复' })).toHaveCount(1)
  await page.getByRole('button', { name: '停止生成' }).click()
  await expect(page.getByText('回复已停止', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
})

test('Web manually reconnects and keeps an interrupted reply copyable after sending again and reloading', async ({
  openApp,
}) => {
  const { page, api } = await openApp({ configure: (mock) => mock.setBehavior('hold') })
  await page.evaluate(() => {
    window.navigator.clipboard.writeText = (text: string) => {
      ;(window as ClipboardTestWindow).copiedReply = text
      return Promise.resolve()
    }
  })
  const partial = '这段内容在服务中断前已经收到'
  api.appendNextDelta(partial)
  await send(page, '开始一轮会被中断的生成')
  const replies = page.getByRole('article', { name: '助手回复' })
  const reply = replies.first()
  await expect(reply.getByText(partial, { exact: true })).toBeVisible()
  const reconnect = reply.getByRole('button', { name: '立即重连' })
  // Hold the automatic reconnect in flight so it cannot consume the interrupted state
  // before the explicit manual click aborts it and starts a fresh stream.
  const pendingAutoReconnect = api.deferNextRead('/runs/run-2/events')
  const status = reply.getByText('服务中断，已保留部分回复', { exact: true })
  try {
    await pendingAutoReconnect.started
    await expect(reconnect).toBeVisible()
    const previousReads = api.eventReads
    api.setBehavior('interrupted')
    await reconnect.click()
    await expect(status).toBeVisible()
    expect(api.eventReads).toBeGreaterThan(previousReads)
    pendingAutoReconnect.resume()
  } finally {
    pendingAutoReconnect.resume()
  }
  expect(api.runCount).toBe(1)
  await expect(replies).toHaveCount(1)
  await expect(reply).toBeFocused()
  const copy = reply.getByRole('button', { name: '复制回复' })
  await copy.click()
  await expect(reply.getByText('已复制回复', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as ClipboardTestWindow).copiedReply)).toBe(partial)

  api.setBehavior('complete')
  await send(page, '服务恢复后继续提问')
  await expect(replies.nth(1).getByText('你好', { exact: true })).toBeVisible()
  expect(api.runCount).toBe(2)
  await expect(status).toBeVisible()
  await page.reload()
  await expect(status).toBeVisible()
  await expect(replies).toHaveCount(2)
  await expect(reply.getByText(partial, { exact: true })).toHaveCount(1)
  await expect(copy).toBeEnabled()
})

test('Web supports direct follow-up during an active stream and preserves both turns across reload', async ({
  openApp,
  setEventStreamHandler,
}) => {
  const { page, api, input } = await openApp({ configure: (mock) => mock.setBehavior('hold') })
  const streamReady = Promise.withResolvers<ServerResponse>()
  setEventStreamHandler('/api/v1/runs/run-2/events', (response) => {
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.flushHeaders()
    streamReady.resolve(response)
  })
  await page.route('**/api/v1/runs/run-2/events', (route) => route.continue())

  const submitted = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/runs'),
  )
  await send(page, '先按旧方案展开')
  const firstRun = (await (await submitted).json()) as Run
  const liveStream = await streamReady.promise
  const firstSnapshot = {
    conversation: {
      id: firstRun.conversationId,
      title: '新对话',
      createdAt: firstRun.createdAt,
      updatedAt: firstRun.updatedAt,
      pinned: false,
    },
    messages: [
      {
        id: 'user-2',
        role: 'user',
        content: '先按旧方案展开',
        createdAt: firstRun.createdAt,
        status: 'complete',
      },
      {
        id: 'assistant-2',
        role: 'assistant',
        content: '第一轮半截回答',
        createdAt: firstRun.createdAt,
        status: 'streaming',
      },
    ],
    run: firstRun,
    sequence: 2,
  }
  liveStream.write(
    `id: 2\ndata: ${JSON.stringify({
      apiVersion: 1,
      conversationId: firstRun.conversationId,
      runId: firstRun.id,
      sequence: 2,
      type: 'snapshot',
      snapshot: firstSnapshot,
    })}\n\n`,
  )

  const replies = page.getByRole('article', { name: '助手回复' })
  await expect(replies.first().getByText('第一轮半截回答', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()

  api.setBehavior('complete')
  api.appendNextDelta('已按直接追问切换为新方案。')
  await input.fill('改用方案 A')
  const directSend = page.getByRole('button', { name: '插话发送', exact: true })
  await expect(directSend).toBeEnabled()
  await directSend.click()
  liveStream.end()

  await expect(
    replies.nth(1).getByText('已按直接追问切换为新方案。', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  expect(api.lastRequest?.supersedeRunId).toBe(firstRun.id)
  expect(api.lastRequest?.message).toBe('改用方案 A')

  await page.reload()
  await expect(page.getByRole('article', { name: '你的消息' })).toHaveCount(2)
  await expect(replies).toHaveCount(2)
  await expect(replies.first().getByText('回复已停止', { exact: true })).toBeVisible()
  await expect(
    replies.nth(1).getByText('已按直接追问切换为新方案。', { exact: true }),
  ).toBeVisible()
})

test('Web renders math, Mermaid and tables cleanly under strict production CSP with zero console errors', async ({
  openApp,
}) => {
  const { page, api } = await openApp()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content')
  expect(csp).toBeTruthy()
  expect(csp).not.toContain('unsafe-inline')

  api.appendNextDelta(
    [
      '行内公式 $E = mc^2$ 与块级公式：',
      '',
      '$$',
      '\\int_0^1 x^2 \\, dx = \\frac{1}{3}',
      '$$',
      '',
      '```mermaid',
      'flowchart LR',
      '  User --> Ashore',
      '```',
      '',
      '| 项目 | 结果 |',
      '| --- | --- |',
      '| CSP | 零告警 |',
      '',
      '<img src="https://evil.example/x.png" onerror="window.__xss=1" />',
    ].join('\n'),
  )

  await send(page, '验证生产 CSP 下的富文本渲染')
  const reply = page.getByRole('article', { name: '助手回复' })
  await expect(reply.locator('.katex-display')).toBeVisible()
  await expect(reply.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible()
  await expect(reply.getByRole('button', { name: '全屏查看表格', exact: true })).toBeVisible()
  await expect(reply.locator('img[src*="evil.example"]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined()

  // Verify Base UI Dialog, CommandPalette, and SettingsDialog run under strict production CSP with zero style/CSP errors.
  await reply.getByRole('button', { name: '全屏查看表格', exact: true }).click()
  const fullscreen = page.getByRole('dialog', { name: /^表格详情/ })
  await expect(fullscreen).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(fullscreen).toBeHidden()

  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
  await expect(palette).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()

  await page.keyboard.press('Control+,')
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect(settingsDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settingsDialog).toBeHidden()

  await page.reload()
  await expect(reply.locator('.katex-display')).toBeVisible()
  await expect(reply.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible()
  await expect(reply.locator('img[src*="evil.example"]')).toHaveCount(0)
  expect(errors).toEqual([])
})
