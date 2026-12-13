import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { getGetConversationQueryKey, type ConversationSnapshot, type ToolSteps } from '@/api'
import { reconnectSteps } from '../helpers/reconnect'
import { makeMeta, renderApp } from './harness'
import { worker } from './msw'

const createdAt = '2026-12-01T00:00:00.000Z'
const conversation = {
  id: 'review',
  title: '断线重连策略',
  createdAt,
  updatedAt: createdAt,
  pinned: false,
  agent: { projectId: 'project', workspaceName: 'sample' },
}

function snapshot(toolSteps: ToolSteps, sequence = 1): ConversationSnapshot {
  return {
    conversation,
    sequence,
    run: null,
    messages: [
      { id: 'user', role: 'user', content: '更新重连策略和说明', createdAt, status: 'complete' },
      {
        id: 'reply',
        role: 'assistant',
        content: '已更新。',
        createdAt,
        status: 'complete',
        toolSteps,
      },
    ],
  }
}

async function openConversation(
  steps: ToolSteps = reconnectSteps,
  viewport = { width: 1280, height: 820 },
  extraHandlers: NonNullable<Parameters<typeof renderApp>[0]>['handlers'] = [],
) {
  const view = await renderApp({
    viewport,
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({ capabilities: { tools: true, editFiles: true, runCommands: true } }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([conversation])),
      http.get('/api/v1/conversations/review', () => HttpResponse.json(snapshot(steps))),
      ...extraHandlers,
    ],
  })
  await page.getByRole('button', { name: conversation.title, exact: true }).click()
  return view.queryClient
}

const inspector = () => page.getByRole('complementary', { name: '工作台' })
const fullscreenDialog = () => page.getByRole('dialog', { name: /^宽幅审阅/ })
const button = (name: string) => page.getByRole('button', { name, exact: true })

test('navigates hunks, folds context on sticky bar, aligns words, persists wrap and syncs split scroll', async () => {
  const longLine = '  return online && ' + 'canRetry() && '.repeat(25) + '!stopped'
  const source = reconnectSteps[0]!
  await openConversation([
    {
      ...source,
      appliedDiff: source
        .appliedDiff!.replace('  return online && !stopped', longLine)
        .replace('-  return online', '-' + longLine.slice(0, -12)),
    },
    {
      tool: 'create_file',
      path: 'src/new-config.ts',
      status: 'completed',
      appliedDiff:
        '--- /dev/null\n+++ src/new-config.ts\n@@ -0,0 +1,2 @@\n+export const retries = 5\n+export const backoffMs = 500\n',
    },
    {
      tool: 'delete_file',
      path: 'src/old-config.ts',
      status: 'completed',
      appliedDiff:
        '--- src/old-config.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-export const legacyRetries = 2\n-export const legacyDelay = 100\n',
    },
  ])

  await page
    .getByRole('button', { name: /src\/reconnect\.ts/ })
    .last()
    .click()
  const region = inspector().getByRole('region', { name: '已应用补丁' })
  await expect.element(region).toBeVisible()
  const root = region.element()
  expect(root.querySelector('.tok-keyword')?.textContent).toBe('export')
  expect(root.querySelector('.diff-word')?.textContent).toBe('300')
  await expect.element(region.getByText(/14 行未包含在补丁中/)).toBeVisible()

  await button('折叠 2 行上下文').first().click()
  expect(root.querySelector('section .tok-keyword')?.textContent).toBe('return')
  const foldDivider = root.querySelector<HTMLButtonElement>('[data-slot="diff-folded-context"]')!
  expect(foldDivider).not.toBeNull()
  expect(foldDivider.textContent).toContain('已折叠 1 行上下文')
  // Clicking the inline folded divider expands the hidden context back cleanly.
  await page
    .getByRole('button', { name: /已折叠 1 行上下文/ })
    .first()
    .click()
  await expect.element(button('折叠 2 行上下文').first()).toBeVisible()

  await button('下一处变更').click()
  await expect.element(button('变更目录')).toHaveTextContent('2 / 2')

  // Layout toggle renders intuitive icons while keeping accessible names intact.
  expect(button('行内').element().querySelector('svg')).not.toBeNull()
  expect(button('并排').element().querySelector('svg')).not.toBeNull()

  await button('并排').click()
  expect(root.querySelectorAll('.project-diff-split-row')).toHaveLength(6)
  expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1)
  const row = root.querySelectorAll('.project-diff-split-row')[4]!
  expect(row.children[0]!.clientHeight).toBe(row.children[1]!.clientHeight)

  // Narrow sidebar split mode (< 500px) shows the wide fullscreen guide hint.
  await expect
    .element(
      inspector().element().querySelector<HTMLElement>('[data-slot="diff-narrow-split-hint"]'),
    )
    .toBeVisible()

  await button('自动换行').click()
  expect(localStorage.getItem('ashore.inspector-diff-wrap.v1')).toBe('false')
  const [before, after] = root.querySelectorAll<HTMLElement>(
    ':scope > section:last-child [data-slot="diff-column"]',
  )
  expect(after!.scrollWidth).toBeGreaterThan(after!.clientWidth)
  expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1)
  after!.scrollLeft = 80
  await expect.poll(() => before!.scrollLeft).toBe(80)

  await button('变更目录').click()
  await page.getByRole('menuitem', { name: /retryDelay/ }).click()
  await expect.element(button('变更目录')).toHaveTextContent('1 / 2')
  ;(root as HTMLElement).focus()
  await userEvent.keyboard('j')
  await expect.element(button('变更目录')).toHaveTextContent('2 / 2')
  await userEvent.keyboard('k')
  await expect.element(button('变更目录')).toHaveTextContent('1 / 2')

  // Stepping to pure-add and pure-remove files while split preference is active forces single-column,
  // hides the split toggle, uses a single line-number column, and restores split when returning to edit_file.
  await inspector().getByRole('button', { name: '下一个文件', exact: true }).click()
  await expect
    .element(inspector().getByRole('button', { name: '自动换行', exact: true }))
    .toHaveAttribute('aria-pressed', 'false')
  await expect
    .element(inspector().getByRole('button', { name: '并排', exact: true }))
    .not.toBeInTheDocument()
  const newSource = inspector().element().querySelector<HTMLElement>('.diff-source')!
  expect(newSource.dataset.pureAdd).toBe('true')
  expect(newSource.classList.contains('project-diff-split')).toBe(false)
  const newFileBar = inspector()
    .element()
    .querySelector<HTMLElement>('[data-slot="review-file-bar"]')
  expect(newFileBar?.textContent).toContain('已创建')
  expect(newFileBar?.textContent).toContain('+2')
  const newHunkBar = inspector().element().querySelector<HTMLElement>('[data-slot="diff-hunk-bar"]')
  expect(newHunkBar).not.toBeNull()
  expect(newHunkBar?.textContent).toContain('@@ -0,0 +1,2 @@')
  expect(newHunkBar?.textContent).not.toContain('new-config.ts')
  expect(newHunkBar?.textContent).not.toContain('新建内容')
  const firstNewLine = newSource.querySelector<HTMLElement>('.project-diff-line')!
  expect(
    Math.abs(firstNewLine.getBoundingClientRect().top - newHunkBar!.getBoundingClientRect().bottom),
  ).toBeLessThanOrEqual(1)
  await expect
    .element(inspector().getByRole('button', { name: '复制内容', exact: true }))
    .toBeVisible()
  expect(
    newSource.querySelectorAll('.project-diff-line:first-child .project-diff-number'),
  ).toHaveLength(1)
  expect(
    newSource.querySelector('.project-diff-line[data-change="+"] > span:last-child')?.textContent,
  ).toBe('export const retries = 5')

  await inspector().getByRole('button', { name: '下一个文件', exact: true }).click()
  await expect
    .element(inspector().getByRole('button', { name: '并排', exact: true }))
    .not.toBeInTheDocument()
  const removedSource = inspector().element().querySelector<HTMLElement>('.diff-source')!
  expect(removedSource.dataset.pureRemove).toBe('true')
  expect(removedSource.classList.contains('project-diff-split')).toBe(false)
  const removedFileBar = inspector()
    .element()
    .querySelector<HTMLElement>('[data-slot="review-file-bar"]')
  expect(removedFileBar?.textContent).toContain('已删除')
  expect(removedFileBar?.textContent).toContain('-2')
  const removedHunkBar = inspector()
    .element()
    .querySelector<HTMLElement>('[data-slot="diff-hunk-bar"]')
  expect(removedHunkBar).not.toBeNull()
  expect(removedHunkBar?.textContent).toContain('@@ -1,2 +0,0 @@')
  expect(removedHunkBar?.textContent).not.toContain('old-config.ts')
  expect(removedHunkBar?.textContent).not.toContain('已删内容')
  expect(
    removedSource.querySelectorAll('.project-diff-line:first-child .project-diff-number'),
  ).toHaveLength(1)
  expect(
    removedSource.querySelector('.project-diff-line[data-change="−"] > span:last-child')
      ?.textContent,
  ).toBe('export const legacyRetries = 2')

  // Returning to the edit_file restores the persisted split preference seamlessly.
  await inspector().getByRole('button', { name: '下一个文件', exact: true }).click()
  expect(localStorage.getItem('ashore.inspector-diff-layout.v1')).toBe('split')
  await expect
    .element(inspector().getByRole('button', { name: '并排', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  expect(inspector().element().querySelector('.project-diff-split')).not.toBeNull()
})

test('keeps the visible source line when switching a long hunk between layouts', async () => {
  const rows = Array.from({ length: 100 }, (_, i) =>
    i === 10 ? '-return old10\n+return new10' : ' return ' + i,
  )
  await openConversation([
    {
      tool: 'edit_file',
      path: 'many.ts',
      status: 'completed',
      appliedDiff: ['@@ -1,100 +1,100 @@', ...rows].join('\n'),
    },
  ])
  await page
    .getByRole('button', { name: /many\.ts/ })
    .last()
    .click()
  const region = inspector().getByRole('region', { name: '已应用补丁' })
  await expect.element(region).toBeVisible()
  const root = region.element()
  const offset = () =>
    root.querySelector('[data-diff-line="new54"]')!.getBoundingClientRect().top -
    root.getBoundingClientRect().top
  root.scrollTop = offset() + 2
  await button('并排').click()
  await expect.poll(() => Math.abs(offset() + 2)).toBeLessThan(2)
  await button('行内').click()
  await expect.poll(() => Math.abs(offset() + 2)).toBeLessThan(2)
})

test('renders Markdown fragments with table diff, GFM Callout, syntax-highlighted fence, inert resources and fallback', async () => {
  const doc = reconnectSteps[1]!
  await openConversation([
    {
      ...doc,
      appliedDiff:
        doc.appliedDiff! +
        '\n@@ -40,0 +41,3 @@\n+> [!IMPORTANT]\n+> 必须保留符号槽。\n+' +
        '\n@@ -44,0 +48,2 @@\n+```ts\n+retry()' +
        '\n@@ -65,0 +72 @@\n+![图](https://invalid.example/secret.png)' +
        '\n@@ -80,0 +88,3 @@\n+## 重试条件\n+\n+- 已连接',
    },
  ])
  await page
    .getByRole('button', { name: /docs\/connection\.md/ })
    .last()
    .click()
  const region = inspector().getByRole('region', { name: '已应用补丁' })
  await expect.element(region.getByRole('heading', { name: '退避时间' })).toBeVisible()
  const root = region.element()
  expect(root.querySelector('table del')?.textContent).toBe('3 次')
  expect(root.querySelector('table ins')?.textContent).toBe('5 次')
  expect(root.querySelector('table')?.textContent).toContain('3 次 → 5 次')
  expect(root.querySelector('.markdown-callout[data-tone="important"]')).not.toBeNull()
  expect(root.querySelector('.markdown-callout[data-tone="important"] ins')?.textContent).toContain(
    '必须保留符号槽。',
  )
  expect(root.querySelector('li ins')?.textContent).toBe('已连接')
  expect(root.querySelectorAll('.diff-source')).toHaveLength(2)

  await button('修改前').click()
  expect(root.querySelector('p code')?.textContent).toBe('retryDelay')
  expect(root.querySelector('table')?.textContent).not.toContain('5 次')
  await button('修改后').click()
  expect(root.querySelector('table')?.textContent).not.toContain('3 次')
  expect(root.querySelector('img')).toBeNull()
  await button('源码').click()
  expect(root.querySelector('table')).toBeNull()
  expect(root.querySelectorAll('.diff-source')).toHaveLength(6)
})

test('simplifies created Markdown version controls to Preview/Source while keeping fullscreen dual-pane', async () => {
  await openConversation([
    {
      tool: 'create_file',
      path: 'docs/new-guide.md',
      status: 'completed',
      appliedDiff: [
        '--- /dev/null',
        '+++ docs/new-guide.md',
        '@@ -0,0 +1,7 @@',
        '+## 新建指南',
        '+',
        '+包含 [文档链接](https://example.invalid/guide)。',
        '+',
        '+```ts',
        '+export const enabled = true',
        '+```',
      ].join('\n'),
    },
  ])
  await page
    .getByRole('button', { name: /docs\/new-guide\.md/ })
    .last()
    .click()

  // Single-side created Markdown simplifies version switcher to 预览 / 源码 and renders even with code fences & links.
  await expect
    .element(inspector().getByRole('button', { name: '预览', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  await expect
    .element(inspector().getByRole('button', { name: '对照', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(inspector().getByRole('button', { name: '修改前', exact: true }))
    .not.toBeInTheDocument()
  await expect.element(inspector().getByRole('heading', { name: '新建指南' })).toBeVisible()

  await inspector().getByRole('button', { name: '源码', exact: true }).click()
  await expect
    .element(inspector().getByRole('button', { name: '并排', exact: true }))
    .not.toBeInTheDocument()

  // Wide fullscreen still offers dual-pane (Source + Rendered Preview) without redundant before/after comparison toggles.
  await inspector().getByRole('button', { name: '宽幅审阅', exact: true }).click()
  const dialog = fullscreenDialog()
  await expect
    .element(dialog.element().querySelector<HTMLElement>('[data-slot="fullscreen-md-dual"]'))
    .toBeVisible()
  await expect.element(dialog.getByRole('group', { name: '右栏预览版本' })).not.toBeInTheDocument()
  await expect.element(dialog.getByRole('button', { name: '预览', exact: true })).toBeVisible()
})

test('opens universal fullscreen dialog for code split and Markdown dual-pane with LIFO Escape and draft preservation', async () => {
  await openConversation()
  const draft = page.getByRole('textbox', { name: '发送消息', exact: true })
  await userEvent.fill(draft, '保留这段草稿')

  await page
    .getByRole('button', { name: /src\/reconnect\.ts/ })
    .last()
    .click()
  const openBtn = inspector().getByRole('button', { name: '宽幅审阅', exact: true })
  await openBtn.click()

  const dialog = fullscreenDialog()
  await expect.element(dialog).toBeVisible()
  // Code file defaults to spacious split view inside fullscreen dialog, and J/K work immediately from dialog focus.
  await expect
    .element(dialog.getByRole('button', { name: '并排', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  await userEvent.keyboard('j')
  await expect
    .element(dialog.getByRole('button', { name: '变更目录', exact: true }))
    .toHaveTextContent('2 / 2')

  // Pressing ] steps directly to the Markdown file -> renders wide dual-pane with synced hunk directory.
  await userEvent.keyboard(']')
  await expect
    .element(dialog.element().querySelector<HTMLElement>('[data-slot="fullscreen-md-dual"]'))
    .toBeVisible()
  await expect.element(dialog.getByRole('region', { name: 'Markdown 源码差异' })).toBeVisible()
  await expect.element(dialog.getByRole('region', { name: 'Markdown 渲染预览' })).toBeVisible()
  await expect
    .element(dialog.getByRole('button', { name: '变更目录', exact: true }))
    .toHaveTextContent('1 / 2')
  await dialog.getByRole('button', { name: '下一处变更', exact: true }).click()
  await expect
    .element(dialog.getByRole('button', { name: '变更目录', exact: true }))
    .toHaveTextContent('2 / 2')

  // Opening dropdown inside dialog and pressing Escape closes ONLY the dropdown (LIFO).
  await dialog.getByRole('button', { name: '切换审阅项', exact: true }).click()
  await userEvent.keyboard('{Escape}')
  await expect.element(dialog).toBeVisible()

  // Shrinking viewport below 760px degrades dual-pane cleanly to single-column reader without horizontal overflow.
  await page.viewport(620, 820)
  await expect
    .element(dialog.element().querySelector<HTMLElement>('[data-slot="fullscreen-md-dual"]'))
    .not.toBeInTheDocument()
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth + 1)

  // Next Escape closes fullscreen dialog and preserves draft text.
  await userEvent.keyboard('{Escape}')
  await expect.element(dialog).not.toBeInTheDocument()
  await expect.element(draft).toHaveValue('保留这段草稿')
})

test('supports pending file approval in fullscreen dialog and hands focus cleanly when a command approval interrupts', async () => {
  const decisions: unknown[] = []
  const pendingSteps: ToolSteps = [
    {
      tool: 'create_file',
      path: 'docs/nested/pending.md',
      status: 'waiting_approval',
      createDirs: ['docs/nested'],
      approval: {
        id: '00000000-0000-4000-8000-000000000003',
        diff: '--- /dev/null\n+++ docs/nested/pending.md\n@@ -0,0 +1 @@\n+after\n',
      },
    },
  ]
  const client = await openConversation(pendingSteps, { width: 1280, height: 820 }, [
    http.post('/api/v1/runs/review-run/approval', async ({ request }) => {
      decisions.push(await request.json())
      return new HttpResponse(null, { status: 204 })
    }),
  ])

  // Make snapshot active with running status so decideApproval is enabled.
  const activeSnap = snapshot(pendingSteps, 2)
  activeSnap.run = {
    id: 'review-run',
    conversationId: conversation.id,
    status: 'running',
    createdAt,
    updatedAt: createdAt,
  }
  worker.use(
    http.get('/api/v1/runs/review-run/events', ({ request }) => {
      const frame = {
        apiVersion: 1,
        conversationId: conversation.id,
        runId: 'review-run',
        type: 'snapshot',
        sequence: 2,
        snapshot: activeSnap,
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`))
          request.signal.addEventListener('abort', () => controller.close(), { once: true })
        },
      })
      return new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } })
    }),
  )
  client.setQueryData(getGetConversationQueryKey(conversation.id), activeSnap)

  // Pending Markdown opens in source mode by default, and can open in fullscreen dialog with approve controls.
  await expect
    .element(inspector().getByRole('button', { name: '源码', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  await inspector().getByRole('button', { name: '宽幅审阅', exact: true }).click()
  const dialog = fullscreenDialog()
  await expect.element(dialog).toBeVisible()
  await expect
    .element(dialog.getByRole('button', { name: '源码', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  await expect.element(dialog.getByText(/将新建目录：/)).toBeVisible()
  await expect
    .element(dialog.getByRole('button', { name: '批准并创建', exact: true }))
    .toBeEnabled()

  // A new non-diff command approval automatically closes fullscreen dialog and hands focus to inspector topbar trigger.
  const cmdSnap = snapshot(
    [
      ...pendingSteps.map((s) => ({ ...s, status: 'completed' as const })),
      {
        tool: 'run_command',
        path: '.',
        status: 'waiting_approval',
        approval: {
          id: '00000000-0000-4000-8000-000000000004',
          program: 'pnpm',
          args: ['test'],
        },
      },
    ],
    3,
  )
  cmdSnap.run = activeSnap.run
  client.setQueryData(getGetConversationQueryKey(conversation.id), cmdSnap)

  await expect.element(dialog).not.toBeInTheDocument()
  await expect
    .element(inspector().getByRole('heading', { name: '审批命令执行', exact: true }))
    .toBeVisible()
  await expect
    .element(inspector().getByRole('button', { name: '切换运行项', exact: true }))
    .toHaveFocus()
  expect(decisions).toHaveLength(0)
})
