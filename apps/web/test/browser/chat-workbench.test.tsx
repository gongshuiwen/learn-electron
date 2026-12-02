import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Conversation, ConversationSnapshot, Message, Run } from '@/api'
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

test('renders left-aligned turns, grouped reads, and interactive desktop artifact inspector', async () => {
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
        createdAt: timestamp,
        status: 'complete',
        toolSteps: [
          { tool: 'list_files', path: 'src', status: 'completed' },
          { tool: 'find_files', path: '.', status: 'completed', summary: '3 项' },
          { tool: 'read_file', path: 'src/chat.ts', status: 'completed' },
          {
            tool: 'run_command',
            path: '.',
            status: 'completed',
            summary: '退出码 0',
            command: { program: 'pnpm', args: ['test', '--run'], via: 'node_shim' },
            output: 'PASS src/chat.test.ts\n12 passed',
          },
          {
            tool: 'edit_file',
            path: 'src/old.ts',
            status: 'superseded',
          },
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

  // Left-aligned turn headers render turn indices and copyable content.
  const userMessages = page.getByRole('article', { name: '你的消息' })
  await expect.element(userMessages.first().getByText('第 1 轮', { exact: true })).toBeVisible()
  await expect.element(userMessages.nth(1).getByText('第 2 轮', { exact: true })).toBeVisible()

  // Read-only steps (including find_files) collapse into a single grouped summary; artifact chips show statuses & stats.
  await expect.element(page.getByText('已查阅 3 处上下文', { exact: true })).toBeVisible()
  await expect.element(page.getByText('已按追问取代', { exact: true })).toBeVisible()

  // Inspector auto-opens for the pending approval with truncation banner, createDirs note, and diff view toggle.
  const inspector = page.getByRole('complementary', { name: '随行审阅台' })
  const dock = page.getByRole('region', { name: '待审批停靠条' })
  await expect.element(inspector).toBeVisible()
  // Avoid duplicate approve/reject controls while the inspector is showing the pending approval.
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

  // Switch tab to the completed command artifact and verify structured command + via + terminal output.
  await inspector.getByRole('tab', { name: /pnpm/ }).click()
  // Once viewing another tab, the dock exposes quick review/approval actions for the pending step.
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

  // Resize inspector via keyboard on the separator and toggle collapse/reopen.
  const resizer = page.getByRole('separator', { name: '调整审阅台宽度' })
  await expect.element(resizer).toHaveAttribute('aria-valuenow', '42')
  ;(resizer.element() as HTMLElement).focus()
  await userEvent.keyboard('{ArrowLeft}')
  await expect.element(resizer).toHaveAttribute('aria-valuenow', '45')
  expect(localStorage.getItem('ashore.inspector-width.v1')).toBe('45')

  await inspector.getByRole('button', { name: '收起审阅台', exact: true }).click()
  await expect.element(inspector).not.toBeInTheDocument()
  await expect.element(dock.getByRole('button', { name: '审阅补丁', exact: true })).toBeVisible()
  const headerToggle = page.getByRole('button', { name: '展开随行审阅台', exact: true })
  await expect.element(headerToggle).toHaveTextContent('审阅台 (3)')
  await headerToggle.click()
  await expect.element(inspector).toBeVisible()
})

test('degrades artifact inspector to a right overlay drawer on narrow viewports', async () => {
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
    viewport: { width: 720, height: 800 },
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

  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await page.getByRole('button', { name: '会话工作台回归', exact: true }).click()

  // Completed conversation keeps inspector closed until opened from the artifact chip.
  await expect.element(page.getByRole('dialog', { name: '随行审阅台' })).not.toBeInTheDocument()
  await page.getByRole('button', { name: /src\/chat\.ts/ }).click()

  const drawer = page.getByRole('dialog', { name: '随行审阅台' })
  await expect.element(drawer).toBeVisible()
  await expect.element(drawer.getByRole('region', { name: '已应用补丁' })).toBeVisible()

  await drawer.getByRole('button', { name: '收起审阅台', exact: true }).click()
  await expect.element(drawer).not.toBeInTheDocument()
})

test('sends direct follow-up with supersedeRunId during approval and blocks during applying', async () => {
  const postedBodies: Array<{ message?: string; supersedeRunId?: string }> = []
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

  // ActionDock stays fused inside .composer and direct follow-up is enabled during waiting_approval.
  const dock = page.getByRole('region', { name: '待审批停靠条' })
  await expect.element(dock).toBeVisible()
  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await userEvent.fill(input, '不要改 src/chat.ts，改成只跑测试')
  const followUpButton = page.getByRole('button', { name: '直接改方案', exact: true })
  await expect.element(followUpButton).toBeEnabled()
  await followUpButton.click()

  await expect.poll(() => postedBodies.length).toBe(1)
  expect(postedBodies[0]?.supersedeRunId).toBe('run-approval')
  expect(postedBodies[0]?.message).toBe('不要改 src/chat.ts，改成只跑测试')

  // Previous pending step is now superseded, and the new run is applying a command.
  await expect
    .element(page.getByRole('log', { name: '聊天消息' }).getByText('已按追问取代', { exact: true }))
    .toBeVisible()
  const runningDock = page.getByRole('region', { name: '任务运行停靠条' })
  await expect
    .element(runningDock.getByRole('button', { name: '停止任务', exact: true }))
    .toBeVisible()

  // Safety guard: while a step is applying, direct follow-up is disabled even with draft text.
  await userEvent.fill(input, '执行中先别插话')
  await expect.element(page.getByRole('button', { name: '插话发送', exact: true })).toBeDisabled()
})
