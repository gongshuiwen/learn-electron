import { useState } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { ThinkingLevel } from '@/api'
import { ProcessRail } from '@/features/chat/components/ProcessRail'
import { ThinkingLevelPicker } from '@/features/models/components/ThinkingLevelPicker'
import { makeMeta, renderApp } from './harness'

test('ThinkingLevelPicker hides when at most one level is supported', async () => {
  await render(
    <ThinkingLevelPicker levels={['off']} value="off" disabled={false} onChange={vi.fn()} />,
  )
  await expect.element(page.getByRole('button', { name: '选择思考等级' })).not.toBeInTheDocument()
})

test('ThinkingLevelPicker anchors above .composer without overlap and supports keyboard navigation', async () => {
  const onChange = vi.fn()
  function Harness() {
    const [value, setValue] = useState<ThinkingLevel>('medium')
    return (
      <div style={{ paddingTop: 320, paddingInline: 24 }}>
        <div className="composer" style={{ height: 96, display: 'flex', alignItems: 'flex-end' }}>
          <textarea aria-label="草稿输入" placeholder="发消息…" />
          <ThinkingLevelPicker
            levels={['off', 'low', 'medium', 'high', 'xhigh']}
            value={value}
            disabled={false}
            onChange={(next) => {
              setValue(next)
              onChange(next)
            }}
          />
        </div>
      </div>
    )
  }

  await render(<Harness />)
  const trigger = page.getByRole('button', { name: '选择思考等级' })
  await expect.element(trigger).toHaveTextContent('中')
  await trigger.click()

  const menu = page.getByRole('listbox', { name: '思考等级' })
  await expect.element(menu).toBeVisible()

  const mediumOption = menu.getByRole('option', { name: '中 均衡推荐', exact: true }).element()
  const highOption = menu.getByRole('option', { name: '高 深入分析', exact: true }).element()
  expect(window.getComputedStyle(mediumOption, '::before').content).toBe('none')
  const mediumIndicator = mediumOption.querySelector<HTMLElement>('.option-indicator')!
  const highIndicator = highOption.querySelector<HTMLElement>('.option-indicator')!
  expect(mediumIndicator.querySelector('svg')).not.toBeNull()
  expect(highIndicator.querySelector('svg')).toBeNull()
  expect(Math.round(mediumIndicator.getBoundingClientRect().width)).toBe(16)
  expect(Math.round(highIndicator.getBoundingClientRect().width)).toBe(16)
  expect(
    Math.abs(
      mediumOption.querySelector<HTMLElement>('.thinking-picker-hint')!.getBoundingClientRect()
        .right -
        highOption.querySelector<HTMLElement>('.thinking-picker-hint')!.getBoundingClientRect()
          .right,
    ),
  ).toBeLessThanOrEqual(1)

  const composerRect = document.querySelector('.composer')!.getBoundingClientRect()
  const menuRect = menu.element().getBoundingClientRect()
  expect(menuRect.bottom).toBeLessThanOrEqual(composerRect.top - 4)

  await userEvent.keyboard('{ArrowDown}{Enter}')
  await expect.element(menu).not.toBeInTheDocument()
  expect(onChange).toHaveBeenCalledWith('high')
  await expect.element(trigger).toHaveTextContent('高')
  await expect.element(trigger).toHaveFocus()

  await trigger.click()
  await expect.element(menu).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(menu).not.toBeInTheDocument()
  await expect.element(trigger).toHaveFocus()
})

test('ProcessRail renders pure thinking peephole, auto-collapses smoothly on answer, renders Markdown, and restores multi-round active thinking', async () => {
  const startedAt = '2026-12-02T00:00:00.000Z'
  const view = await render(
    <ProcessRail
      messageId="msg-1"
      thinking="**先分析约束条件**\n- 检查 `use-run-stream.ts`"
      process={[
        {
          kind: 'thinking',
          id: 't-1',
          text: '**先分析约束条件**\n- 检查 `use-run-stream.ts`',
          startedAt,
          active: true,
        },
      ]}
      streaming={true}
      hasContent={false}
      interrupted={false}
    />,
  )

  const header = page.getByRole('button', { name: /正在思考/ })
  await expect.element(header).toBeVisible()
  await expect.element(header).toHaveAttribute('aria-expanded', 'true')
  await expect.element(page.getByRole('button', { name: '展开全文', exact: true })).toBeVisible()

  await page.getByRole('button', { name: '展开全文', exact: true }).click()
  await expect.element(page.getByRole('button', { name: '收起预览', exact: true })).toBeVisible()

  await view.rerender(
    <ProcessRail
      messageId="msg-1"
      thinking="**先分析约束条件**\n- 检查 `use-run-stream.ts`"
      process={[
        {
          kind: 'thinking',
          id: 't-1',
          text: '**先分析约束条件**\n- 检查 `use-run-stream.ts`',
          startedAt,
          durationMs: 4200,
        },
      ]}
      streaming={true}
      hasContent={true}
      interrupted={false}
    />,
  )
  const receipt = page.getByRole('button', { name: /已思考 4 秒/ })
  await expect.element(receipt).toBeVisible()
  await expect.element(receipt).toHaveAttribute('aria-expanded', 'false')

  await receipt.click()
  await expect.element(receipt).toHaveAttribute('aria-expanded', 'true')
  await expect
    .element(page.getByRole('region', { name: '思考过程内容' }).getByText('use-run-stream.ts'))
    .toBeVisible()

  // Multi-round thinking after a tool step resumes active peephole state at the end of the timeline.
  await view.rerender(
    <ProcessRail
      messageId="msg-2"
      thinking="第一轮思考\n\n**第二轮深入推理**\n已确认根因"
      steps={[
        {
          tool: 'read_file',
          path: 'src/chat.ts',
          input: { startLine: 1, lineCount: 80 },
          status: 'completed',
          summary: '80 行',
          durationMs: 15,
        },
      ]}
      process={[
        { kind: 'thinking', id: 't-1', text: '第一轮思考', durationMs: 2000 },
        { kind: 'tool', stepIndex: 0 },
        {
          kind: 'thinking',
          id: 't-2',
          text: '**第二轮深入推理**\n已确认根因',
          startedAt,
          active: true,
        },
      ]}
      streaming={true}
      hasContent={false}
      interrupted={false}
    />,
  )
  await expect.element(page.getByText('正在思考（第 2 轮）', { exact: true })).toBeVisible()
  await expect.element(page.getByText('实时思考摘录', { exact: true })).toBeVisible()
})

test('ProcessRail prevents overflow on long failed read paths and escalates header on artifact failures', async () => {
  const longPath =
    'packages/agent-runtime/src/workspace/internal/deep-nested/verification-snapshot-helpers.test.mts'
  const readStep = {
    tool: 'read_file' as const,
    path: longPath,
    status: 'failed' as const,
    summary: '无法访问工作区条目',
  }
  const view = await render(
    <div style={{ width: 380 }}>
      <ProcessRail
        messageId="msg-read-fail"
        steps={[readStep]}
        process={[{ kind: 'tool', stepIndex: 0 }]}
        streaming={false}
        hasContent={false}
        interrupted={true}
      />
    </div>,
  )

  const header = page.getByRole('button', { name: /过程.*查阅 1 处（1 项失败）/ })
  await expect.element(header).toHaveAttribute('data-tone', 'neutral')
  await header.click()
  await page.getByRole('button', { name: new RegExp(longPath) }).click()
  const list = document.querySelector<HTMLElement>('.process-read-list')!
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth)

  await view.rerender(
    <div style={{ width: 380 }}>
      <ProcessRail
        messageId="msg-cmd-fail"
        steps={[
          readStep,
          {
            tool: 'run_command',
            path: '.',
            status: 'failed',
            summary: '退出码 1',
            command: { program: 'pnpm', args: ['test'] },
          },
        ]}
        process={[
          { kind: 'tool', stepIndex: 0 },
          { kind: 'tool', stepIndex: 1 },
        ]}
        streaming={false}
        hasContent={false}
        interrupted={true}
      />
    </div>,
  )
  await expect
    .element(page.getByRole('button', { name: /执行 1 条命令（1 项失败）/ }))
    .toHaveAttribute('data-tone', 'danger')
})

test('links a repairable failed reply to its bound model and blocks invalid chat states', async () => {
  const target = { instanceId: 'repair-instance', modelId: 'vendor/model+preview' }
  const timestamp = '2026-01-01T00:00:00.000Z'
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

  await renderApp({
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true } })),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([conversation])),
      http.get(`/api/v1/conversations/${conversation.id}`, () => HttpResponse.json(snapshot)),
    ],
  })
  await page.getByRole('button', { name: conversation.title, exact: true }).click()
  await expect
    .element(
      page
        .getByRole('article', { name: '助手回复', exact: true })
        .getByRole('link', { name: '检查连接', exact: true }),
    )
    .toHaveAttribute('href', '#/settings?instance=repair-instance&model=vendor%2Fmodel%2Bpreview')
})

test('accepts a draft when unconfigured and disables sending when API version is incompatible', async () => {
  let runs = 0
  await renderApp({
    handlers: [
      http.get('/api/v1/meta', () => HttpResponse.json(makeMeta({ configured: false }))),
      http.post('/api/v1/runs', () => {
        runs++
        return HttpResponse.json({}, { status: 202 })
      }),
    ],
  })
  const input = page.getByRole('textbox', { name: '发送消息', exact: true })
  await expect.element(page.getByRole('status').filter({ hasText: '会话模型不可用' })).toBeVisible()
  await input.fill('配置完成后发送')
  await expect.element(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled()
  await userEvent.keyboard('{Enter}')
  await expect.element(input).toHaveValue('配置完成后发送')
  expect(runs).toBe(0)
})

test('disables composer when the HTTP API version is incompatible', async () => {
  await renderApp({
    handlers: [http.get('/api/v1/meta', () => HttpResponse.json(makeMeta({ apiVersion: 2 })))],
  })
  await expect
    .element(page.getByRole('alert').filter({ hasText: '服务端 API 版本不兼容，需要 v1' }))
    .toBeVisible()
  await expect.element(page.getByRole('textbox', { name: '发送消息', exact: true })).toBeDisabled()
})
