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

  // Completed turn with only passed commands and a superseded edit collapses process into a quiet receipt and shows only the calm superseded reassurance note.
  const firstReply = page.getByRole('article', { name: '助手回复' }).first()
  const receiptButton = firstReply.getByRole('button', {
    name: /过程.*思考 · 查阅 3 处（1 项失败）/,
  })
  await expect.element(receiptButton).toBeVisible()
  await expect.element(receiptButton).toHaveAttribute('aria-expanded', 'false')
  await expect.element(receiptButton).toHaveAttribute('data-tone', 'neutral')
  await expect
    .element(firstReply.getByText('另有 1 项原计划操作已按插话取消，未写入工作区', { exact: true }))
    .toBeVisible()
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
  const sidebarHeaderRect = document
    .querySelector<HTMLElement>('.sidebar-header')!
    .getBoundingClientRect()
  const inspectorTopBarRect = inspector
    .element()
    .querySelector<HTMLElement>('[data-slot="inspector-topbar"]')!
    .getBoundingClientRect()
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
  // Once viewing another tab, single-focus inline approval activates in the main thread (avoiding duplicate bottom orange dock while inline approval is in view).
  const inlineApproval = page.getByRole('region', { name: '待审批操作' })
  await expect
    .element(inlineApproval.getByRole('button', { name: '审阅补丁', exact: true }))
    .toBeVisible()
  await expect
    .element(inlineApproval.getByRole('button', { name: '批准并创建', exact: true }))
    .toBeVisible()
  await expect.element(dock).not.toBeInTheDocument()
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
  await expect
    .element(timelineList.getByText('已按插话取代（未写入）', { exact: true }))
    .toBeVisible()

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
  await expect
    .element(inlineApproval.getByRole('button', { name: '审阅补丁', exact: true }))
    .toBeVisible()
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

  // Unified deliverables card merges the single deduplicated file edit alongside the retried passing verification command.
  const fileRegion = page.getByRole('region', { name: '本轮交付与验证凭据' })
  await expect.element(fileRegion).toBeVisible()
  await expect.element(fileRegion.getByText('自愈通过', { exact: true })).toBeVisible()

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

test('clamps split inspector width to preserve primary reading width', async () => {
  await renderPendingApproval()
  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  await expect.element(inspector).toBeVisible()

  const handle = page.getByRole('separator', { name: '调整审阅台宽度' }).element() as HTMLElement
  const constrainedMax = handle.ariaValueMax!
  const chatPrimary = document.querySelector<HTMLElement>('[data-slot="chat-primary"]')!

  // Collapsing the sidebar gives the inspector a wider max limit.
  await page.getByRole('button', { name: '收起侧栏', exact: true }).click()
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
  await userEvent.keyboard('{ArrowRight}')
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe(min)
  await page.viewport(1120, 800)
  await expect.element(handle).toHaveAttribute('aria-valuenow', min)
})

test('steers in-turn during approval, queues/edits/withdraws/commits during applying, and shows gentle steered status on prose steer', async () => {
  const createdSteers: Array<{ text: string; mode?: string }> = []
  const patchedSteers: Array<{ steerId: string; text: string }> = []
  const deletedSteers: string[] = []
  const committedSteers: Array<{ steerId?: string }> = []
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
        process: [{ kind: 'tool', stepIndex: 0 }],
      },
    ],
  })

  let sseEmit: ((event: Record<string, unknown>) => void) | undefined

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
      http.get('/api/v1/runs/:runId/events', ({ request }) => {
        const encoder = new TextEncoder()
        const stream = new ReadableStream({
          start(controller) {
            const write = (payload: Record<string, unknown>) => {
              const seq = typeof payload.sequence === 'number' ? String(payload.sequence) : '0'
              controller.enqueue(encoder.encode(`id: ${seq}\ndata: ${JSON.stringify(payload)}\n\n`))
            }
            write({
              apiVersion: 1,
              conversationId: projectConversation.id,
              runId: current.run!.id,
              sequence: current.sequence,
              type: 'snapshot',
              snapshot: current,
            })
            sseEmit = write
            request.signal.addEventListener('abort', () => {
              sseEmit = undefined
              try {
                controller.close()
              } catch {
                // ignore
              }
            })
          },
        })
        return new HttpResponse(stream, {
          headers: { 'Content-Type': 'text/event-stream' },
        })
      }),
      http.post('/api/v1/runs/run-approval/steers', async ({ request }) => {
        const body = (await request.json()) as { text: string; mode?: string }
        createdSteers.push(body)
        if (createdSteers.length === 1) {
          await sendGate.promise
          const steerEntry = {
            kind: 'steer' as const,
            id: 'steer-override-1',
            text: body.text,
            createdAt: timestamp,
            delivery: 'approval_override' as const,
          }
          const nextSteps = [
            { tool: 'edit_file' as const, path: 'src/chat.ts', status: 'superseded' as const },
            {
              tool: 'run_command' as const,
              path: '.',
              status: 'applying' as const,
              command: { program: 'pnpm', args: ['test'] },
            },
          ]
          current = {
            ...current,
            sequence: 4,
            messages: [
              current.messages[0]!,
              {
                ...current.messages[1]!,
                toolSteps: nextSteps,
                process: [
                  { kind: 'tool', stepIndex: 0 },
                  steerEntry,
                  { kind: 'tool', stepIndex: 1 },
                ],
              },
            ],
          }
          sseEmit?.({
            apiVersion: 1,
            conversationId: projectConversation.id,
            runId: 'run-approval',
            sequence: 3,
            type: 'message.process_steer',
            messageId: 'a-1',
            entry: steerEntry,
          })
          sseEmit?.({
            apiVersion: 1,
            conversationId: projectConversation.id,
            runId: 'run-approval',
            sequence: 4,
            type: 'message.tools_updated',
            messageId: 'a-1',
            toolSteps: nextSteps,
          })
          return HttpResponse.json(
            { delivery: 'approval_override', entry: steerEntry, pendingSteers: [] },
            { status: 202 },
          )
        }
        const pendingSteer = { id: 'q-steer-1', text: body.text, createdAt: timestamp }
        current = { ...current, sequence: 5, pendingSteers: [pendingSteer] }
        sseEmit?.({
          apiVersion: 1,
          conversationId: projectConversation.id,
          runId: 'run-approval',
          sequence: 5,
          type: 'run.steers_updated',
          pendingSteers: [pendingSteer],
        })
        return HttpResponse.json(
          { delivery: 'queued', steer: pendingSteer, pendingSteers: [pendingSteer] },
          { status: 202 },
        )
      }),
      http.patch('/api/v1/runs/run-approval/steers/:steerId', async ({ params, request }) => {
        const body = (await request.json()) as { text: string }
        patchedSteers.push({ steerId: String(params.steerId), text: body.text })
        const updated = { id: String(params.steerId), text: body.text, createdAt: timestamp }
        current = { ...current, sequence: 6, pendingSteers: [updated] }
        sseEmit?.({
          apiVersion: 1,
          conversationId: projectConversation.id,
          runId: 'run-approval',
          sequence: 6,
          type: 'run.steers_updated',
          pendingSteers: [updated],
        })
        return HttpResponse.json(updated)
      }),
      http.delete('/api/v1/runs/run-approval/steers/:steerId', ({ params }) => {
        deletedSteers.push(String(params.steerId))
        current = { ...current, sequence: 7 }
        delete current.pendingSteers
        sseEmit?.({
          apiVersion: 1,
          conversationId: projectConversation.id,
          runId: 'run-approval',
          sequence: 7,
          type: 'run.steers_updated',
          pendingSteers: [],
        })
        return new HttpResponse(null, { status: 204 })
      }),
      http.post('/api/v1/runs/run-approval/steers/commit', async ({ request }) => {
        const body = (await request.json().catch(() => ({}))) as { steerId?: string }
        committedSteers.push(body)
        return HttpResponse.json({ delivery: 'immediate', pendingSteers: [] }, { status: 202 })
      }),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // Single-focus approval keeps Inspector focused cleanly with quiet dock above .composer, and in-turn steer is enabled during waiting_approval.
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

  await expect.poll(() => createdSteers.length).toBe(1)
  expect(createdSteers[0]?.text).toBe('不要改 src/chat.ts，改成只跑测试')

  // In-turn steer supersedes the approval in the same turn and transitions to running command.
  const reply = page.getByRole('article', { name: '助手回复' }).first()
  await expect.element(reply.getByText('已按插话取代（未写入）', { exact: true })).toBeVisible()
  await expect.element(reply.getByText('不要改 src/chat.ts，改成只跑测试')).toBeVisible()
  await expect.element(page.getByRole('button', { name: '停止任务', exact: true })).toBeVisible()

  // During applying, composer stays unlocked and queues editable/withdrawable pending steers!
  await userEvent.fill(input, '跑完顺便检查样式')
  const queueBtn = page.getByRole('button', { name: '排队插话', exact: true })
  await expect.element(queueBtn).toBeEnabled()
  await queueBtn.click()

  const queueRegion = page.getByRole('region', { name: '待切入插话队列' })
  await expect.element(queueRegion).toBeVisible()
  await expect.element(queueRegion.getByText('跑完顺便检查样式', { exact: true })).toBeVisible()

  // Inline edit and withdraw queued steer directly in the queue card.
  await queueRegion.getByRole('button', { name: '编辑排队插话', exact: true }).click()
  const editInput = queueRegion.getByRole('textbox', { name: '编辑待切入插话', exact: true })
  await userEvent.clear(editInput)
  await userEvent.fill(editInput, '跑完检查样式和类型')
  await queueRegion.getByRole('button', { name: '保存插话编辑', exact: true }).click()
  await expect.poll(() => patchedSteers.length).toBe(1)
  await expect.element(queueRegion.getByText('跑完检查样式和类型', { exact: true })).toBeVisible()

  await queueRegion.getByRole('button', { name: '撤回排队插话', exact: true }).click()
  await expect.poll(() => deletedSteers.length).toBe(1)
  await expect.element(queueRegion).not.toBeInTheDocument()
  expect(committedSteers).toHaveLength(0)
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

  // Switch to read_only immediately via 3-tier menu option click.
  await trigger.click()
  const menu = page.getByRole('menu', { name: '会话执行权限', exact: true })
  expect(menu.getByRole('menuitemradio').elements()).toHaveLength(3)
  await menu.getByRole('menuitemradio', { name: /只读/ }).click()
  await expect.poll(() => patches.length).toBe(1)
  expect(patches[0]).toEqual({ executionMode: 'read_only' })
  await expect.element(trigger).toHaveTextContent('只读')
  await expect.element(trigger).toHaveAttribute('data-tone', 'muted')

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

  const inlineApproval = page.getByRole('region', { name: '待审批操作' })
  await expect.element(inlineApproval).toBeVisible()
  await expect.element(page.getByRole('region', { name: '待审批停靠条' })).not.toBeInTheDocument()
  await inlineApproval.getByRole('button', { name: '批准并执行', exact: true }).click()

  await expect.poll(() => approvalRequests.length).toBe(1)
  expect(approvalRequests[0]).toEqual({
    approvalId: cmdApprovalId,
    decision: 'approve',
  })
})

test('clears pending file approval when reconnect snapshot reports an interrupted run', async () => {
  const file = 'recovery.txt'
  const diff = `--- /dev/null\n+++ ${file}\n@@ -0,0 +1,1 @@\n+待审批内容\n`
  const initial = makeWorkbenchSnapshot({
    sequence: 1,
    run: {
      id: 'run-file-recovery',
      conversationId: projectConversation.id,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'a-file-recovery',
        role: 'assistant',
        content: '',
        createdAt: timestamp,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'create_file',
            path: file,
            status: 'waiting_approval',
            approval: { id: '00000000-0000-4000-8000-000000000041', diff },
          },
        ],
      },
    ],
  })
  const interrupted = makeWorkbenchSnapshot({
    sequence: 2,
    run: { ...initial.run!, status: 'interrupted' },
    messages: [
      {
        ...initial.messages[0]!,
        status: 'interrupted',
        finishReason: 'interrupted',
        toolSteps: [{ tool: 'create_file', path: file, status: 'interrupted' }],
      },
    ],
  })
  let closeFirstStream: (() => void) | undefined
  const secondStreamReady = Promise.withResolvers<() => void>()
  let streamReads = 0
  const encodeSnapshot = (snapshot: ConversationSnapshot) =>
    new TextEncoder().encode(
      `id: ${snapshot.sequence}\ndata: ${JSON.stringify({
        apiVersion: 1,
        conversationId: projectConversation.id,
        runId: 'run-file-recovery',
        sequence: snapshot.sequence,
        type: 'snapshot',
        snapshot,
      })}\n\n`,
    )

  await renderApp({
    viewport: { width: 1280, height: 800 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true } })),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () => HttpResponse.json(initial)),
      http.get('/api/v1/runs/run-file-recovery/events', () => {
        const readIndex = streamReads++
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            if (readIndex === 0) {
              controller.enqueue(encodeSnapshot(initial))
              closeFirstStream = () => controller.close()
            } else {
              secondStreamReady.resolve(() => {
                controller.enqueue(encodeSnapshot(interrupted))
                controller.close()
              })
            }
          },
        })
        return new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } })
      }),
    ],
  })

  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()
  const reply = page.getByRole('article', { name: '助手回复' })
  const patch = page.getByRole('region', { name: '补丁预览' })
  const approve = patch.getByRole('button', { name: '批准并创建', exact: true })
  await expect.element(approve).toBeEnabled()

  closeFirstStream!()
  const deliverInterrupted = await secondStreamReady.promise
  await expect.element(reply.getByRole('status').filter({ hasText: '审批已暂停' })).toBeVisible()
  await expect.element(approve).toBeDisabled()
  await expect.element(patch.getByRole('button', { name: '拒绝', exact: true })).toBeDisabled()

  deliverInterrupted()
  await expect.element(reply.getByText('服务中断，任务已结束', { exact: true })).toBeVisible()
  await expect.element(patch).not.toBeInTheDocument()
  await userEvent.click(reply.element().querySelector<HTMLElement>('[data-slot="process-header"]')!)
  await expect.element(reply.getByText('已中断', { exact: true })).toBeVisible()
  await expect.element(reply.getByText(file, { exact: true })).toBeVisible()
  await userEvent.fill(page.getByRole('textbox', { name: '发送消息', exact: true }), '恢复后继续')
  await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled()
})

for (const [status, commandLabel, result] of [
  ['completed', '执行完成', '退出码 0'],
  ['interrupted', '命令结果待核对', '命令结果待核对'],
] as const) {
  test(`restores an Agent command ${status} while disconnected`, async () => {
    const initial = makeWorkbenchSnapshot({
      sequence: 1,
      run: {
        id: `run-cmd-${status}`,
        conversationId: projectConversation.id,
        status: status === 'interrupted' ? 'cancelling' : 'running',
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      messages: [
        {
          id: `a-cmd-${status}`,
          role: 'assistant',
          content: '',
          createdAt: timestamp,
          status: 'streaming',
          toolSteps: [{ tool: 'run_command', path: '.', status: 'applying' }],
        },
      ],
    })
    const ended = makeWorkbenchSnapshot({
      sequence: 2,
      run: { ...initial.run!, status },
      messages: [
        {
          ...initial.messages[0]!,
          status: status === 'completed' ? 'complete' : 'interrupted',
          ...(status === 'interrupted' ? { finishReason: 'interrupted' as const } : {}),
          toolSteps: [{ tool: 'run_command', path: '.', status, summary: result }],
        },
      ],
    })
    const latest = Promise.withResolvers<ConversationSnapshot>()
    let eventReads = 0
    const encode = (snapshot: ConversationSnapshot) =>
      `id: ${snapshot.sequence}\ndata: ${JSON.stringify({
        apiVersion: 1,
        conversationId: projectConversation.id,
        runId: initial.run!.id,
        sequence: snapshot.sequence,
        type: 'snapshot',
        snapshot,
      })}\n\n`

    await renderApp({
      viewport: { width: 1280, height: 800 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(makeMeta({ capabilities: { tools: true, runCommands: true } })),
        ),
        http.get('/api/v1/conversations', () => HttpResponse.json([projectConversation])),
        http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
          HttpResponse.json(initial),
        ),
        http.get(`/api/v1/runs/${initial.run!.id}/events`, async () => {
          const snapshot = eventReads++ === 0 ? initial : await latest.promise
          return new HttpResponse(encode(snapshot), {
            headers: { 'Content-Type': 'text/event-stream' },
          })
        }),
      ],
    })

    try {
      await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()
      const reply = page.getByRole('article', { name: '助手回复' })
      const waiting = status === 'interrupted' ? '停止状态待确认' : '执行状态待确认'
      await expect.element(reply.getByText(waiting, { exact: true })).toBeVisible()

      latest.resolve(ended)
      await expect.element(reply.getByRole('button', { name: '立即重连' })).not.toBeInTheDocument()
      await userEvent.click(
        reply.element().querySelector<HTMLElement>('[data-slot="process-header"]')!,
      )
      if (status === 'completed') {
        await expect.element(reply.getByText(waiting, { exact: true })).not.toBeInTheDocument()
        await userEvent.click(
          reply.element().querySelector<HTMLElement>('[data-slot="process-artifact-chip"]')!,
        )
        const commandRegion = page.getByRole('region', { name: '命令记录' })
        await expect.element(commandRegion.getByText(commandLabel, { exact: true })).toBeVisible()
        await expect.element(commandRegion.getByText(result, { exact: true })).toBeVisible()
      } else {
        await expect
          .element(reply.getByRole('status').filter({ hasText: commandLabel }))
          .toBeVisible()
        await expect.element(reply.getByText('服务中断，任务已结束', { exact: true })).toBeVisible()
      }
    } finally {
      latest.resolve(ended)
    }
  })
}
