import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Conversation, ConversationSnapshot, Message, Run } from '@/api'
import { platform } from '@/platform'
import { makeMeta, renderApp, sseSnapshot } from './harness'

const timestamp = '2026-12-01T10:00:00.000Z'

const projectConversation: Conversation = {
  id: 'conv-workbench',
  title: '会话工作台回归',
  createdAt: timestamp,
  updatedAt: timestamp,
  pinned: false,
  agent: { projectId: 'proj-1', workspaceName: 'ashore' },
}

function makeWorkbenchSnapshot(overrides: {
  messages: Message[]
  run: Run | null
  sequence?: number
}): ConversationSnapshot {
  return {
    conversation: projectConversation,
    messages: overrides.messages,
    run: overrides.run,
    sequence: overrides.sequence ?? 1,
  }
}

test('keeps composer bottom controls aligned at 28px with 32px primary action and zero anchor drift across running and narrow states', async () => {
  let current: ConversationSnapshot = makeWorkbenchSnapshot({
    sequence: 2,
    run: {
      id: 'run-steady',
      conversationId: projectConversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '检查底栏几何稳定性',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '正在流式生成中…',
        createdAt: timestamp,
        status: 'streaming',
      },
    ],
  })

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            engine: 'pi',
            selection: { instanceId: 'test-provider', modelId: 'claude-sonnet-4-5-thinking' },
            target: { instanceId: 'test-provider', modelId: 'claude-sonnet-4-5-thinking' },
            thinkingLevels: ['off', 'medium', 'high'],
            capabilities: { tools: true, editFiles: true, runCommands: true },
          }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () => HttpResponse.json(current)),
      http.get('/api/v1/runs/run-steady/events', ({ request }) =>
        sseSnapshot(current, request.signal),
      ),
      http.post('/api/v1/runs/run-steady/cancel', () => {
        const cancelled: Run = { ...current.run!, status: 'cancelled' }
        current = makeWorkbenchSnapshot({
          sequence: 3,
          run: cancelled,
          messages: [
            current.messages[0]!,
            { ...current.messages[1]!, status: 'interrupted', finishReason: 'cancelled' },
          ],
        })
        return HttpResponse.json(cancelled)
      }),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  const permission = page.getByRole('button', { name: '选择会话执行权限', exact: true })
  const model = page.getByRole('button', { name: '选择聊天模型', exact: true })
  const thinking = page.getByRole('button', { name: '选择思考等级', exact: true })
  const primaryStop = page.getByRole('button', { name: '停止生成', exact: true })
  await expect.element(primaryStop).toBeVisible()

  // All secondary bottom pills share the exact 28px desktop height alongside the 32px primary stop button, and empty running state hides the disabled send button.
  expect(Math.round(permission.element().getBoundingClientRect().height)).toBe(28)
  expect(Math.round(model.element().getBoundingClientRect().height)).toBe(28)
  expect(Math.round(thinking.element().getBoundingClientRect().height)).toBe(28)
  expect(Math.round(primaryStop.element().getBoundingClientRect().height)).toBe(32)
  await expect
    .element(page.getByRole('button', { name: '插话发送', exact: true }))
    .not.toBeInTheDocument()

  const modelLeftRunningEmpty = model.element().getBoundingClientRect().left
  const thinkingLeftRunningEmpty = thinking.element().getBoundingClientRect().left
  const actionRight = primaryStop.element().getBoundingClientRect().right

  // Typing follow-up text reveals compact Stop + Steer Send without moving left-anchored Model/Thinking triggers.
  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await userEvent.fill(input, '直接切入新方向')
  const steer = page.getByRole('button', { name: '插话发送', exact: true })
  await expect.element(primaryStop).toBeVisible()
  await expect.element(steer).toBeEnabled()
  await expect.element(steer.getByText('插话')).toBeVisible()
  expect(steer.element().getBoundingClientRect().right).toBe(actionRight)
  expect(
    Math.abs(model.element().getBoundingClientRect().left - modelLeftRunningEmpty),
  ).toBeLessThanOrEqual(0.5)
  expect(
    Math.abs(thinking.element().getBoundingClientRect().left - thinkingLeftRunningEmpty),
  ).toBeLessThanOrEqual(0.5)

  // The compact buttons keep their accessible names and leave room for the model controls.
  await page.viewport(390, 460)
  const bottomBar = document.querySelector<HTMLElement>('.composer-bottom')!
  await expect.element(steer.getByText('插话')).not.toBeVisible()
  expect(steer.element().getBoundingClientRect().width).toBe(
    primaryStop.element().getBoundingClientRect().width,
  )
  expect(thinking.element().getBoundingClientRect().right).toBeLessThanOrEqual(
    primaryStop.element().getBoundingClientRect().left,
  )
  expect(bottomBar.scrollWidth).toBeLessThanOrEqual(bottomBar.clientWidth)

  // Cancelling returns to idle Send without shifting Model/Thinking anchor coordinates.
  await page.viewport(1280, 800)
  await primaryStop.click()
  const send = page.getByRole('button', { name: '发送消息', exact: true })
  await expect.element(send).toBeVisible()
  expect(send.element().getBoundingClientRect().right).toBe(actionRight)
  expect(
    Math.abs(model.element().getBoundingClientRect().left - modelLeftRunningEmpty),
  ).toBeLessThanOrEqual(0.5)
  expect(
    Math.abs(thinking.element().getBoundingClientRect().left - thinkingLeftRunningEmpty),
  ).toBeLessThanOrEqual(0.5)
})

test('supports paste deduplication, drag-drop attachments, expandable long draft, char warning, surface click focus and IME guard', async () => {
  const submittedBodies: Array<{ message?: string }> = []
  let created = false

  await renderApp({
    viewport: { width: 1280, height: 800 },
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            engine: 'pi',
            configured: true,
            supportsImages: false,
            selection: { instanceId: 'test-provider', modelId: 'text-only-model' },
            target: { instanceId: 'test-provider', modelId: 'text-only-model' },
          }),
        ),
      ),
      http.get('/api/v1/model', () =>
        HttpResponse.json({
          model: { provider: 'test', id: 'text-only-model' },
          configured: true,
          supportsImages: false,
          selection: { instanceId: 'test-provider', modelId: 'text-only-model' },
          target: { instanceId: 'test-provider', modelId: 'text-only-model' },
        }),
      ),
      http.post('/api/v1/runs', async ({ request }) => {
        const body = (await request.json()) as { message?: string }
        submittedBodies.push(body)
        created = true
        return HttpResponse.json(
          {
            id: 'run-new',
            conversationId: 'conv-new',
            status: 'completed',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          { status: 202 },
        )
      }),
      http.get('/api/v1/conversations/conv-new', () =>
        HttpResponse.json({
          conversation: {
            id: 'conv-new',
            title: '新对话',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          messages: created
            ? [
                {
                  id: 'u-new',
                  role: 'user',
                  content: submittedBodies.at(-1)?.message ?? '',
                  createdAt: timestamp,
                  status: 'complete',
                },
                {
                  id: 'a-new',
                  role: 'assistant',
                  content: '已收到',
                  createdAt: timestamp,
                  status: 'complete',
                },
              ]
            : [],
          run: {
            id: 'run-new',
            conversationId: 'conv-new',
            status: 'completed',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          sequence: 1,
        }),
      ),
    ],
  })

  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  const inputEl = input.element() as HTMLTextAreaElement
  const composerEl = document.querySelector<HTMLFormElement>('.composer')!

  // Clicking empty surface inside .composer focuses the textarea.
  inputEl.blur()
  expect(document.activeElement).not.toBe(inputEl)
  const bottomWhitespace = document.querySelector<HTMLElement>('.composer-bottom')!
  bottomWhitespace.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
  )
  await expect.element(input).toHaveFocus()

  // Pasting two identically named screenshots renames them sequentially and marks them incompatible on a non-vision model.
  const pasteImage = () => {
    const dt = new DataTransfer()
    dt.items.add(
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'image.png', { type: 'image/png' }),
    )
    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    })
    inputEl.dispatchEvent(pasteEvent)
  }
  pasteImage()
  pasteImage()

  const draftList = page.getByRole('list', { name: '待发送附件', exact: true })
  await expect.element(draftList.getByText('截图-1.png', { exact: true })).toBeVisible()
  await expect.element(draftList.getByText('截图-2.png', { exact: true })).toBeVisible()
  expect(
    draftList.element().querySelectorAll('.attachment-chip[data-incompatible="true"]'),
  ).toHaveLength(2)
  expect(document.querySelector('.composer-tray[data-tone="danger"]')).not.toBeNull()

  // Dragging files activates the out-of-flow drop overlay and dropping attaches the file cleanly.
  const dropData = new DataTransfer()
  dropData.items.add(new File(['console.log(1)'], 'debug.log', { type: 'text/plain' }))
  composerEl.dispatchEvent(
    new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dropData }),
  )
  await expect.poll(() => composerEl.dataset.dragOver).toBe('true')
  composerEl.dispatchEvent(
    new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dropData }),
  )
  await expect.poll(() => composerEl.dataset.dragOver).toBeUndefined()
  await expect.element(draftList.getByText('debug.log', { exact: true })).toBeVisible()

  // Remove incompatible images so sending becomes available again.
  await draftList.getByRole('button', { name: '移除 截图-1.png', exact: true }).click()
  await draftList.getByRole('button', { name: '移除 截图-2.png', exact: true }).click()
  await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled()

  // Long draft reveals the inline expand toggle with zero textarea right-padding/width reflow, and Esc collapses expanded mode.
  const paddingRightBefore = getComputedStyle(inputEl).paddingRight
  const widthBefore = inputEl.getBoundingClientRect().width
  await userEvent.fill(
    input,
    Array.from({ length: 12 }, (_, idx) => `第 ${idx + 1} 行长草稿`).join('\n'),
  )
  const expandBtn = page.getByRole('button', { name: '展开编辑区', exact: true })
  await expect.element(expandBtn).toBeVisible()
  expect(getComputedStyle(inputEl).paddingRight).toBe(paddingRightBefore)
  expect(Math.abs(inputEl.getBoundingClientRect().width - widthBefore)).toBeLessThanOrEqual(0.5)
  const compactHeight = inputEl.getBoundingClientRect().height
  await expandBtn.click()
  await expect.element(page.getByRole('button', { name: '收起编辑区', exact: true })).toBeVisible()
  await expect.poll(() => inputEl.getBoundingClientRect().height).toBeGreaterThan(compactHeight)
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('button', { name: '展开编辑区', exact: true })).toBeVisible()

  // Approaching the 32,000-character limit surfaces the tabular-nums counter.
  expect(document.querySelector('[data-slot="composer-char-counter"]')).toBeNull()
  await userEvent.fill(input, 'a'.repeat(26_000))
  await expect
    .poll(() => document.querySelector('[data-slot="composer-char-counter"]')?.textContent)
    .toContain('26,000 / 32,000')

  // IME keyCode 229 Enter must not submit; Ctrl+Enter submits cleanly.
  await userEvent.fill(input, '验证 IME 与快捷提交')
  const imeEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  Object.defineProperty(imeEnter, 'keyCode', { value: 229 })
  inputEl.dispatchEvent(imeEnter)
  expect(submittedBodies).toHaveLength(0)

  inputEl.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }),
  )
  await expect.poll(() => submittedBodies.length).toBe(1)
  expect(submittedBodies[0]?.message).toBe('验证 IME 与快捷提交')
})

test('polishes long prompt clamp, sent attachment chips, zero-shift copy feedback, and gated turn rail', async () => {
  const originalCopy = platform.copyText
  platform.copyText = () => Promise.resolve()

  const longPrompt = Array.from(
    { length: 10 },
    (_, idx) => `第 ${idx + 1} 行长提问上下文说明，用于验证提问块自动折叠与展开行为。`,
  ).join('\n')
  const fillerBody = Array.from(
    { length: 10 },
    (_, idx) => `详细分析段落 ${idx + 1}：保持阅读节奏与滚动锚点稳定。`,
  ).join('\n\n')

  const conversation: Conversation = {
    id: 'conv-transcript-polish',
    title: '会话区打磨验证',
    createdAt: timestamp,
    updatedAt: timestamp,
    pinned: false,
  }
  const snapshot: ConversationSnapshot = {
    conversation,
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: longPrompt,
        attachments: [
          { name: 'scroll-guard.ts', mimeType: 'text/plain', size: 2048 },
          { name: 'layout-preview.png', mimeType: 'image/png', size: 153600 },
        ],
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: fillerBody,
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'u-2',
        role: 'user',
        content: '第二轮补充细节',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-2',
        role: 'assistant',
        content: fillerBody,
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'u-3',
        role: 'user',
        content: '第三轮最终收尾',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-3',
        role: 'assistant',
        content: '全部调整已收敛并就绪。',
        createdAt: timestamp,
        status: 'complete',
      },
    ],
    run: {
      id: 'run-transcript-polish',
      conversationId: conversation.id,
      status: 'completed',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    sequence: 1,
  }

  try {
    await renderApp({
      viewport: { width: 1360, height: 680 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () => HttpResponse.json(makeMeta())),
        http.get('/api/v1/conversations', () => HttpResponse.json([conversation])),
        http.get(`/api/v1/conversations/${conversation.id}`, () => HttpResponse.json(snapshot)),
      ],
    })

    await page.getByRole('button', { name: '会话区打磨验证', exact: true }).click()
    const userMessages = page.getByRole('article', { name: '你的消息' })
    const firstQuestion = userMessages.first()
    await expect.element(firstQuestion).toBeVisible()

    // 1. Sent attachments render unified chips with mineral kind markers and formatted file sizes.
    const sentAttachments = firstQuestion.getByRole('list', { name: '附件', exact: true })
    await expect.element(sentAttachments).toHaveAttribute('data-variant', 'sent')
    expect(
      Array.from(sentAttachments.element().querySelectorAll('[data-slot="attachment-name"]')).map(
        (el) => el.textContent,
      ),
    ).toEqual(['scroll-guard.ts', 'layout-preview.png'])
    expect(
      sentAttachments.element().querySelector('[data-slot="attachment-thumb"][data-kind="file"]')
        ?.textContent,
    ).toBe('TS')
    expect(
      sentAttachments.element().querySelector('[data-slot="attachment-thumb"][data-kind="image"]'),
    ).not.toBeNull()
    expect(sentAttachments.element().textContent).toContain('2 KB')
    expect(sentAttachments.element().textContent).toContain('150 KB')

    // 2. Long prompt auto-clamps and toggles without polluting .message-content text.
    const promptBody = firstQuestion.element().querySelector<HTMLElement>('.turn-prompt-body')!
    await expect.poll(() => promptBody.dataset.clamped).toBe('true')
    const expandButton = firstQuestion.getByRole('button', { name: '展开完整提问', exact: true })
    await expect.element(expandButton).toBeVisible()
    expect(firstQuestion.element().querySelector('.message-content')?.textContent).not.toContain(
      '展开完整提问',
    )
    await expandButton.click()
    await expect.poll(() => promptBody.dataset.clamped).toBeUndefined()
    await expect
      .element(firstQuestion.getByRole('button', { name: '收起长提问', exact: true }))
      .toBeVisible()

    // 3. Assistant copy feedback stays after regenerate with zero horizontal shift.
    const latestReply = page.getByRole('article', { name: '助手回复' }).last()
    const regenButton = latestReply.getByRole('button', { name: '重新生成', exact: true })
    await expect.element(regenButton).toBeVisible()
    const beforeLeft = regenButton.element().getBoundingClientRect().left
    await latestReply.getByRole('button', { name: '复制回复', exact: true }).click()
    await expect
      .poll(() => {
        const copiedNote = latestReply
          .element()
          .querySelector<HTMLElement>('.message-actions-copied')
        return copiedNote ? Number(getComputedStyle(copiedNote).opacity) : 0
      })
      .toBe(1)
    expect(regenButton.element().getBoundingClientRect().left).toBeCloseTo(beforeLeft, 1)
    expect(latestReply.element().querySelector('.message-actions-time')?.textContent).toMatch(
      /^\d{2}:\d{2}$/,
    )

    // 4. Wide-screen gated turn rail renders for >= 3 scrollable turns, opens a Portal list on focus/Escape, and flashes the located turn.
    const turnRail = page.getByRole('navigation', { name: '轮次导航', exact: true })
    await expect.element(turnRail).toBeVisible()
    const firstTick = turnRail.getByRole('button', { name: '跳至第 1 轮', exact: true })
    ;(firstTick.element() as HTMLButtonElement).focus()
    const turnList = page.getByRole('list', { name: '轮次列表', exact: true })
    await expect.element(turnList).toBeVisible()
    expect(turnRail.element().contains(turnList.element())).toBe(false)
    const turnPopover = turnList.element().parentElement!
    expect(getComputedStyle(turnPopover).overflow).toBe('visible')
    expect(
      Number.parseFloat(getComputedStyle(turnPopover, '::after').width),
    ).toBeGreaterThanOrEqual(12)
    await userEvent.keyboard('{Escape}')
    await expect.element(turnList).not.toBeInTheDocument()
    await firstTick.click()
    await expect.poll(() => document.getElementById('turn-1')?.dataset.flash).toBe('true')

    // 5. Right-aligned user bubbles align on the trailing reading edge, clear TurnRail, drop dividers, and separate from canvas across themes.
    const secondPrompt = userMessages.nth(1).element() as HTMLElement
    const latestPrompt = userMessages.nth(2).element() as HTMLElement
    const secondReply = page
      .getByRole('article', { name: '助手回复' })
      .nth(1)
      .element() as HTMLElement
    const turn1 = document.getElementById('turn-1')!
    const turn2 = document.getElementById('turn-2')!
    const secondRect = secondPrompt.getBoundingClientRect()
    const latestRect = latestPrompt.getBoundingClientRect()
    const railRect = turnRail.element().getBoundingClientRect()
    expect(Math.abs(secondRect.right - latestRect.right)).toBeLessThanOrEqual(0.5)
    expect(secondRect.left).toBeGreaterThan(secondReply.getBoundingClientRect().left)
    expect(railRect.left - secondRect.right).toBeGreaterThanOrEqual(40)
    expect(secondPrompt.scrollWidth).toBeLessThanOrEqual(secondPrompt.clientWidth)
    expect(latestPrompt.scrollWidth).toBeLessThanOrEqual(latestPrompt.clientWidth)
    expect(getComputedStyle(turn2).borderTopWidth).toBe('0px')
    expect(Number.parseFloat(getComputedStyle(turn2).marginTop)).toBeGreaterThan(
      Number.parseFloat(getComputedStyle(turn1).rowGap) * 2,
    )

    const hadDarkClass = document.documentElement.classList.contains('dark')
    try {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle('dark', dark)
        const canvasBg = getComputedStyle(document.body).backgroundColor
        expect(getComputedStyle(secondPrompt).backgroundColor).not.toBe(canvasBg)
      }
    } finally {
      document.documentElement.classList.toggle('dark', hadDarkClass)
    }
  } finally {
    platform.copyText = originalCopy
  }
})

test('keeps main conversation reading column aligned without layout shift when scrollbars appear', async () => {
  const longText = Array.from(
    { length: 24 },
    (_, idx) => `第 ${idx + 1} 段正文用于触发纵向滚动条。`,
  ).join('\n\n')
  const conversation: Conversation = {
    id: 'conv-scrollbar-stability',
    title: '滚动条防跳变验证',
    createdAt: timestamp,
    updatedAt: timestamp,
    pinned: false,
  }
  const makeSnapshot = (
    content: string,
    sequence: number,
    active: boolean,
  ): ConversationSnapshot => ({
    conversation,
    sequence,
    run: {
      id: 'run-scroll',
      conversationId: conversation.id,
      status: active ? 'running' : 'completed',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-scroll',
        role: 'user',
        content: '检查滚动条对齐与防跳变',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-scroll',
        role: 'assistant',
        content,
        createdAt: timestamp,
        status: active ? 'streaming' : 'complete',
      },
    ],
  })
  const shortSnapshot = makeSnapshot('简短回复。', 1, true)
  const longSnapshot = makeSnapshot(longText, 2, false)
  let pushSnapshot: ((next: ConversationSnapshot) => void) | undefined

  await renderApp({
    viewport: { width: 1280, height: 600 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () => HttpResponse.json(makeMeta())),
      http.get('/api/v1/conversations', () => HttpResponse.json([conversation])),
      http.get(`/api/v1/conversations/${conversation.id}`, () => HttpResponse.json(shortSnapshot)),
      http.get('/api/v1/runs/run-scroll/events', ({ request }) => {
        const encoder = new TextEncoder()
        const encode = (snapshot: ConversationSnapshot) =>
          encoder.encode(
            `id: ${snapshot.sequence}\ndata: ${JSON.stringify({
              apiVersion: 1,
              conversationId: snapshot.conversation.id,
              runId: 'run-scroll',
              sequence: snapshot.sequence,
              type: 'snapshot',
              snapshot,
            })}\n\n`,
          )
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encode(shortSnapshot))
            const close = () => {
              try {
                controller.close()
              } catch {
                // Stream already closed.
              }
            }
            pushSnapshot = (next) => {
              controller.enqueue(encode(next))
              close()
            }
            if (request.signal.aborted) close()
            else request.signal.addEventListener('abort', close, { once: true })
          },
        })
        return new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } })
      }),
    ],
  })

  await expect.element(page.getByText('简短回复。', { exact: true })).toBeVisible()
  await expect.poll(() => Boolean(pushSnapshot)).toBe(true)

  const measure = () => {
    const scroller = document.querySelector<HTMLElement>('[data-slot="messages-scroll"]')!
    return {
      scrollbarGutter: getComputedStyle(scroller).scrollbarGutter,
      gutter: scroller.offsetWidth - scroller.clientWidth,
      scrollable: scroller.scrollHeight > scroller.clientHeight,
      overflowX: scroller.scrollWidth > scroller.clientWidth,
      bubble: document.querySelector<HTMLElement>('.turn-header')!.getBoundingClientRect(),
      reply: document.querySelector<HTMLElement>('.message-assistant')!.getBoundingClientRect(),
      composer: document.querySelector<HTMLElement>('.composer')!.getBoundingClientRect(),
    }
  }

  const widths = [
    [1280, true],
    [960, true],
    [800, false],
    [641, false],
    [640, false],
    [390, false],
  ] as const
  const resizeAndWaitForSidebar = async (width: number, hasSidebar: boolean) => {
    await page.viewport(width, 600)
    await expect.poll(() => Math.round(document.documentElement.clientWidth)).toBe(width)
    await expect.poll(() => Boolean(document.querySelector('#app-sidebar'))).toBe(hasSidebar)
  }
  const before = new Map<number, ReturnType<typeof measure>>()
  for (const [width, hasSidebar] of widths) {
    await resizeAndWaitForSidebar(width, hasSidebar)
    const m = measure()
    expect(m.scrollbarGutter).toBe('stable')
    expect(m.scrollable).toBe(false)
    expect(m.overflowX).toBe(false)
    expect(Math.abs(m.reply.left - m.composer.left)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(m.bubble.right - m.composer.right)).toBeLessThanOrEqual(0.5)
    before.set(width, m)
  }

  // A one-pixel wider column should grow both the content and its insets, without a step.
  const growth = before.get(641)!.composer.width - before.get(640)!.composer.width
  expect(growth).toBeGreaterThan(0)
  expect(growth).toBeLessThan(1)
  expect(before.get(800)!.composer.width).toBe(before.get(1280)!.composer.width)

  pushSnapshot!(longSnapshot)
  await expect.element(page.getByText(/第 24 段正文/)).toBeVisible()

  for (const [width, hasSidebar] of widths) {
    await resizeAndWaitForSidebar(width, hasSidebar)
    await expect.poll(() => measure().scrollable).toBe(true)
    const prev = before.get(width)!
    const next = measure()
    expect(next.gutter).toBe(prev.gutter)
    expect(next.overflowX).toBe(false)
    expect(Math.abs(next.reply.left - prev.reply.left)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(next.bubble.right - prev.bubble.right)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(next.reply.left - next.composer.left)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(next.bubble.right - next.composer.right)).toBeLessThanOrEqual(0.5)
  }
})

test('keeps composer stop and steer controls unclipped in narrow containers with all pickers and char counter active', async () => {
  const streamingSnapshot = makeWorkbenchSnapshot({
    sequence: 3,
    run: {
      id: 'run-narrow-composer',
      conversationId: projectConversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-narrow',
        role: 'user',
        content: '窄屏全控件验证',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-narrow',
        role: 'assistant',
        content: '正在生成中…',
        createdAt: timestamp,
        status: 'streaming',
      },
    ],
  })

  await renderApp({
    viewport: { width: 360, height: 640 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            engine: 'pi',
            model: { provider: 'anthropic', id: 'claude-sonnet-4-5-20250929' },
            selection: { instanceId: 'anthropic-main', modelId: 'claude-sonnet-4-5-20250929' },
            target: { instanceId: 'anthropic-main', modelId: 'claude-sonnet-4-5-20250929' },
            thinkingLevels: ['off', 'low', 'medium', 'high'],
            capabilities: { tools: true, editFiles: true, runCommands: true, mcp: true },
          }),
        ),
      ),
      http.get('/api/v1/projects', () =>
        HttpResponse.json([
          {
            id: 'proj-1',
            name: 'Ashore',
            workspaceName: 'ashore',
            executionMode: 'auto_edit',
            defaultMcpServerIds: ['mcp-1'],
          },
        ]),
      ),
      http.get('/api/v1/mcp/servers', () =>
        HttpResponse.json({
          servers: [
            {
              id: 'mcp-1',
              name: 'filesystem',
              enabled: true,
              status: 'connected',
              transport: { type: 'stdio', command: 'npx', args: [] },
              tools: [],
            },
          ],
        }),
      ),
      http.get('/api/v1/conversations', () =>
        HttpResponse.json([
          { ...projectConversation, mcpServerIds: ['mcp-1'], executionMode: 'auto_edit' },
        ]),
      ),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
        HttpResponse.json({
          ...streamingSnapshot,
          conversation: {
            ...streamingSnapshot.conversation,
            mcpServerIds: ['mcp-1'],
            executionMode: 'auto_edit',
          },
        }),
      ),
      http.get('/api/v1/runs/run-narrow-composer/events', ({ request }) =>
        sseSnapshot(streamingSnapshot, request.signal),
      ),
    ],
  })

  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()
  await expect.element(page.getByText('正在生成中…', { exact: true })).toBeVisible()

  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await userEvent.fill(input, 'a'.repeat(26_000))
  await expect
    .poll(() => document.querySelector('[data-slot="composer-char-counter"]')?.textContent)
    .toContain('26,000 / 32,000')

  const composer = document.querySelector<HTMLElement>('.composer')!
  const composerRect = composer.getBoundingClientRect()
  const stopBtn = page.getByRole('button', { name: '停止生成', exact: true }).element()
  const steerBtn = page.getByRole('button', { name: '插话发送', exact: true }).element()
  const permBtn = page.getByRole('button', { name: '选择会话执行权限', exact: true }).element()
  const permText = permBtn.querySelector<HTMLElement>('span')!

  expect(getComputedStyle(permText).display).toBe('none')
  expect(composer.scrollWidth).toBeLessThanOrEqual(composer.clientWidth + 1)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360)

  for (const control of [permBtn, stopBtn, steerBtn]) {
    const rect = control.getBoundingClientRect()
    expect(rect.width).toBeGreaterThanOrEqual(24)
    expect(rect.left).toBeGreaterThanOrEqual(composerRect.left)
    expect(rect.right).toBeLessThanOrEqual(composerRect.right + 1)
    expect(rect.bottom).toBeLessThanOrEqual(composerRect.bottom + 1)
  }

  // Chat-primary compact styling activates at <= 520px without inflating fine-pointer composer controls, while <= 680px height still overrides bottom padding.
  const messages = document.querySelector<HTMLElement>('.messages')!
  const composerWrap = document.querySelector<HTMLElement>('.composer-wrap')!
  await page.viewport(540, 844)
  await expect.poll(() => getComputedStyle(messages).paddingTop).toBe('20px')
  expect(getComputedStyle(composerWrap).paddingBottom).toBe('24px')
  expect(getComputedStyle(composer).getPropertyValue('--composer-control-size').trim()).toBe('28px')

  await page.viewport(520, 844)
  await expect.poll(() => getComputedStyle(messages).paddingTop).toBe('16px')
  expect(getComputedStyle(messages).paddingBottom).toBe('16px')
  expect(getComputedStyle(composerWrap).paddingBottom).toBe('20px')
  expect(getComputedStyle(composer).getPropertyValue('--composer-control-size').trim()).toBe('28px')

  await page.viewport(360, 460)
  await expect.poll(() => getComputedStyle(composerWrap).paddingBottom).toBe('12px')
})
