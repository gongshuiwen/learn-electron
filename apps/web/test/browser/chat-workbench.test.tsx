import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type {
  ApprovalRequest,
  Conversation,
  ConversationSnapshot,
  ExecutionMode,
  Message,
  Run,
} from '@/api'
import { platform } from '@/platform'
import { makeMeta, renderApp } from './harness'

const timestamp = '2026-12-01T10:00:00.000Z'

const projectConversation: Conversation = {
  id: 'conv-workbench',
  title: '会话工作台回归',
  createdAt: timestamp,
  updatedAt: timestamp,
  pinned: false,
  agent: { projectId: 'proj-1', workspaceName: 'ashore' },
}

const sampleDiff = [
  '--- src/chat.ts',
  '+++ src/chat.ts',
  '@@ -1,3 +1,4 @@',
  ' export function mode() {',
  '-  return "old"',
  '+  return "proposal-a"',
  '+  // unified editorial stream',
  ' }',
].join('\n')

function sseSnapshot(snapshot: ConversationSnapshot, signal?: AbortSignal) {
  const payload = {
    apiVersion: 1,
    conversationId: snapshot.conversation.id,
    runId: snapshot.run?.id ?? 'run-none',
    sequence: snapshot.sequence,
    type: 'snapshot',
    snapshot,
  }
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(`id: ${snapshot.sequence}\ndata: ${JSON.stringify(payload)}\n\n`),
      )
      const close = () => {
        try {
          controller.close()
        } catch {
          // Stream already closed.
        }
      }
      if (signal?.aborted) close()
      else signal?.addEventListener('abort', close, { once: true })
    },
  })
  return new HttpResponse(stream, {
    headers: { 'Content-Type': 'text/event-stream' },
  })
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

test('renders right-aligned user bubbles, grouped reads, and interactive desktop artifact inspector', async () => {
  const snapshot = makeWorkbenchSnapshot({
    sequence: 4,
    run: {
      id: 'run-2',
      conversationId: projectConversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '先跑一下测试，再改一下模式配置',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '已完成排查并执行了测试。',
        thinking: '先查找源码并运行测试',
        createdAt: timestamp,
        status: 'complete',
        toolSteps: [
          { tool: 'list_files', path: 'src', status: 'completed', durationMs: 12 },
          {
            tool: 'find_files',
            path: '.',
            input: { pattern: '*.ts' },
            status: 'completed',
            summary: '3 项',
            durationMs: 20,
          },
          {
            tool: 'read_file',
            path: 'src/missing.ts',
            input: { startLine: 1, lineCount: 60 },
            status: 'failed',
            summary: '文件不存在',
            durationMs: 8,
          },
          {
            tool: 'run_command',
            path: '.',
            status: 'completed',
            summary: '退出码 0',
            durationMs: 1420,
            command: { program: 'pnpm', args: ['test', '--run'], via: 'node_shim' },
            output: 'PASS src/chat.test.ts\n12 passed',
          },
          {
            tool: 'edit_file',
            path: 'src/old.ts',
            status: 'superseded',
          },
        ],
        process: [
          { kind: 'thinking', id: 't-1', text: '先查找源码并运行测试', durationMs: 3200 },
          { kind: 'note', id: 'n-1', text: '先检查目录结构并运行回归测试。' },
          { kind: 'tool', stepIndex: 0 },
          { kind: 'tool', stepIndex: 1 },
          { kind: 'tool', stepIndex: 2 },
          { kind: 'tool', stepIndex: 3 },
          { kind: 'tool', stepIndex: 4 },
        ],
      },
      {
        id: 'u-2',
        role: 'user',
        content: '改成 Proposal A 并补注释',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-2',
        role: 'assistant',
        content: '',
        createdAt: timestamp,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'create_file',
            path: 'src/nested/chat.ts',
            status: 'waiting_approval',
            diffTruncated: true,
            createDirs: ['src/nested'],
            approval: {
              id: '00000000-0000-4000-8000-000000000011',
              diff: sampleDiff,
            },
          },
        ],
      },
    ],
  })

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({ capabilities: { tools: true, editFiles: true, runCommands: true } }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
        HttpResponse.json(snapshot),
      ),
      http.get('/api/v1/runs/run-2/events', ({ request }) => sseSnapshot(snapshot, request.signal)),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // Right-aligned user bubbles omit ticket labels while keeping #turn-N anchors for inspector locate.
  const userMessages = page.getByRole('article', { name: '你的消息' })
  await expect
    .element(userMessages.first().getByText('先跑一下测试，再改一下模式配置'))
    .toBeVisible()
  await expect
    .element(userMessages.first().getByText('第 1 轮', { exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(userMessages.nth(1).getByText('第 2 轮', { exact: true }))
    .not.toBeInTheDocument()
  expect(document.getElementById('turn-1')).not.toBeNull()
  expect(document.getElementById('turn-2')).not.toBeNull()

  // Completed turn with only passed commands and superseded edits collapses into a quiet receipt without duplicating command rows below the reply.
  const firstReply = page.getByRole('article', { name: '助手回复' }).first()
  const receiptButton = firstReply.getByRole('button', {
    name: /过程.*思考 · 查阅 3 处（1 项失败）/,
  })
  await expect.element(receiptButton).toBeVisible()
  await expect.element(receiptButton).toHaveAttribute('aria-expanded', 'false')
  await expect.element(receiptButton).toHaveAttribute('data-tone', 'neutral')
  expect(firstReply.element().querySelector('.dlv-wrap')).toBeNull()
  await expect
    .element(firstReply.getByText('先检查目录结构并运行回归测试。', { exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(firstReply.getByText('src/missing.ts', { exact: true }))
    .not.toBeInTheDocument()

  // Inspector auto-opens for the pending approval, aligns its 40px topbar flush with the sidebar panel header below the unified 40px global topbar, and shows grouped artifact nav + diff controls.
  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  const dock = page.getByRole('region', { name: '待审批停靠条' })
  await expect.element(inspector).toBeVisible()
  const navTrigger = inspector.getByRole('button', { name: '切换审阅项', exact: true })
  await expect.element(navTrigger.getByText('chat.ts', { exact: true })).toBeVisible()
  await expect.element(navTrigger.getByText('#2', { exact: true })).toBeVisible()
  await expect
    .element(inspector.element().querySelector<HTMLElement>('[data-slot="inspector-nav-counter"]'))
    .toHaveTextContent('1/3')
  const globalTopBarRect = document
    .querySelector<HTMLElement>('[data-slot="app-topbar"]')!
    .getBoundingClientRect()
  const sidebarHeaderRect = document
    .querySelector<HTMLElement>('.sidebar-header')!
    .getBoundingClientRect()
  const inspectorTopBarRect = inspector
    .element()
    .querySelector<HTMLElement>('[data-slot="inspector-topbar"]')!
    .getBoundingClientRect()
  expect(globalTopBarRect.height).toBe(40)
  expect(sidebarHeaderRect.height).toBe(40)
  expect(inspectorTopBarRect.height).toBe(40)
  expect(inspectorTopBarRect.top).toBe(sidebarHeaderRect.top)
  // Quiet dock avoids duplicate approve/reject controls and amber border noise while the inspector focuses the pending approval.
  await expect.element(dock).toHaveAttribute('data-tone', 'quiet')
  await expect
    .element(dock.getByRole('button', { name: '批准并创建', exact: true }))
    .not.toBeInTheDocument()
  const patchRegion = inspector.getByRole('region', { name: '补丁预览' })
  await expect.element(patchRegion.getByRole('heading', { name: '审批创建文件' })).toBeVisible()
  await expect.element(patchRegion.getByText(/将新建目录：/)).toBeVisible()
  await expect.element(patchRegion.getByText(/补丁内容超过 16 KiB/)).toBeVisible()
  await expect.element(patchRegion.getByText('return "proposal-a"')).toBeVisible()

  // Switch between unified and split diff layout.
  await inspector.getByRole('button', { name: '并排', exact: true }).click()
  await expect
    .element(inspector.getByRole('button', { name: '并排', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  expect(localStorage.getItem('ashore.inspector-diff-layout.v1')).toBe('split')
  await expect.poll(() => inspector.element().querySelector('.project-diff-split')).not.toBeNull()

  // Switching to earlier artifacts via grouped dropdown & stepper upgrades the dock to warning tone with quick approval actions.
  await navTrigger.click()
  await page.getByRole('menuitemradio', { name: /pnpm.*#1/ }).click()
  await expect.element(navTrigger.getByText(/pnpm/)).toBeVisible()
  await expect.element(navTrigger.getByText('#1', { exact: true })).toBeVisible()
  // Stepper reverses cleanly between adjacent session entries without reshuffling across turns.
  await inspector.getByRole('button', { name: '上一个审阅项', exact: true }).click()
  await expect.element(navTrigger.getByText('old.ts', { exact: true })).toBeVisible()
  await inspector.getByRole('button', { name: '下一个审阅项', exact: true }).click()
  await expect.element(navTrigger.getByText(/pnpm/)).toBeVisible()
  // Once viewing another tab, the dock upgrades to warning tone with quick review/approval actions for the pending step.
  await expect.element(dock).toHaveAttribute('data-tone', 'warning')
  await expect.element(dock.getByRole('button', { name: '审阅补丁', exact: true })).toBeVisible()
  await expect.element(dock.getByRole('button', { name: '批准并创建', exact: true })).toBeVisible()
  const commandRegion = inspector.getByRole('region', { name: '命令记录' })
  await expect.element(commandRegion.getByLabelText('程序')).toHaveTextContent('pnpm')
  await expect.element(commandRegion.getByText(/本机 Node 入口直接执行/)).toBeVisible()
  await expect
    .element(
      commandRegion.getByRole('region', { name: '命令输出' }).getByText(/PASS src\/chat\.test\.ts/),
    )
    .toBeVisible()

  // Expanding the quiet receipt reveals interleaved narration note, single-line grouped reads, and all artifact chips.
  await receiptButton.click()
  await expect.element(receiptButton).toHaveAttribute('aria-expanded', 'true')
  await expect
    .element(firstReply.getByText('先检查目录结构并运行回归测试。', { exact: true }))
    .toBeVisible()
  const readGroupButton = firstReply.getByRole('button', { name: /已查阅 3 处上下文/ })
  await expect.element(readGroupButton).toBeVisible()
  await expect.element(firstReply.getByText('1 项失败', { exact: true })).toBeVisible()
  await expect
    .element(firstReply.getByText('src/missing.ts', { exact: true }))
    .not.toBeInTheDocument()
  await readGroupButton.click()
  await expect.element(readGroupButton).toHaveAttribute('aria-expanded', 'true')
  const readRows = Array.from(
    firstReply
      .element()
      .querySelectorAll<HTMLLIElement>(
        '[data-slot="process-read-list"] > [data-slot="process-read-row"]',
      ),
  )
  expect(readRows).toHaveLength(3)
  expect(readRows[0]?.textContent).toContain('src/missing.ts')
  expect(readRows[0]?.textContent).toContain('文件不存在')
  expect(readRows[1]?.getAttribute('data-section-start')).toBe('true')
  const timelineList = firstReply.getByRole('list', { name: '工具步骤' })
  await expect.element(timelineList.getByText('pnpm test --run', { exact: true })).toBeVisible()
  await expect.element(timelineList.getByText('已取代', { exact: true })).toBeVisible()

  // Resize inspector via keyboard on the separator and toggle collapse/reopen.
  const resizer = page.getByRole('separator', { name: '调整审阅台宽度' })
  await expect.element(resizer).toHaveAttribute('aria-valuenow', '42')
  ;(resizer.element() as HTMLElement).focus()
  await userEvent.keyboard('{ArrowLeft}')
  await expect.element(resizer).toHaveAttribute('aria-valuenow', '45')
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe('45')

  // Keep the selected command instead of falling back to the pending patch on remount.
  const drawer = page.getByRole('dialog', { name: '随行审阅台' })
  await page.viewport(1024, 800)
  await expect.element(drawer.getByRole('region', { name: '命令记录' })).toBeVisible()
  await expect.element(inspector).not.toBeInTheDocument()
  await page.viewport(1280, 800)
  await expect.element(commandRegion).toBeVisible()
  await expect.element(resizer).toHaveAttribute('aria-valuenow', '45')
  await expect.element(drawer).not.toBeInTheDocument()
  await expect.element(resizer).toHaveFocus()

  await inspector.getByRole('button', { name: '收起审阅台', exact: true }).click()
  await expect.element(inspector).not.toBeInTheDocument()
  await page.viewport(800, 800)
  await expect.element(page.getByRole('button', { name: '展开侧栏', exact: true })).toBeVisible()
  await expect.element(drawer).not.toBeInTheDocument()
  await page.viewport(1280, 800)
  await expect.element(page.getByRole('button', { name: '收起侧栏', exact: true })).toBeVisible()
  await expect.element(inspector).not.toBeInTheDocument()
  await expect.element(dock.getByRole('button', { name: '审阅补丁', exact: true })).toBeVisible()
  const headerToggle = page.getByRole('button', { name: '展开随行审阅台', exact: true })
  await expect.element(headerToggle).toHaveAttribute('data-count', '3')
  await expect
    .element(
      headerToggle.element().querySelector<HTMLElement>('[data-slot="inspector-pending-dot"]'),
    )
    .toBeInTheDocument()
  await headerToggle.click()
  await expect.element(inspector).toBeVisible()
})

test('merges repeated file edits and command retries in post-reply ledger with inspector revision switching', async () => {
  const firstDiff = [
    '--- src/chat.ts',
    '+++ src/chat.ts',
    '@@ -1,2 +1,2 @@',
    '-return "v0"',
    '+return "v1"',
  ].join('\n')
  const secondDiff = [
    '--- src/chat.ts',
    '+++ src/chat.ts',
    '@@ -1,2 +1,3 @@',
    '-return "v1"',
    '+return "v2"',
    '+// refined',
  ].join('\n')
  const snapshot = makeWorkbenchSnapshot({
    sequence: 2,
    run: null,
    messages: [
      {
        id: 'u-rev',
        role: 'user',
        content: '重构并验证测试',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-rev',
        role: 'assistant',
        content: '已分两次调整 `src/chat.ts` 并重试通过测试。',
        createdAt: timestamp,
        status: 'complete',
        toolSteps: [
          { tool: 'edit_file', path: 'src/chat.ts', status: 'completed', appliedDiff: firstDiff },
          {
            tool: 'run_command',
            path: '.',
            status: 'failed',
            summary: '退出码 1',
            command: { program: 'pnpm', args: ['test'] },
            output: 'FAIL: v1 broke assertion',
          },
          { tool: 'edit_file', path: 'src/chat.ts', status: 'completed', appliedDiff: secondDiff },
          {
            tool: 'run_command',
            path: '.',
            status: 'completed',
            summary: '退出码 0',
            command: { program: 'pnpm', args: ['test'] },
            output: 'PASS: v2 all green',
          },
        ],
      },
    ],
  })

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({ capabilities: { tools: true, editFiles: true, runCommands: true } }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
        HttpResponse.json(snapshot),
      ),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // Passed retried command stays in ProcessRail/Inspector; post-reply deliverables auto-degrade to the single merged file bar.
  const fileRegion = page.getByRole('region', { name: '文件修改' })
  await expect.element(fileRegion).toBeVisible()
  expect(document.querySelector('.dlv-head')).toBeNull()

  // Clicking the merged file bar opens the latest (2nd) revision and exposes the same-target revision switcher.
  const fileRow = fileRegion.getByRole('button', { name: /src\/chat\.ts/ })
  await expect.element(fileRow.getByText('×2', { exact: true })).toBeVisible()
  await fileRow.click()

  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  await expect.element(inspector).toBeVisible()
  await expect.element(inspector.getByText('return "v2"')).toBeVisible()

  const revGroup = inspector.getByRole('group', { name: '本轮同项记录' })
  const firstRevBtn = revGroup.getByRole('button', { name: '第 1 次', exact: true })
  const secondRevBtn = revGroup.getByRole('button', { name: '第 2 次', exact: true })
  await expect.element(secondRevBtn).toHaveAttribute('aria-pressed', 'true')
  await firstRevBtn.click()
  await expect.element(firstRevBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(inspector.getByText('return "v1"')).toBeVisible()
  // Merged file bar stays selected while viewing any revision of that file.
  await expect.element(fileRow).toHaveAttribute('aria-pressed', 'true')

  // Opening the retried passing command entry in the inspector grouped menu still exposes the prior failure revision switcher.
  await inspector.getByRole('button', { name: '切换审阅项', exact: true }).click()
  await page.getByRole('menuitemradio', { name: /pnpm test/ }).click()
  await expect.element(inspector.getByText(/PASS: v2 all green/)).toBeVisible()
  const failedAttemptBtn = revGroup.getByRole('button', { name: '第 1 次（失败）', exact: true })
  await failedAttemptBtn.click()
  await expect.element(inspector.getByText(/FAIL: v1 broke assertion/)).toBeVisible()
})

async function renderAppliedPatch(width: number) {
  const snapshot = makeWorkbenchSnapshot({
    sequence: 2,
    run: null,
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '查看已应用的补丁',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '已修改完成。',
        createdAt: timestamp,
        status: 'complete',
        toolSteps: [
          {
            tool: 'edit_file',
            path: 'src/chat.ts',
            status: 'completed',
            appliedDiff: sampleDiff,
          },
        ],
      },
    ],
  })

  await renderApp({
    viewport: { width, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true } })),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
        HttpResponse.json(snapshot),
      ),
    ],
  })
}

test('degrades artifact inspector to a right overlay drawer on narrow viewports', async () => {
  await renderAppliedPatch(720)
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // Narrow viewport keeps the same 40px global topbar height as desktop, and degrades inspector to a right overlay drawer.
  expect(
    document.querySelector<HTMLElement>('[data-slot="app-topbar"]')!.getBoundingClientRect().height,
  ).toBe(40)
  await expect.element(page.getByRole('dialog', { name: '随行审阅台' })).not.toBeInTheDocument()
  const receipt = page.getByRole('button', { name: /^过程/ })
  await expect.element(receipt).toHaveAttribute('aria-expanded', 'false')
  await receipt.click()
  await page
    .getByRole('list', { name: '工具步骤' })
    .getByRole('button', { name: /src\/chat\.ts/ })
    .click()

  const drawer = page.getByRole('dialog', { name: '随行审阅台' })
  await expect.element(drawer).toBeVisible()
  await expect.element(drawer.getByRole('region', { name: '已应用补丁' })).toBeVisible()

  // Inspector overlay drawer honors --chrome-top: 0px on Web, 40px in desktop window chrome, 0px in fullscreen.
  const appShell = document.querySelector<HTMLElement>('.app-shell')!
  expect(Math.round(drawer.element().getBoundingClientRect().top)).toBe(0)
  appShell.dataset.windowChrome = 'overlay'
  expect(Math.round(drawer.element().getBoundingClientRect().top)).toBe(40)
  appShell.dataset.windowFullscreen = 'true'
  expect(Math.round(drawer.element().getBoundingClientRect().top)).toBe(0)
  delete appShell.dataset.windowChrome
  delete appShell.dataset.windowFullscreen

  await drawer.getByRole('button', { name: '收起审阅台', exact: true }).click()
  await expect.element(drawer).not.toBeInTheDocument()

  // Narrow conversation header anchors a steady top-left compose button without opening the drawer.
  const quickNew = page.getByRole('button', { name: '新建对话', exact: true })
  await expect.element(quickNew).toBeVisible()
  await quickNew.click()
  await expect.element(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  await expect.element(quickNew).toHaveAttribute('data-active', 'true')
  await expect.element(page.getByRole('textbox', { name: '发送消息', exact: true })).toHaveFocus()
})

test('keeps the sidebar and inspector docked at the default desktop size', async () => {
  await renderAppliedPatch(1200)
  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()
  await page.getByRole('button', { name: '展开随行审阅台', exact: true }).click()

  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  await expect.element(inspector).toBeVisible()
  await expect.element(page.getByRole('complementary', { name: '会话侧栏' })).toBeVisible()
  const primary = document.querySelector<HTMLElement>('[data-slot="chat-primary"]')!
  expect(primary.getBoundingClientRect().width).toBeGreaterThanOrEqual(420)
  expect(inspector.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
})

test('degrades inspector by workbench width without auto-collapsing the user sidebar', async () => {
  await renderAppliedPatch(1024)
  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // With the sidebar open, the remaining space fits the reading column and an overlay.
  const composer = document.querySelector<HTMLElement>('.composer')!
  const readingWidth = composer.getBoundingClientRect().width
  const settledPill = page.getByRole('button', { name: /chat\.ts/ })
  await settledPill.click()
  const drawer = page.getByRole('dialog', { name: '随行审阅台' })
  await expect.element(drawer).toBeVisible()
  expect(composer.getBoundingClientRect().width).toBe(readingWidth)
  const sidebarFrame = document.querySelector<HTMLElement>('.desktop-sidebar-frame')!
  expect(sidebarFrame.hasAttribute('data-collapsed')).toBe(false)
  expect(sidebarFrame.getBoundingClientRect().width).toBeGreaterThan(200)

  // Collapsing the sidebar manually leaves enough room for the split.
  await drawer.getByRole('button', { name: '收起审阅台', exact: true }).click()
  await expect
    .element(page.getByRole('navigation', { name: '对话列表', exact: true }))
    .toBeVisible()
  await page.getByRole('button', { name: '收起侧栏', exact: true }).click()
  await settledPill.click()
  const split = page.getByRole('complementary', { name: '随行审阅台' })
  await expect.element(split).toBeVisible()
  await expect.element(drawer).not.toBeInTheDocument()

  // Moving the left rail into a drawer must not make the right pane dock again.
  await page.viewport(800, 800)
  await expect.element(drawer.getByRole('region', { name: '已应用补丁' })).toBeVisible()
  await expect.element(split).not.toBeInTheDocument()
  await page.viewport(1024, 800)
  await expect.element(split).toBeVisible()
  expect(localStorage.getItem('ashore.sidebar-collapsed')).toBe('1')
})

async function renderPendingApproval(beforeSnapshot?: Promise<void>) {
  const snapshot = makeWorkbenchSnapshot({
    sequence: 2,
    run: {
      id: 'run-layout',
      conversationId: projectConversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '调整工作台分栏宽度',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '已准备好补丁，请确认。',
        createdAt: timestamp,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'edit_file',
            path: 'src/features/chat/components/ConversationWithAnUnusuallyLongFilename.tsx',
            status: 'waiting_approval',
            approval: {
              id: '00000000-0000-4000-8000-000000000021',
              diff: sampleDiff,
            },
          },
        ],
      },
    ],
  })

  await renderApp({
    viewport: { width: 1120, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true } })),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, async () => {
        await beforeSnapshot
        return HttpResponse.json(snapshot)
      }),
      http.get('/api/v1/runs/run-layout/events', ({ request }) =>
        sseSnapshot(snapshot, request.signal),
      ),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()
}

test('a pending approval replaces open navigation without reopening it after dismissal', async () => {
  const gate = Promise.withResolvers<void>()
  await renderPendingApproval(gate.promise)
  await page.viewport(800, 800)
  const navigation = page.getByRole('dialog', { name: '会话导航' })
  const inspector = page.getByRole('dialog', { name: '随行审阅台' })
  try {
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await expect.element(navigation).toBeVisible()
  } finally {
    gate.resolve()
  }
  await expect.element(inspector).toBeVisible()
  await expect.element(navigation).not.toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  await expect.element(inspector).not.toBeInTheDocument()
  await expect.element(navigation).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: '展开侧栏', exact: true })).toHaveFocus()
})

test('dragging either separator uses the same limits when moving from split to drawer', async () => {
  await renderPendingApproval()
  const inspector = page.getByRole('separator', { name: '调整审阅台宽度' })
  const sidebar = page.getByRole('separator', { name: '侧栏宽度', exact: true })
  await expect.element(inspector).toBeVisible()
  const primary = document.querySelector<HTMLElement>('[data-slot="chat-primary"]')!
  const inspectorMax = inspector.element().ariaValueMax!
  const sidebarMax = sidebar.element().ariaValueMax!
  await userEvent.dragAndDrop(inspector, primary)
  await expect.element(inspector).toHaveAttribute('aria-valuenow', inspectorMax)
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe(inspectorMax)
  await userEvent.dragAndDrop(sidebar, primary)
  const drawer = page.getByRole('dialog', { name: '随行审阅台' })
  await expect.element(drawer).toBeVisible()
  await expect.element(inspector).not.toBeInTheDocument()
  expect(localStorage.getItem('ashore.sidebar-width')).toBe(sidebarMax)
  await page.viewport(1280, 800)
  await expect.element(sidebar).toHaveAttribute('aria-valuenow', sidebarMax)
  await expect.element(inspector).toHaveAttribute('aria-valuenow', inspectorMax)
})

test('clamps split inspector width to preserve primary reading width and applies chat-primary container queries', async () => {
  await renderPendingApproval()
  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  await expect.element(inspector).toBeVisible()

  const handle = page.getByRole('separator', { name: '调整审阅台宽度' }).element() as HTMLElement
  const constrainedMax = handle.ariaValueMax!
  // The reading column is compact even on a desktop viewport with both panels open.
  const chatPrimary = document.querySelector<HTMLElement>('[data-slot="chat-primary"]')!
  const messages = document.querySelector<HTMLElement>('.messages')!
  const composerWrap = document.querySelector<HTMLElement>('.composer-wrap')!
  const composer = document.querySelector<HTMLElement>('.composer')!
  const composerBody = document.querySelector<HTMLElement>('.composer > .composer-body')!

  await expect.poll(() => getComputedStyle(messages).paddingLeft).toBe('16px')
  expect(getComputedStyle(composerWrap).paddingLeft).toBe('16px')
  expect(getComputedStyle(composer).paddingTop).toBe('0px')
  expect(getComputedStyle(composerBody).paddingLeft).toBe('10px')

  // Collapsing the sidebar gives the reading column and the inspector more space.
  await page.getByRole('button', { name: '收起侧栏', exact: true }).click()
  const inset = Number.parseFloat(getComputedStyle(messages).paddingLeft)
  expect(inset).toBeGreaterThan(16)
  expect(inset).toBeLessThan(32)
  expect(getComputedStyle(composerWrap).paddingLeft).toBe(getComputedStyle(messages).paddingLeft)

  const max = handle.ariaValueMax!
  const min = handle.ariaValueMin!
  expect(Number(max)).toBeGreaterThan(Number(constrainedMax))
  handle.focus()
  await userEvent.keyboard('{End}')
  await expect.element(handle).toHaveAttribute('aria-valuenow', max)
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe(max)

  // A key press against the temporary limit must not overwrite the wider preference.
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await expect.element(handle).toHaveAttribute('aria-valuenow', constrainedMax)
  expect(chatPrimary.getBoundingClientRect().width).toBeGreaterThanOrEqual(420)
  handle.focus()
  await userEvent.keyboard('{ArrowLeft}')
  expect(handle.ariaValueNow).toBe(constrainedMax)
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe(max)

  await page.getByRole('button', { name: '收起侧栏', exact: true }).click()
  await expect.element(handle).toHaveAttribute('aria-valuenow', max)
  handle.focus()
  await userEvent.keyboard('{Home}')
  await expect.element(handle).toHaveAttribute('aria-valuenow', min)
  await page.viewport(900, 800)
  await expect.poll(() => Number(handle.ariaValueMin)).toBeGreaterThan(Number(min))
  expect(handle.ariaValueNow).toBe(handle.ariaValueMin)
  const close = inspector.getByRole('button', { name: '收起审阅台', exact: true })
  const { width, right } = inspector.element().getBoundingClientRect()
  expect(close.element().getBoundingClientRect().right).toBeLessThanOrEqual(right)
  expect(width).toBeGreaterThanOrEqual(280)
  expect((100 * width) / (width + chatPrimary.getBoundingClientRect().width)).toBeCloseTo(
    Number(handle.ariaValueNow),
  )
  await userEvent.keyboard('{ArrowRight}')
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe(min)
  await page.viewport(1120, 800)
  await expect.element(handle).toHaveAttribute('aria-valuenow', min)
  await close.click()
  await expect.poll(() => getComputedStyle(messages).paddingLeft).toBe('32px')

  // Short windows (<= 680px) tighten vertical transcript/composer padding while preserving jump-to-latest clearance and the 28px bottom fade.
  const transcript = document.querySelector<HTMLElement>('.transcript')!
  const fadeStyle = getComputedStyle(transcript, '::after')
  expect(fadeStyle.height).toBe('28px')
  expect(fadeStyle.pointerEvents).toBe('none')
  expect(getComputedStyle(composerWrap).paddingBottom).toBe('24px')
  await page.viewport(1120, 620)
  await expect.poll(() => getComputedStyle(composerWrap).paddingBottom).toBe('12px')
  expect(getComputedStyle(composerWrap).paddingTop).toBe('10px')
  expect(getComputedStyle(messages).paddingTop).toBe('16px')
  expect(getComputedStyle(messages).paddingBottom).toBe('16px')
})

test('sends direct follow-up with supersedeRunId during approval and blocks during applying', async () => {
  const postedBodies: Array<{ message?: string; supersedeRunId?: string }> = []
  const sendGate = Promise.withResolvers<void>()
  let current: ConversationSnapshot = makeWorkbenchSnapshot({
    sequence: 2,
    run: {
      id: 'run-approval',
      conversationId: projectConversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '重构接口',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '',
        createdAt: timestamp,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'edit_file',
            path: 'src/chat.ts',
            status: 'waiting_approval',
            approval: { id: '00000000-0000-4000-8000-000000000022', diff: sampleDiff },
          },
        ],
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
            selection: { instanceId: 'test-provider', modelId: 'fixture-model' },
            target: { instanceId: 'test-provider', modelId: 'fixture-model' },
            capabilities: { tools: true, editFiles: true, runCommands: true },
          }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () => HttpResponse.json(current)),
      http.get('/api/v1/runs/:runId/events', ({ request }) => sseSnapshot(current, request.signal)),
      http.post(`/api/v1/conversations/${projectConversation.id}/runs`, async ({ request }) => {
        const body = (await request.json()) as { message?: string; supersedeRunId?: string }
        postedBodies.push(body)
        await sendGate.promise
        const nextRun: Run = {
          id: 'run-applying',
          conversationId: projectConversation.id,
          status: 'running',
          createdAt: timestamp,
          updatedAt: timestamp,
        }
        current = makeWorkbenchSnapshot({
          sequence: 3,
          run: nextRun,
          messages: [
            current.messages[0]!,
            {
              ...current.messages[1]!,
              status: 'interrupted',
              finishReason: 'cancelled',
              toolSteps: [{ tool: 'edit_file', path: 'src/chat.ts', status: 'superseded' }],
            },
            {
              id: 'u-2',
              role: 'user',
              content: body.message ?? '',
              createdAt: timestamp,
              status: 'complete',
            },
            {
              id: 'a-2',
              role: 'assistant',
              content: '',
              createdAt: timestamp,
              status: 'streaming',
              toolSteps: [{ tool: 'run_command', path: '.', status: 'applying' }],
            },
          ],
        })
        return HttpResponse.json(nextRun, { status: 202 })
      }),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // ActionDock floats cleanly above .composer inside .composer-cluster, and direct follow-up is enabled during waiting_approval.
  const dock = page.getByRole('region', { name: '待审批停靠条' })
  await expect.element(dock).toBeVisible()
  const composerTop = document.querySelector<HTMLElement>('.composer')!.getBoundingClientRect().top
  expect(dock.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(composerTop)
  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await userEvent.fill(input, '不要改 src/chat.ts，改成只跑测试')
  const followUpButton = page.getByRole('button', { name: '直接改方案', exact: true })
  await expect.element(followUpButton).toBeEnabled()
  const idle = followUpButton.element().getBoundingClientRect()
  try {
    await followUpButton.click()
    await expect.element(followUpButton).toHaveAttribute('aria-busy', 'true')
    const sending = followUpButton.element().getBoundingClientRect()
    expect(Math.abs(sending.width - idle.width)).toBeLessThan(0.5)
    expect(Math.abs(sending.left - idle.left)).toBeLessThan(0.5)
    expect(followUpButton.element().querySelector('[data-slot="spinner"]')).toBeVisible()
  } finally {
    sendGate.resolve()
  }

  await expect.poll(() => postedBodies.length).toBe(1)
  expect(postedBodies[0]?.supersedeRunId).toBe('run-approval')
  expect(postedBodies[0]?.message).toBe('不要改 src/chat.ts，改成只跑测试')

  // Previous pending step is now superseded (collapsed into a 1-line receipt), and the new run is applying a command.
  const firstReply = page.getByRole('article', { name: '助手回复' }).first()
  const firstReceipt = firstReply.getByRole('button', { name: /^过程/ })
  await expect.element(firstReceipt).toHaveAttribute('aria-expanded', 'false')
  await firstReceipt.click()
  await expect.element(firstReply.getByText('已取代', { exact: true })).toBeVisible()
  // Active non-reconnecting run keeps the composer clean with an inline stop button instead of a stacked blue dock.
  await expect.element(page.getByRole('region', { name: '任务运行停靠条' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: '停止任务', exact: true })).toBeVisible()

  // Safety guard: while a step is applying, direct follow-up is disabled even with draft text.
  await userEvent.fill(input, '执行中先别插话')
  await expect.element(page.getByRole('button', { name: '插话发送', exact: true })).toBeDisabled()
})

test('manages session execution permissions in composer bar with full-auto confirmation and read-only degradation', async () => {
  const patches: Array<{ executionMode?: ExecutionMode }> = []
  let conversation: Conversation = {
    ...projectConversation,
    agent: { projectId: 'proj-1', workspaceName: 'ashore', executionMode: 'auto_edit' },
  }
  const idleSnapshot = (): ConversationSnapshot => ({
    conversation,
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '检查结构',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '已检查完毕。',
        createdAt: timestamp,
        status: 'complete',
      },
    ],
    run: null,
    sequence: 1,
  })

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            selection: { instanceId: 'test-provider', modelId: 'fixture-model' },
            target: { instanceId: 'test-provider', modelId: 'fixture-model' },
            capabilities: { tools: true, editFiles: true, runCommands: true },
          }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([conversation])),
      http.get(`/api/v1/conversations/${conversation.id}`, () => HttpResponse.json(idleSnapshot())),
      http.patch(`/api/v1/conversations/${conversation.id}`, async ({ request }) => {
        const body = (await request.json()) as { executionMode?: ExecutionMode }
        patches.push(body)
        if (body.executionMode && conversation.agent) {
          conversation = {
            ...conversation,
            agent: { ...conversation.agent, executionMode: body.executionMode },
          }
        }
        return HttpResponse.json(conversation)
      }),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // Legacy static header permission label is gone; composer bar hosts the interactive picker.
  await expect.element(page.getByText('写入与执行需审批')).not.toBeInTheDocument()
  const trigger = page.getByRole('button', { name: '选择会话执行权限', exact: true })
  await expect.element(trigger).toHaveTextContent('自动编辑')
  await expect.element(trigger).toHaveAttribute('data-tone', 'neutral')
  expect(window.getComputedStyle(trigger.element()).borderTopColor).toBe('rgba(0, 0, 0, 0)')

  // Switch to read_only immediately via 3-tier menu option click.
  await trigger.click()
  const menu = page.getByRole('menu', { name: '会话执行权限', exact: true })
  expect(menu.getByRole('menuitemradio').elements()).toHaveLength(3)
  await expect.element(menu.getByText('会话执行权限')).not.toBeInTheDocument()
  await expect.element(menu.getByText(/文件操作仅限项目目录内/)).not.toBeInTheDocument()
  await expect
    .element(menu.getByRole('menuitemradio', { name: /自动编辑/ }).getByText('默认'))
    .not.toBeInTheDocument()
  await expect
    .element(menu.getByRole('menuitemradio', { name: /全自动/ }).getByText('高风险'))
    .not.toBeInTheDocument()
  const autoEditOption = menu.getByRole('menuitemradio', { name: /自动编辑/ }).element()
  const readOnlyOption = menu.getByRole('menuitemradio', { name: /只读/ }).element()
  expect(window.getComputedStyle(autoEditOption, '::before').content).toBe('none')
  const autoEditIndicator = autoEditOption.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  const readOnlyIndicator = readOnlyOption.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  expect(autoEditIndicator.querySelector('svg')).not.toBeNull()
  expect(readOnlyIndicator.querySelector('svg')).toBeNull()
  await expect.poll(() => Math.round(autoEditIndicator.getBoundingClientRect().width)).toBe(16)
  await expect.poll(() => Math.round(readOnlyIndicator.getBoundingClientRect().width)).toBe(16)
  expect(menu.element().getBoundingClientRect().width).toBeLessThanOrEqual(236.5)
  await menu.getByRole('menuitemradio', { name: /只读/ }).click()
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toEqual({ executionMode: 'read_only' })
  await expect.element(trigger).toHaveTextContent('只读')
  await expect.element(trigger).toHaveAttribute('data-tone', 'muted')
  expect(window.getComputedStyle(trigger.element()).borderTopColor).toBe('rgba(0, 0, 0, 0)')

  // Selecting full_auto requires explicit in-panel risk confirmation.
  await trigger.click()
  await page.getByRole('menuitemradio', { name: /全自动/ }).click()
  const confirmDialog = page.getByRole('alertdialog')
  await expect.element(confirmDialog.getByText('确认开启「全自动」？')).toBeVisible()
  await expect.element(confirmDialog.getByText(/无系统沙箱隔离/)).toBeVisible()
  await confirmDialog.getByRole('button', { name: '返回', exact: true }).click()
  expect(patches.length).toBe(1)
  await expect.element(trigger).toHaveTextContent('只读')

  await page.getByRole('menuitemradio', { name: /全自动/ }).click()
  await page.getByRole('button', { name: '确认开启', exact: true }).click()
  await expect.poll(() => patches.length).toBe(2)
  expect(patches[1]).toEqual({ executionMode: 'full_auto' })
  await expect.element(trigger).toHaveTextContent('全自动')
  await expect.element(trigger).toHaveAttribute('data-tone', 'warning')
  expect(window.getComputedStyle(trigger.element()).borderTopColor).not.toBe('rgba(0, 0, 0, 0)')
  await trigger.click()
  const fullAutoOption = page.getByRole('menuitemradio', { name: /全自动/ }).element()
  const fullAutoIndicator = fullAutoOption.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  const fullAutoIcon = fullAutoOption.querySelector<HTMLElement>(
    '[data-slot="permission-option-icon"]',
  )!
  expect(fullAutoIndicator.querySelector('svg')).not.toBeNull()
  expect(window.getComputedStyle(fullAutoIndicator).color).toBe(
    window.getComputedStyle(fullAutoIcon).color,
  )
})

test('degrades permission picker to read-only notice on platforms without write capabilities', async () => {
  const readOnlySnapshot = makeWorkbenchSnapshot({
    sequence: 1,
    run: null,
    messages: [
      { id: 'u-1', role: 'user', content: '看下代码', createdAt: timestamp, status: 'complete' },
      { id: 'a-1', role: 'assistant', content: '好的。', createdAt: timestamp, status: 'complete' },
    ],
  })

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true } })),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
        HttpResponse.json(readOnlySnapshot),
      ),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()
  const trigger = page.getByRole('button', { name: '选择会话执行权限', exact: true })
  await expect.element(trigger).toHaveTextContent('只读')
  await trigger.click()
  const menu = page.getByRole('menu', { name: '会话执行权限', exact: true })
  await expect.element(menu.getByRole('menuitemradio', { name: /只读/ })).toBeVisible()
  expect(menu.getByRole('menuitemradio').elements()).toHaveLength(1)
  await expect.element(menu.getByText(/当前平台仅支持只读工作区/)).toBeVisible()
})

test('locks permission picker during active runs and approves pending commands cleanly from dock and inspector', async () => {
  const approvalRequests: ApprovalRequest[] = []
  const conversation: Conversation = {
    ...projectConversation,
    agent: { projectId: 'proj-1', workspaceName: 'ashore', executionMode: 'auto_edit' },
  }
  const cmdApprovalId = '00000000-0000-4000-8000-000000000032'
  let current: ConversationSnapshot = {
    conversation,
    sequence: 2,
    run: {
      id: 'run-command-approval',
      conversationId: conversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
      executionMode: 'auto_edit',
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '运行测试',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '',
        createdAt: timestamp,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'create_file',
            path: 'src/new.ts',
            status: 'completed',
            appliedDiff: sampleDiff,
          },
          {
            tool: 'run_command',
            path: '.',
            status: 'waiting_approval',
            approval: {
              id: cmdApprovalId,
              program: 'pnpm',
              args: ['test'],
              via: 'node_shim',
            },
          },
        ],
      },
    ],
  }

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({ capabilities: { tools: true, editFiles: true, runCommands: true } }),
        ),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([conversation])),
      http.get(`/api/v1/conversations/${conversation.id}`, () => HttpResponse.json(current)),
      http.get('/api/v1/runs/run-command-approval/events', ({ request }) =>
        sseSnapshot(current, request.signal),
      ),
      http.post('/api/v1/runs/run-command-approval/approval', async ({ request }) => {
        const body = (await request.json()) as ApprovalRequest
        approvalRequests.push(body)
        current = {
          ...current,
          sequence: current.sequence + 1,
          run: current.run ? { ...current.run, status: 'completed' } : null,
          messages: [
            current.messages[0]!,
            {
              ...current.messages[1]!,
              status: 'complete',
              content: '测试已通过。',
              toolSteps: [
                current.messages[1]!.toolSteps![0]!,
                {
                  tool: 'run_command',
                  path: '.',
                  status: 'completed',
                  command: { program: 'pnpm', args: ['test'], via: 'node_shim' },
                  summary: '退出码 0',
                },
              ],
            },
          ],
        }
        return new HttpResponse(null, { status: 204 })
      }),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // While running, composer permission picker is locked on 自动编辑.
  const trigger = page.getByRole('button', { name: '选择会话执行权限', exact: true })
  await expect.element(trigger).toHaveAttribute('aria-disabled', 'true')
  await expect.element(trigger).toHaveTextContent('自动编辑')

  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  await expect.element(inspector.getByRole('heading', { name: '审批命令执行' })).toBeVisible()
  await inspector.getByRole('button', { name: '收起审阅台', exact: true }).click()

  const dock = page.getByRole('region', { name: '待审批停靠条' })
  await expect
    .element(dock.getByRole('button', { name: '更多批准选项', exact: true }))
    .not.toBeInTheDocument()
  await dock.getByRole('button', { name: '批准并执行', exact: true }).click()

  await expect.poll(() => approvalRequests.length).toBe(1)
  expect(approvalRequests[0]).toEqual({
    approvalId: cmdApprovalId,
    decision: 'approve',
  })
})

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
