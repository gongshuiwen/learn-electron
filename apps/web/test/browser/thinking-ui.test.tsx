import { useState } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { ThinkingLevel } from '@/api'
import { ThinkingDisclosure } from '@/features/chat/components/ThinkingDisclosure'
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

test('ThinkingDisclosure auto-expands during active thinking, auto-collapses on answer, and honors manual toggle', async () => {
  const view = await render(
    <ThinkingDisclosure
      thinking="先分析约束条件。"
      streaming={true}
      hasContent={false}
      hasToolSteps={false}
      interrupted={false}
    />,
  )

  const details = view.container.querySelector('details')!
  await expect.element(page.getByText('正在思考…')).toBeVisible()
  expect(details.open).toBe(true)

  await view.rerender(
    <ThinkingDisclosure
      thinking="先分析约束条件。"
      streaming={true}
      hasContent={true}
      hasToolSteps={false}
      interrupted={false}
    />,
  )
  await expect.element(page.getByText('思考过程', { exact: true })).toBeVisible()
  expect(details.open).toBe(false)

  await page.getByText('思考过程', { exact: true }).click()
  expect(details.open).toBe(true)

  await view.rerender(
    <ThinkingDisclosure
      thinking="先分析约束条件。"
      streaming={false}
      hasContent={false}
      hasToolSteps={false}
      interrupted={true}
    />,
  )
  await expect.element(page.getByText('思考过程（未完成）', { exact: true })).toBeVisible()
  expect(details.open).toBe(true)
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
