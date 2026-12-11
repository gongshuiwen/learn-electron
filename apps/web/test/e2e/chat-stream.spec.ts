import type { ServerResponse } from 'node:http'
import type { Run } from '@/api'
import { conversationAction, expect, rename, send, test } from './fixtures'

interface ClipboardTestWindow extends Window {
  copiedReply?: string
  copiedAnswer?: string
}

test('Web manages conversations and restores safely rendered HTTP chat history', async ({
  openApp,
}) => {
  const { page, api, sidebar } = await openApp()
  await send(page, '第一条消息')
  const reply = page.getByRole('article', { name: '助手回复' })
  await expect(reply.getByText('你好', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  expect(api.lastRequest?.message).toBe('第一条消息')
  expect(api.lastRequest?.requestId).toMatch(/^[\w-]{8,128}$/)
  expect(Object.keys(api.lastRequest ?? {}).sort()).toEqual(['draftId', 'message', 'requestId'])
  // Sending messages preserves the server-owned title until an explicit rename.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('新对话')
  await page.reload()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByText('第一条消息', { exact: true }),
  ).toBeVisible()
  await expect(reply).toHaveCount(1)
  await expect(reply.locator('img')).toHaveCount(0)
  await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
  await rename(page, '保存的想法')
  await page.getByRole('button', { name: '新建对话' }).click()
  await expect(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  await sidebar.getByRole('button', { name: '保存的想法', exact: true }).click()
  await expect(
    page.getByRole('article', { name: '你的消息' }).getByText('第一条消息', { exact: true }),
  ).toBeVisible()
  await conversationAction(page, '删除对话')
  await page
    .getByRole('alertdialog', { name: '删除对话', exact: true })
    .getByRole('button', { name: '删除对话', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  await expect(sidebar.locator('.conversation-item')).toHaveCount(0)
})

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
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('生成时保留的草稿')
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect(page.getByRole('heading', { name: '模型', exact: true, level: 1 })).toBeVisible()
  await page.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '发送消息', exact: true })).toHaveValue(
    '生成时保留的草稿',
  )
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

test('Web restores each conversation reading position and remembers following the bottom', async ({
  openApp,
}) => {
  const { page, api, sidebar } = await openApp()
  const size = { width: 1280, height: 720 }
  await page.setViewportSize(size)
  const viewport = page.locator('[data-slot="messages-scroll"]')
  const jump = page.getByRole('button', { name: '回到底部', exact: true })
  const titles = ['阅读位置甲', '阅读位置乙'] as const
  const positions = new Map<string, { top: number; bottom: number }>()

  for (const [index, title] of titles.entries()) {
    if (index) {
      await page.getByRole('button', { name: '新建对话', exact: true }).click()
      await expect(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
    }
    const paragraphs = Array.from({ length: 48 }, (_, i) => `${title}第 ${i + 1} 段。`)
    api.appendNextDelta(paragraphs.join('\n\n'))
    await send(page, title)
    await expect(page.getByText(paragraphs.at(-1)!, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    expect(
      await page.evaluate(() => {
        const transcript = window.document.querySelector('.transcript')!
        return {
          doc:
            window.document.documentElement.scrollHeight -
            window.document.documentElement.clientHeight,
          transcript: transcript.scrollHeight - transcript.clientHeight,
        }
      }),
    ).toEqual({ doc: 0, transcript: 0 })
    await rename(page, title)
    const position = await viewport.evaluate((element, atStart) => {
      const bottom = element.scrollHeight - element.clientHeight
      element.scrollTop = atStart ? 0 : Math.floor(bottom / 2)
      return { top: element.scrollTop, bottom }
    }, index === 1)
    if (index) expect(position.top).toBe(0)
    else expect(position.top).toBeGreaterThan(48)
    await expect(jump).toBeVisible()
    positions.set(title, position)
  }

  async function open(title: string) {
    await sidebar.getByRole('button', { name: title, exact: true }).click()
    await expect(page.getByText(`${title}第 48 段。`, { exact: true })).toBeVisible()
  }

  const { top, bottom } = positions.get(titles[0])!
  await page.setViewportSize({ ...size, height: size.height + bottom - top + 60 })
  await open(titles[0])
  await expect(jump).toBeVisible()
  expect(await viewport.evaluate((element) => element.scrollTop)).toBeLessThan(top)
  await page.setViewportSize(size)
  await page.waitForFunction((expected) => {
    const element = window.document.querySelector('[data-slot="messages-scroll"]')
    return Boolean(element && Math.abs(element.scrollTop - expected) <= 2)
  }, top)

  for (const [title, position] of positions) {
    await open(title)
    await expect(jump).toBeVisible()
    expect(
      Math.abs((await viewport.evaluate((element) => element.scrollTop)) - position.top),
    ).toBeLessThanOrEqual(2)
  }

  await jump.click()
  await open(titles[0])
  await open(titles[1])
  expect(
    await viewport.evaluate(
      (element) => element.scrollHeight - element.clientHeight - element.scrollTop <= 1,
    ),
  ).toBe(true)
  await expect(jump).toHaveCount(0)
})

test('Web automatically reconnects inside the same reply without moving the reader', async ({
  openApp,
}) => {
  const { page, api } = await openApp({ configure: (mock) => mock.setBehavior('hold') })
  await page.setViewportSize({ width: 390, height: 844 })
  api.appendNextDelta(
    Array.from({ length: 40 }, (_, index) => `第 ${index + 1} 段流式回复，用户正在向上阅读。`).join(
      '\n\n',
    ),
  )
  await send(page, '生成一段可以滚动的回复')
  const reply = page.getByRole('article', { name: '助手回复' })
  await expect(
    reply.getByText('第 40 段流式回复，用户正在向上阅读。', { exact: true }),
  ).toBeVisible()
  await expect(reply.getByRole('status').filter({ hasText: '正在重连' })).toBeVisible()
  await expect(reply.getByRole('button', { name: '立即重连' })).toBeVisible()

  const viewport = page.locator('[data-slot="messages-scroll"]')
  const position = await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight - element.clientHeight - 220
    return element.scrollTop
  })
  expect(position).toBeGreaterThan(0)
  const jump = page.getByRole('button', { name: '回到底部' })
  await expect(jump).toBeVisible()
  api.appendNextDelta('\n\n现在已自动重连。')
  api.setBehavior('complete')
  await expect(reply.getByText('现在已自动重连。', { exact: true })).toBeVisible()
  await expect(reply.getByRole('button', { name: '立即重连' })).toBeHidden()
  expect(api.runCount).toBe(1)
  await expect(reply).toHaveCount(1)
  await expect(page.getByRole('article', { name: '你的消息' })).toHaveCount(1)

  const restored = await viewport.evaluate((element) => element.scrollTop)
  expect(
    Math.abs(restored - position),
    `reading position changed from ${position} to ${restored}`,
  ).toBeLessThanOrEqual(2)
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect(viewport).toBeVisible()
  expect(
    Math.abs((await viewport.evaluate((element) => element.scrollTop)) - position),
  ).toBeLessThanOrEqual(2)
  await jump.click()
  await expect(jump).toBeHidden()
  expect(
    await viewport.evaluate(
      (element) => element.scrollHeight - element.clientHeight - element.scrollTop <= 1,
    ),
  ).toBe(true)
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

test('Web defaults thinking level to medium, switches mid-conversation and streams collapsible thinking', async ({
  openApp,
}) => {
  const { page, api } = await openApp({
    configure(mock) {
      mock.setThinkingLevels(['off', 'low', 'medium', 'high', 'xhigh'])
      mock.appendNextThinking('先拆解问题，再检查边界条件。', { hold: true })
      mock.setBehavior('hold')
    },
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.evaluate(() => {
    window.navigator.clipboard.writeText = (text: string) => {
      ;(window as ClipboardTestWindow).copiedAnswer = text
      return Promise.resolve()
    }
  })
  const thinkingTrigger = page.getByRole('button', { name: '选择思考等级', exact: true })
  await expect(thinkingTrigger).toBeVisible()
  await expect(thinkingTrigger).toHaveText(/中/)

  await send(page, '分析一段架构设计')
  const reply = page.getByRole('article', { name: '助手回复' })
  const rail = reply.locator('[data-slot="process-rail"]')
  const header = rail.locator('[data-slot="process-header"]')
  await expect(header.getByText('正在思考', { exact: true })).toBeVisible()
  expect(api.lastRequest?.thinkingLevel).toBe('medium')
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await expect(
    rail.getByText('先拆解问题，再检查边界条件。', { exact: true }).first(),
  ).toBeVisible()

  api.appendNextDelta('这是最终结论。')
  api.setBehavior('complete')
  await expect(reply.getByText('这是最终结论。', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  await expect(header.getByText('思考过程', { exact: true })).toBeVisible()
  await expect(header).toHaveAttribute('aria-expanded', 'false')

  await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await reply.getByRole('button', { name: '复制回复' }).click()
  expect(await page.evaluate(() => (window as ClipboardTestWindow).copiedAnswer)).toBe(
    '这是最终结论。',
  )

  await thinkingTrigger.click()
  const thinkingMenu = page.getByRole('menu', { name: '思考等级', exact: true })
  await expect(thinkingMenu).toBeVisible()
  await thinkingMenu.getByRole('menuitemradio', { name: /高.*深入分析/ }).click()
  await expect(thinkingMenu).toBeHidden()
  await expect(thinkingTrigger).toHaveText(/高/)
  await expect(
    page.getByRole('article', { name: '助手回复' }),
    'Changing thinking level must stay inside the existing conversation',
  ).toHaveCount(1)

  api.appendNextThinking('第二次更高强度的推理。')
  api.appendNextDelta('第二轮回答。')
  await send(page, '继续深入')
  await expect(reply.nth(1).getByText('第二轮回答。', { exact: true })).toBeVisible()
  expect(api.lastRequest?.thinkingLevel).toBe('high')

  await page.reload()
  await expect(reply.nth(1).getByText('第二轮回答。', { exact: true })).toBeVisible()
  await expect(thinkingTrigger).toHaveText(/高/)
  const restoredRail = reply.nth(1).locator('[data-slot="process-rail"]')
  const restoredHeader = restoredRail.locator('[data-slot="process-header"]')
  await expect(restoredHeader).toHaveAttribute('aria-expanded', 'false')
  await restoredHeader.click()
  await expect(restoredHeader).toHaveAttribute('aria-expanded', 'true')
  await expect(
    restoredRail.getByRole('region', { name: '思考过程内容' }).getByText('第二次更高强度的推理。', {
      exact: true,
    }),
  ).toBeVisible()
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
    ].join('\n'),
  )

  await send(page, '验证生产 CSP 下的富文本渲染')
  const reply = page.getByRole('article', { name: '助手回复' })
  await expect(reply.locator('.katex-display')).toBeVisible()
  await expect(reply.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible()
  await expect(reply.getByRole('button', { name: '全屏查看表格', exact: true })).toBeVisible()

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
  expect(errors).toEqual([])
})
