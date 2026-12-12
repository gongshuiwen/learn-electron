import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Conversation, ConversationSnapshot, Message, Run } from '@/api'
import { platform } from '@/platform'
import { makeMeta, renderApp } from './harness'

const timestamp = '2026-12-01T10:00:00.000Z'

const richConversation: Conversation = {
  id: 'conv-rich-output',
  title: '正文能力验证',
  createdAt: timestamp,
  updatedAt: timestamp,
  pinned: false,
}

function makeSnapshot(
  messages: Message[],
  run: Run | null = null,
  sequence = 1,
): ConversationSnapshot {
  return {
    conversation: richConversation,
    messages,
    run,
    sequence,
  }
}

test('renders KaTeX math, Mermaid diagram with fallback, and enhanced table/code controls', async () => {
  const copied: string[] = []
  const originalCopy = platform.copyText
  platform.copyText = (text: string) => {
    copied.push(text)
    return Promise.resolve()
  }

  const richMarkdown = [
    '价格在 $100 到 $200 之间，质能方程为 $E = mc^2$，二次公式如下：',
    '',
    '$$',
    'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
    '$$',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[输入] --> B[解析]',
    '  B --> C[渲染]',
    '```',
    '',
    '```mermaid',
    'gantt',
    '  title 不支持的语法降级验证',
    '  section A',
    '  任务 :a1, 2026-01-01, 2d',
    '```',
    '',
    '| 能力 | 状态 | 备注 |',
    '| --- | --- | --- |',
    '| 公式 | 已支持 | KaTeX |',
    '| 图表 | 已支持 | Mermaid |',
    '',
    '```ts',
    'export const ready = true',
    '```',
  ].join('\n')

  const snapshot = makeSnapshot([
    {
      id: 'u-1',
      role: 'user',
      content: '展示公式、流程图、表格与代码',
      createdAt: timestamp,
      status: 'complete',
    },
    {
      id: 'a-1',
      role: 'assistant',
      content: richMarkdown,
      createdAt: timestamp,
      status: 'complete',
    },
  ])

  try {
    await renderApp({
      viewport: { width: 1280, height: 800 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () => HttpResponse.json(makeMeta())),
        http.get('/api/v1/conversations', () => HttpResponse.json([richConversation])),
        http.get(`/api/v1/conversations/${richConversation.id}`, () => HttpResponse.json(snapshot)),
      ],
    })

    await page.getByRole('button', { name: '正文能力验证', exact: true }).click()
    const reply = page.getByRole('article', { name: '助手回复' })
    await expect.element(reply).toBeVisible()

    // 1. 数学公式正确渲染，且货币金额不被误伤
    await expect
      .poll(() => reply.element().querySelectorAll('.katex').length)
      .toBeGreaterThanOrEqual(2)
    await expect.poll(() => reply.element().querySelectorAll('.katex-display').length).toBe(1)
    expect(reply.element().textContent).toContain('$100 到 $200')

    // 2. Mermaid 正常图表以沙箱 <img> data URL 渲染，零外网 @import；不支持语法局部降级并保留源码
    const mermaidImg = reply.getByRole('img', { name: 'Mermaid 图表' })
    await expect.element(mermaidImg).toBeVisible()
    const imgSrc = mermaidImg.element().getAttribute('src') ?? ''
    expect(imgSrc.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(imgSrc)).not.toContain('fonts.googleapis.com')

    // 切换为源码再切回图表，并验证原生全屏 <dialog>
    await reply.getByRole('button', { name: '源码', exact: true }).click()
    await expect.element(reply.getByText(/A\[输入\] --> B\[解析\]/)).toBeVisible()
    await reply.getByRole('button', { name: '图表', exact: true }).click()
    await expect.element(mermaidImg).toBeVisible()

    await reply.getByRole('button', { name: '全屏查看图表', exact: true }).click()
    const diagramDialog = page.getByRole('dialog', { name: 'Mermaid 图表', exact: true })
    await expect.element(diagramDialog).toBeVisible()
    await expect.element(diagramDialog.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(diagramDialog).not.toBeInTheDocument()

    // 不支持的 Mermaid 图表类型触发局部降级并保留源码，不影响其他块
    await expect
      .element(reply.getByText('该 Mermaid 图表暂无法预览，已保留源码。', { exact: true }))
      .toBeVisible()
    await expect.element(reply.getByText(/title 不支持的语法降级验证/)).toBeVisible()

    // 3. 表格去除冗余顶栏，保留 scope="col"、右上角浮层复制 CSV 与全屏原生 <dialog>（标题展示行列维度）
    const headers = reply.element().querySelectorAll('table thead th')
    expect(headers.length).toBe(3)
    for (const th of headers) {
      expect(th.getAttribute('scope')).toBe('col')
    }

    await reply.getByRole('button', { name: '复制表格', exact: true }).click()
    await page.getByRole('menuitem', { name: '复制为 CSV', exact: true }).click()
    await expect.poll(() => copied.length).toBe(1)
    expect(copied[0]).toBe('能力,状态,备注\r\n公式,已支持,KaTeX\r\n图表,已支持,Mermaid')

    await reply.getByRole('button', { name: '全屏查看表格', exact: true }).click()
    const tableDialog = page.getByRole('dialog', { name: '表格详情（2 行 × 3 列）', exact: true })
    await expect.element(tableDialog).toBeVisible()
    await expect.element(tableDialog.getByRole('region', { name: '全屏表格' })).toBeVisible()
    await tableDialog.getByRole('button', { name: '退出全屏', exact: true }).click()
    await expect.element(tableDialog).not.toBeInTheDocument()

    // 4. 1–3 行短代码启用紧凑单层态，支持自动换行切换与下载按钮，且整条消息无意外水平溢出
    const shortCodeBlock = reply.element().querySelector('.code-block:not(.mermaid-block)')
    expect(shortCodeBlock?.getAttribute('data-compact')).toBe('true')
    const wrapToggle = reply.getByRole('button', { name: '自动换行', exact: true })
    await expect.element(wrapToggle).toHaveAttribute('aria-pressed', 'false')
    await wrapToggle.click()
    await expect
      .element(reply.getByRole('button', { name: '取消自动换行', exact: true }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(
      reply
        .element()
        .querySelector('.code-block:not(.mermaid-block) pre')
        ?.getAttribute('data-wrap'),
    ).toBe('true')
    await expect.element(reply.getByRole('button', { name: '下载代码', exact: true })).toBeVisible()
    const scrollHost = document.querySelector<HTMLElement>('[data-slot="messages-scroll"]')!
    expect(scrollHost.scrollWidth).toBeLessThanOrEqual(scrollHost.clientWidth + 1)
  } finally {
    platform.copyText = originalCopy
  }
})

test('pauses auto-follow on upward wheel during streaming and defers background scroll while dialog is open', async () => {
  const run: Run = {
    id: 'run-scroll-guard',
    conversationId: richConversation.id,
    status: 'running',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  const initialLines = Array.from({ length: 36 }, (_, i) => `流式防抢滚段落 ${i + 1}。`)
  const snapshot = makeSnapshot(
    [
      {
        id: 'u-1',
        role: 'user',
        content: '持续输出一段长内容',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: initialLines.join('\n\n'),
        createdAt: timestamp,
        status: 'streaming',
      },
    ],
    run,
    1,
  )

  const encoder = new TextEncoder()
  let pushEvent: ((payload: object) => void) | undefined

  await renderApp({
    viewport: { width: 1024, height: 640 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () => HttpResponse.json(makeMeta())),
      http.get('/api/v1/conversations', () => HttpResponse.json([richConversation])),
      http.get(`/api/v1/conversations/${richConversation.id}`, () => HttpResponse.json(snapshot)),
      http.get(`/api/v1/runs/${run.id}/events`, ({ request }) => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            pushEvent = (payload) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
            }
            pushEvent({
              apiVersion: 1,
              conversationId: richConversation.id,
              runId: run.id,
              sequence: 1,
              type: 'snapshot',
              snapshot,
            })
            request.signal.addEventListener(
              'abort',
              () => {
                try {
                  controller.close()
                } catch {
                  // Stream already closed.
                }
              },
              { once: true },
            )
          },
        })
        return new HttpResponse(stream, {
          headers: { 'Content-Type': 'text/event-stream' },
        })
      }),
    ],
  })

  await page.getByRole('button', { name: '正文能力验证', exact: true }).click()
  const reply = page.getByRole('article', { name: '助手回复' })
  await expect.element(reply.getByText('流式防抢滚段落 36。', { exact: true })).toBeVisible()

  const scroller = document.querySelector<HTMLElement>('[data-slot="messages-scroll"]')!
  await expect.poll(() => scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(200)
  await expect
    .poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)
    .toBeLessThanOrEqual(4)

  // 1. 打开设置弹窗期间，收到新流式增量时暂缓后台拉滚；关闭设置后自动补齐贴底
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect.element(page.getByRole('dialog', { name: '设置', exact: true })).toBeVisible()
  const beforeDeltaTop = scroller.scrollTop
  pushEvent?.({
    apiVersion: 1,
    conversationId: richConversation.id,
    runId: run.id,
    sequence: 2,
    type: 'message.delta',
    messageId: 'a-1',
    delta: '\n\n弹窗打开期间到达的新段落 37。\n\n弹窗打开期间到达的新段落 38。',
  })
  await expect
    .element(reply.getByText('弹窗打开期间到达的新段落 38。', { exact: true }))
    .toBeInTheDocument()
  expect(scroller.scrollTop).toBe(beforeDeltaTop)

  await page.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect
    .poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)
    .toBeLessThanOrEqual(4)

  // 2. 在最底部触发向上滚轮（即使只上滚 16px，小于 48px 阈值），立即暂停贴底，后续新增量不再抢滚
  scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true }))
  scroller.scrollTop = Math.max(0, scroller.scrollTop - 16)
  scroller.dispatchEvent(new Event('scroll'))
  const pausedTop = scroller.scrollTop
  const jumpButton = page.getByRole('button', { name: '回到底部', exact: true })
  await expect.element(jumpButton).toBeVisible()
  await expect.element(jumpButton).toHaveAttribute('data-streaming', 'true')
  await expect.element(jumpButton.getByText('新内容生成中', { exact: true })).toBeVisible()

  pushEvent?.({
    apiVersion: 1,
    conversationId: richConversation.id,
    runId: run.id,
    sequence: 3,
    type: 'message.delta',
    messageId: 'a-1',
    delta: '\n\n暂停跟随后的新段落 39。\n\n暂停跟随后的新段落 40。',
  })
  await expect
    .element(reply.getByText('暂停跟随后的新段落 40。', { exact: true }))
    .toBeInTheDocument()
  expect(Math.abs(scroller.scrollTop - pausedTop)).toBeLessThanOrEqual(2)

  // 点击回到底部后恢复贴底跟随
  await jumpButton.click()
  await expect.element(jumpButton).not.toBeInTheDocument()
  await expect
    .poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)
    .toBeLessThanOrEqual(4)
})

test('renders GFM callouts, task lists, aligned tables, copyable display math, diff blocks and stays overflow-free on narrow viewports', async () => {
  const copied: string[] = []
  const originalCopy = platform.copyText
  platform.copyText = (text: string) => {
    copied.push(text)
    return Promise.resolve()
  }

  const diffSource = ['@@ -1,2 +1,2 @@', '-oldValue()', '+newValue()', ' keepLine()'].join('\n')
  const longCodeSource = Array.from(
    { length: 42 },
    (_, i) => `export const line${i + 1} = ${i + 1}`,
  ).join('\n')

  const polishedMarkdown = [
    '## 排版验证',
    '',
    '### 细项对比',
    '',
    '#### 小节说明',
    '',
    '> [!TIP]',
    '> **渐进增强**：仅在支持引擎启用滚动渐隐。',
    '>',
    '> ```ts',
    '> export const veryLongUnbrokenCalloutIdentifier = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"',
    '> ```',
    '',
    '> 普通引用应保持原生语义。',
    '',
    '- [x] 已完成 `theme.css` 令牌复用',
    '',
    '- [ ] 补充窄屏回归验证',
    '',
    '| 指标 | 阶段 | 数值 | 增量 | 状态 |',
    '| :--- | :--- | ---: | ---: | :---: |',
    '| 帧耗时 | 打磨后 | 11.4 ms | -0.5 ms | 优秀 |',
    '',
    '参考 [`conversation.css`](https://example.com/css) 的排版参数[^1]。',
    '',
    '$$',
    '\\operatorname{Attention}(Q,K,V) = \\operatorname{softmax}(QK^\\top / \\sqrt{d_k})V',
    '$$',
    '',
    '```diff',
    diffSource,
    '```',
    '',
    '```ts',
    longCodeSource,
    '```',
    '',
    '超长无空格链接：https://api.ashore.internal.example/v1/workspaces/ashore-desktop/conversations/9a3c9930-b57d-45a9-8ca0-b46b3775df24/runs/stream?cursor=eyJ0cyI6MTc5NjcyNDYwMCwic2VxIjo0MDk2fQ',
    '',
    '[^1]: 脚注说明文本，回跳锚点留在当前页内。',
  ].join('\n')

  const snapshot = makeSnapshot([
    {
      id: 'u-polish',
      role: 'user',
      content: '验证打磨后的 Markdown 富块与窄屏稳定性',
      createdAt: timestamp,
      status: 'complete',
    },
    {
      id: 'a-polish',
      role: 'assistant',
      content: polishedMarkdown,
      createdAt: timestamp,
      status: 'complete',
    },
  ])

  try {
    await renderApp({
      viewport: { width: 1280, height: 800 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () => HttpResponse.json(makeMeta())),
        http.get('/api/v1/conversations', () => HttpResponse.json([richConversation])),
        http.get(`/api/v1/conversations/${richConversation.id}`, () => HttpResponse.json(snapshot)),
      ],
    })

    await page.getByRole('button', { name: '正文能力验证', exact: true }).click()

    const reply = page.getByRole('article', { name: '助手回复' })
    await expect.element(reply).toBeVisible()

    // 1. GFM Callout 与普通引用区分清晰，不残留原始 [!TIP] 标记
    const callout = reply.getByRole('note')
    await expect.element(callout).toBeVisible()
    expect(callout.element().textContent).toContain('提示')
    expect(callout.element().textContent).toContain('渐进增强')
    expect(callout.element().textContent).not.toContain('[!TIP]')
    expect(reply.element().querySelector('blockquote')?.textContent).toContain(
      '普通引用应保持原生语义',
    )

    // 2. 任务列表保留勾选状态，表格保留对齐标记，外链带 _blank，脚注保留页内锚点
    const taskList = reply.element().querySelector('ul.contains-task-list')
    expect(taskList).not.toBeNull()
    const checkboxes = taskList!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(checkboxes.length).toBe(2)
    expect(checkboxes[0]?.checked).toBe(true)
    expect(checkboxes[1]?.checked).toBe(false)

    const rightCell = reply.element().querySelector<HTMLElement>('tbody td[data-align="right"]')
    const centerCell = reply.element().querySelector<HTMLElement>('tbody td[data-align="center"]')
    expect(rightCell?.textContent?.trim()).toBe('11.4 ms')
    expect(centerCell?.textContent?.trim()).toBe('优秀')

    const codeLink = reply
      .element()
      .querySelector<HTMLAnchorElement>('a[href="https://example.com/css"]')
    expect(codeLink?.getAttribute('target')).toBe('_blank')
    expect(codeLink?.querySelector('code')).not.toBeNull()
    const footnoteRef = reply.element().querySelector<HTMLAnchorElement>('a[data-footnote-ref]')
    expect(footnoteRef).not.toBeNull()
    expect(footnoteRef?.getAttribute('target')).toBeNull()
    expect(reply.element().querySelector('section.footnotes')?.textContent).toContain(
      '脚注说明文本',
    )

    // 4. 块级公式支持悬停/聚焦复制原始 LaTeX
    const copyMathButton = reply.getByRole('button', { name: '复制公式', exact: true })
    await copyMathButton.click({ force: true })
    await expect.poll(() => copied.length).toBe(1)
    expect(copied[0]).toBe(
      '\\operatorname{Attention}(Q,K,V) = \\operatorname{softmax}(QK^\\top / \\sqrt{d_k})V',
    )

    // 5. Diff 块按行着色、复制无损且切换自动换行不引起顶栏按钮水平位移
    expect(reply.element().querySelectorAll('.code-diff-line[data-diff="added"]').length).toBe(1)
    expect(reply.element().querySelectorAll('.code-diff-line[data-diff="removed"]').length).toBe(1)
    const copyCodeButton = reply.getByRole('button', { name: '复制代码', exact: true })
    const diffCopyButton = copyCodeButton.nth(1)
    const beforeCopyRect = diffCopyButton.element().getBoundingClientRect()
    await reply.getByRole('button', { name: '自动换行', exact: true }).nth(1).click()
    const afterCopyRect = diffCopyButton.element().getBoundingClientRect()
    expect(Math.abs(afterCopyRect.left - beforeCopyRect.left)).toBeLessThanOrEqual(0.5)
    await diffCopyButton.click()
    await expect.poll(() => copied.length).toBe(2)
    expect(copied[1]?.trimEnd()).toBe(diffSource)

    // 5.5 超过 36 行的历史代码块默认折叠，支持一键展开/收起且复制无损
    const longPre = reply.element().querySelector<HTMLElement>('pre[data-collapsed="true"]')!
    const longCodeBlock = longPre.closest<HTMLElement>('.code-block')!
    expect(longCodeBlock.querySelector('[data-slot="code-header-meta"]')?.textContent?.trim()).toBe(
      '42 行',
    )
    const expandLongButton = reply.getByRole('button', { name: '展开全部 42 行', exact: true })
    await expect.element(expandLongButton).toBeVisible()
    await expect.element(expandLongButton).toHaveAttribute('aria-expanded', 'false')
    await copyCodeButton.nth(2).click()
    await expect.poll(() => copied.length).toBe(3)
    expect(copied[2]?.trimEnd()).toBe(longCodeSource)
    await expandLongButton.click()
    await expect
      .element(reply.getByRole('button', { name: '收起代码', exact: true }))
      .toHaveAttribute('aria-expanded', 'true')

    // 6. 380px 窄屏下超长无空格 URL 与宽内容均不撑破主滚动列
    await page.viewport(380, 760)
    const scrollHost = document.querySelector<HTMLElement>('[data-slot="messages-scroll"]')!
    await expect.poll(() => scrollHost.scrollWidth <= scrollHost.clientWidth + 1).toBe(true)
  } finally {
    platform.copyText = originalCopy
  }
})

test('restores each conversation reading position across switches, viewport resizes, and remembers following the bottom', async () => {
  const makeLongConversation = (id: string, title: string): ConversationSnapshot => {
    const body = Array.from({ length: 48 }, (_, index) => `${title}第 ${index + 1} 段。`).join(
      '\n\n',
    )
    const conv: Conversation = {
      id,
      title,
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
    }
    return {
      conversation: conv,
      sequence: 1,
      run: null,
      messages: [
        { id: `u-${id}`, role: 'user', content: title, createdAt: timestamp, status: 'complete' },
        {
          id: `a-${id}`,
          role: 'assistant',
          content: body,
          createdAt: timestamp,
          status: 'complete',
        },
      ],
    }
  }
  const first = makeLongConversation('conv-pos-a', '阅读位置甲')
  const second = makeLongConversation('conv-pos-b', '阅读位置乙')

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/conversations', () =>
        HttpResponse.json([first.conversation, second.conversation]),
      ),
      http.get('/api/v1/conversations/conv-pos-a', () => HttpResponse.json(first)),
      http.get('/api/v1/conversations/conv-pos-b', () => HttpResponse.json(second)),
    ],
  })

  const sidebar = page.getByRole('navigation', { name: '对话列表' })
  const jump = page.getByRole('button', { name: '回到底部', exact: true })
  const open = async (title: string) => {
    await sidebar.getByRole('button', { name: title, exact: true }).click()
    await expect.element(page.getByText(`${title}第 48 段。`, { exact: true })).toBeVisible()
  }

  await open('阅读位置甲')
  const scroller = () => document.querySelector<HTMLElement>('[data-slot="messages-scroll"]')!
  const bottomA = scroller().scrollHeight - scroller().clientHeight
  const midA = Math.floor(bottomA / 2)
  scroller().scrollTop = midA
  await expect.element(jump).toBeVisible()

  await open('阅读位置乙')
  scroller().scrollTop = 0
  await expect.element(jump).toBeVisible()

  // Temporarily growing the viewport clamps scrollTop, and shrinking restores the saved reading offset.
  await page.viewport(1280, 720 + bottomA - midA + 60)
  await open('阅读位置甲')
  await expect.element(jump).toBeVisible()
  expect(scroller().scrollTop).toBeLessThan(midA)
  await page.viewport(1280, 720)
  await expect.poll(() => Math.abs(scroller().scrollTop - midA)).toBeLessThanOrEqual(2)

  await open('阅读位置乙')
  await expect.poll(() => scroller().scrollTop).toBeLessThanOrEqual(2)
  await jump.click()
  await open('阅读位置甲')
  await open('阅读位置乙')
  await expect
    .poll(() => scroller().scrollHeight - scroller().clientHeight - scroller().scrollTop)
    .toBeLessThanOrEqual(1)
  await expect.element(jump).not.toBeInTheDocument()
})
