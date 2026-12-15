import { useState } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { Message, ThinkingLevel } from '@/api'
import { ProcessRail } from '@/features/chat/components/ProcessRail'
import { TurnDeliverables } from '@/features/chat/components/TurnDeliverables'
import { collectSessionArtifacts } from '@/features/workbench'
import { ThinkingLevelPicker } from '@/features/models/components/ThinkingLevelPicker'
import { platform } from '@/platform'
import { openChatApp, send } from './chat-stream-helpers'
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

  const menu = page.getByRole('menu', { name: '思考等级' })
  await expect.element(menu).toBeVisible()

  const mediumOption = menu
    .getByRole('menuitemradio', { name: '中 均衡推荐', exact: true })
    .element()
  const highOption = menu.getByRole('menuitemradio', { name: '高 深入分析', exact: true }).element()
  expect(window.getComputedStyle(mediumOption, '::before').content).toBe('none')
  const mediumIndicator = mediumOption.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  const highIndicator = highOption.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  expect(mediumIndicator.querySelector('svg')).not.toBeNull()
  expect(highIndicator.querySelector('svg')).toBeNull()
  await expect.poll(() => Math.round(mediumIndicator.getBoundingClientRect().width)).toBe(16)
  await expect.poll(() => Math.round(highIndicator.getBoundingClientRect().width)).toBe(16)
  expect(
    Math.abs(
      mediumOption
        .querySelector<HTMLElement>('[data-slot="thinking-picker-hint"]')!
        .getBoundingClientRect().right -
        highOption
          .querySelector<HTMLElement>('[data-slot="thinking-picker-hint"]')!
          .getBoundingClientRect().right,
    ),
  ).toBeLessThanOrEqual(1)

  const composerRect = document.querySelector('.composer')!.getBoundingClientRect()
  const menuRect = menu.element().getBoundingClientRect()
  expect(menuRect.bottom).toBeLessThanOrEqual(composerRect.top - 4)

  await userEvent.keyboard('{End}{ArrowUp}{Enter}')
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

test('ProcessRail renders overflow-aware thinking peephole, stabilizes header anchor, auto-collapses on answer, and restores multi-round active thinking', async () => {
  const shortStartedAt = new Date(Date.now() - 2000).toISOString()
  const longStartedAt = new Date(Date.now() - 82_000).toISOString()
  const shortThinking = '**先分析约束条件**\n- 检查 `use-run-stream.ts`'
  const longThinking = [
    '**先分析约束条件**',
    '- 检查 `use-run-stream.ts` 中的事件归约与断开重连快照覆盖逻辑',
    '- 核对 `ProcessRail.tsx` 在流式计时器宽度增长时标题主槽位是否产生位移',
    '- 验证 1–2 行短思考不会触发顶部渐隐遮罩，长思考自动滚动后才柔化顶边',
    '- 核对用户手动上滚回看时暂停自动跟随并浮出回到最新思考胶囊',
    '- 最后确认收起态产物快览条与过程头解耦，不会在展开或收起时顶动兄弟行',
  ].join('\n')

  const view = await render(
    <div style={{ width: 520 }}>
      <ProcessRail
        messageId="msg-1"
        thinking={shortThinking}
        process={[
          {
            kind: 'thinking',
            id: 't-1',
            text: shortThinking,
            startedAt: shortStartedAt,
            active: true,
          },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )

  const header = page.getByRole('button', { name: /正在思考/ })
  await expect.element(header).toBeVisible()
  await expect.element(header).toHaveAttribute('aria-expanded', 'true')
  // Short thinking stays crisp with no top fade mask and no redundant expand toggle.
  await expect
    .poll(() => document.querySelector('.process-thinking-stream')?.getAttribute('data-fade-top'))
    .toBeNull()
  await expect
    .element(page.getByRole('button', { name: '展开全文', exact: true }))
    .not.toBeInTheDocument()

  const mainBeforeLeft = document
    .querySelector<HTMLElement>('[data-slot="process-header-main"]')!
    .getBoundingClientRect().left

  // Overflowing thinking enables top fade + expand toggle, and elapsed growth (2s -> 1m 22s) never shifts the header title.
  await view.rerender(
    <div style={{ width: 520 }}>
      <ProcessRail
        messageId="msg-1"
        thinking={longThinking}
        process={[
          {
            kind: 'thinking',
            id: 't-1',
            text: longThinking,
            startedAt: longStartedAt,
            active: true,
          },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )
  await expect
    .poll(() => document.querySelector('.process-thinking-stream')?.getAttribute('data-fade-top'))
    .toBe('true')
  const mainAfterLeft = document
    .querySelector<HTMLElement>('[data-slot="process-header-main"]')!
    .getBoundingClientRect().left
  expect(Math.abs(mainAfterLeft - mainBeforeLeft)).toBeLessThanOrEqual(1)

  await expect.element(page.getByRole('button', { name: '展开全文', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '展开全文', exact: true }).click()
  await expect.element(page.getByRole('button', { name: '收起预览', exact: true })).toBeVisible()

  await view.rerender(
    <div style={{ width: 520 }}>
      <ProcessRail
        messageId="msg-1"
        thinking={shortThinking}
        process={[
          {
            kind: 'thinking',
            id: 't-1',
            text: shortThinking,
            startedAt: shortStartedAt,
            durationMs: 4200,
          },
        ]}
        streaming={true}
        hasContent={true}
        interrupted={false}
      />
    </div>,
  )
  const receipt = page.getByRole('button', { name: /已思考 4 秒/ })
  await expect.element(receipt).toBeVisible()
  await expect.element(receipt).toHaveAttribute('aria-expanded', 'false')

  await receipt.click()
  await expect.element(receipt).toHaveAttribute('aria-expanded', 'true')
  await expect
    .element(page.getByRole('region', { name: '思考过程内容' }).getByText('use-run-stream.ts'))
    .toBeVisible()

  // Multi-round workflow after a tool step collapses round 01 and opens round 02 in the bottom active card.
  await view.rerender(
    <div style={{ width: 520 }}>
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
            startedAt: shortStartedAt,
            active: true,
          },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )
  await expect.element(page.getByText('01', { exact: true })).toBeVisible()
  await expect.element(page.getByText('02', { exact: true })).toBeVisible()
  await expect.element(page.getByText('第二轮深入推理', { exact: true })).toBeVisible()
  await expect.element(page.getByText(/已确认根因/)).toBeVisible()
})

test('ProcessRail prevents overflow on long failed read paths, wraps failed command logs, and opens full log in inspector', async () => {
  const longPath =
    'packages/agent-runtime/src/workspace/internal/deep-nested/verification-snapshot-helpers.test.mts'
  const readStep = {
    tool: 'read_file' as const,
    path: longPath,
    status: 'failed' as const,
    summary: '无法访问工作区条目',
    durationMs: 420,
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

  const header = page.getByRole('button', { name: /已完成 1 个步骤/ })
  await expect.element(header).toHaveAttribute('data-tone', 'neutral')
  await header.click()
  await page.getByRole('button', { name: /01/ }).click()
  const detailList = document.querySelector<HTMLElement>('[data-slot="process-reads-detail"]')!
  expect(detailList).not.toBeNull()
  expect(detailList.scrollWidth).toBeLessThanOrEqual(detailList.clientWidth + 1)
  expect(detailList.textContent).toContain('verification-snapshot-helpers.test.mts')

  // Verify reads detail tree indents along the parent icon centerline (8.5px) and aligns duration right-edge with the parent reads row.
  const readsGroupBtn = document.querySelector<HTMLElement>(
    '[data-slot="process-reads-group"] > .process-item-row',
  )!
  const readsGroupIcon = readsGroupBtn.querySelector<HTMLElement>('.process-item-icon')!
  const readsGroupTime = readsGroupBtn.querySelector<HTMLElement>('.process-time')!
  const readEntry = detailList.querySelector<HTMLElement>('.process-read-entry')!
  const readEntryTime = readEntry.querySelector<HTMLElement>('.process-time')!
  const iconCenterX =
    readsGroupIcon.getBoundingClientRect().left + readsGroupIcon.getBoundingClientRect().width / 2
  expect(
    Math.abs(detailList.getBoundingClientRect().left - (iconCenterX - 0.5)),
  ).toBeLessThanOrEqual(1.5)
  const readsGroupLabel = readsGroupIcon.nextElementSibling as HTMLElement
  expect(
    Math.abs(
      readEntry.firstElementChild!.getBoundingClientRect().left -
        readsGroupLabel.getBoundingClientRect().left,
    ),
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(
      readEntry.firstElementChild!.getBoundingClientRect().left -
        readsGroupIcon.getBoundingClientRect().left -
        22,
    ),
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(
      readEntryTime.getBoundingClientRect().right - readsGroupTime.getBoundingClientRect().right,
    ),
  ).toBeLessThanOrEqual(1)

  const onInspectArtifact = vi.fn()
  const failedCmdStep = {
    tool: 'run_command' as const,
    path: '.',
    status: 'failed' as const,
    summary: '退出码 1',
    durationMs: 1800,
    command: { program: 'pnpm', args: ['test'] },
    output:
      'RUN vitest\nFAIL apps/web/test/thinking-ui.test.tsx\nAssertionError: expected 0 to be 1 in very-long-unbroken-error-identifier-token-check\nELIFECYCLE Command failed with exit code 1.\n[输出已截断]',
  }
  const artifactsById = new Map([
    [
      'msg-cmd-fail:1',
      {
        id: 'msg-cmd-fail:1',
        messageId: 'msg-cmd-fail',
        turnNumber: 1,
        stepIndex: 1,
        step: failedCmdStep,
        presentation: 'command' as const,
        kind: 'command' as const,
        tool: 'run_command' as const,
        title: 'pnpm',
        path: '.',
        status: 'failed' as const,
        summary: '退出码 1',
        pending: false,
        command: failedCmdStep.command,
        output: failedCmdStep.output,
      },
    ],
  ])

  await view.rerender(
    <div style={{ width: 380 }}>
      <ProcessRail
        messageId="msg-cmd-fail"
        steps={[readStep, failedCmdStep]}
        process={[
          { kind: 'thinking', id: 't-align', text: '分析测试失败原因', durationMs: 2400 },
          { kind: 'tool', stepIndex: 0 },
          { kind: 'tool', stepIndex: 1 },
        ]}
        streaming={false}
        hasContent={false}
        interrupted={true}
        artifactsById={artifactsById}
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )
  const failHeader = page.getByRole('button', { name: /已完成 1 个步骤.*2 处报错/ })
  await expect.element(failHeader).toHaveAttribute('data-tone', 'danger')

  // Expanding settled view & round reveals failed command inline log panel (filtering ELIFECYCLE) + top-right 完整日志 ↗.
  await failHeader.click()
  await page.getByRole('button', { name: /01.*分析测试失败原因/ }).click()
  const cmdLog = document.querySelector<HTMLElement>('[data-slot="process-cmd-log"]')!
  expect(cmdLog).not.toBeNull()
  expect(cmdLog.textContent).toContain('AssertionError: expected 0 to be 1')
  expect(cmdLog.textContent).not.toContain('ELIFECYCLE')
  expect(cmdLog.scrollWidth).toBeLessThanOrEqual(cmdLog.clientWidth + 1)

  const errLine = cmdLog.querySelector<HTMLElement>('[data-err="true"]')!
  expect(errLine).not.toBeNull()
  expect(getComputedStyle(errLine).whiteSpace).toBe('pre-wrap')

  await page.getByRole('button', { name: '完整日志', exact: true }).click()
  expect(onInspectArtifact).toHaveBeenCalledWith('msg-cmd-fail:1')
})

test('TurnDeliverables renders pure file modifications only, aligns total stats, bounds long lists, and fits 380px', async () => {
  const makeDiff = (path: string, addedLines = 2) =>
    [
      `--- ${path}`,
      `+++ ${path}`,
      `@@ -1,1 +1,${addedLines} @@`,
      '-old',
      ...Array.from({ length: addedLines }, (_, index) => `+line-${index}`),
    ].join('\n')
  const longPath =
    'apps/web/src/features/chat/components/very-long-nested-directory/TurnDeliverablesPanel.tsx'

  // Commands & MCP without completed file changes keep post-reply area completely clean (even if a command failed).
  const pureProcessMessage: Message = {
    id: 'msg-dlv-clean',
    role: 'assistant',
    content: '已运行测试并核对文档。',
    createdAt: '2026-12-08T10:00:00.000Z',
    status: 'complete',
    toolSteps: [
      {
        tool: 'run_command',
        path: '.',
        status: 'failed',
        summary: '退出码 1',
        command: { program: 'pnpm', args: ['test'] },
      },
      {
        tool: 'mcp_tool',
        status: 'completed',
        mcp: { serverId: 'srv-1', serverName: 'Docs', toolName: 'search' },
      },
    ],
  }
  const pureArtifacts = collectSessionArtifacts([pureProcessMessage])
  const onInspectArtifact = vi.fn()
  const view = await render(
    <div style={{ width: 700 }}>
      <TurnDeliverables
        messageId={pureProcessMessage.id}
        steps={pureProcessMessage.toolSteps}
        streaming={false}
        artifactsById={new Map(pureArtifacts.map((item) => [item.id, item]))}
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )
  expect(document.querySelector('[data-slot="deliverables"]')).toBeNull()

  // <= 5 files render directly with no expand button.
  const fiveFilesMessage: Message = {
    id: 'msg-dlv-five',
    role: 'assistant',
    content: '修改了 5 个文件。',
    createdAt: '2026-12-08T10:00:00.000Z',
    status: 'complete',
    toolSteps: ['a', 'b', 'c', 'd', 'e'].map((name) => ({
      tool: 'edit_file' as const,
      path: `src/${name}.ts`,
      status: 'completed' as const,
      appliedDiff: makeDiff(`src/${name}.ts`),
    })),
  }
  const fiveArtifacts = collectSessionArtifacts([fiveFilesMessage])
  await view.rerender(
    <div style={{ width: 700 }}>
      <TurnDeliverables
        messageId={fiveFilesMessage.id}
        steps={fiveFilesMessage.toolSteps}
        streaming={false}
        artifactsById={new Map(fiveArtifacts.map((item) => [item.id, item]))}
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )
  await expect.element(page.getByText('修改了 5 个文件', { exact: true })).toBeVisible()
  expect(page.getByRole('button', { name: /展开其余/ }).query()).toBeNull()

  // Long list (13 unique files) + commands & MCP (must be excluded from pure-file deliverables).
  const manyFileSteps = [
    {
      tool: 'edit_file' as const,
      path: 'src/tiny-1.ts',
      status: 'completed' as const,
      appliedDiff: makeDiff('src/tiny-1.ts', 1),
    },
    {
      tool: 'create_file' as const,
      path: 'src/big-core.ts',
      status: 'completed' as const,
      appliedDiff: makeDiff('src/big-core.ts', 10),
    },
    {
      tool: 'edit_file' as const,
      path: 'src/big-core.ts',
      status: 'completed' as const,
      appliedDiff: makeDiff('src/big-core.ts', 2),
    },
    {
      tool: 'edit_file' as const,
      path: longPath,
      status: 'completed' as const,
      appliedDiff: makeDiff(longPath, 8),
    },
    {
      tool: 'delete_file' as const,
      path: 'src/removed.ts',
      status: 'completed' as const,
      appliedDiff: makeDiff('src/removed.ts', 0),
    },
    ...Array.from({ length: 9 }, (_, index) => ({
      tool: 'edit_file' as const,
      path: `src/module-${index + 1}.ts`,
      status: 'completed' as const,
      appliedDiff: makeDiff(`src/module-${index + 1}.ts`, index < 2 ? 6 - index : 1),
    })),
    {
      tool: 'run_command' as const,
      path: '.',
      status: 'failed' as const,
      summary: '退出码 1',
      durationMs: 320,
      command: { program: 'pnpm', args: ['run', 'check'] },
      output: 'ERROR\nTypeError: missing export',
    },
    {
      tool: 'mcp_tool' as const,
      status: 'completed' as const,
      mcp: { serverId: 'srv-1', serverName: 'workspace-docs-mcp', toolName: 'search_ok' },
    },
  ]
  const multiMessage: Message = {
    id: 'msg-dlv-multi',
    role: 'assistant',
    content: '已完成多文件重构。',
    createdAt: '2026-12-08T10:00:00.000Z',
    status: 'complete',
    toolSteps: manyFileSteps,
  }
  const artifacts = collectSessionArtifacts([multiMessage])
  const artifactsById = new Map(artifacts.map((item) => [item.id, item]))

  await view.rerender(
    <div style={{ width: 700 }}>
      <TurnDeliverables
        messageId={multiMessage.id}
        steps={multiMessage.toolSteps}
        streaming={false}
        artifactsById={artifactsById}
        selectedArtifactId="msg-dlv-multi:1"
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )

  const region = page.getByRole('region', { name: '本轮文件修改' })
  await expect.element(region).toBeVisible()
  await expect.element(region.getByText('修改了 13 个文件', { exact: true })).toBeVisible()
  // Commands and MCP calls never duplicate inside pure-file deliverables.
  await expect.element(region.getByText(/run check/)).not.toBeInTheDocument()
  await expect.element(region.getByText(/search_ok/)).not.toBeInTheDocument()

  // Selecting an earlier revision of a merged file keeps the merged row highlighted.
  const bigCoreBtn = region.getByRole('button', { name: /src\/big-core\.ts/ })
  await expect.element(bigCoreBtn).toHaveAttribute('data-selected', 'true')
  await bigCoreBtn.click()
  expect(onInspectArtifact).toHaveBeenCalledWith('msg-dlv-multi:2')

  // Priority + line-count sort surfaces deleted file and largest diffs inside the initial 5 visible rows.
  const initialFileButtons = Array.from(
    region.element().querySelectorAll<HTMLButtonElement>('[data-slot="deliverables-file-row"]'),
  )
  expect(initialFileButtons).toHaveLength(5)
  expect(initialFileButtons[0]?.textContent).toContain('removed.ts')
  expect(initialFileButtons[1]?.textContent).toContain('big-core.ts')
  expect(initialFileButtons[2]?.textContent).toContain('TurnDeliverablesPanel.tsx')
  // Every file row renders a Symbol Icons SVG.
  expect(initialFileButtons[0]?.querySelector('.process-item-icon svg')).not.toBeNull()

  // Expanding >5 files switches the file list into a bounded scroll container while keeping collapse button pinned below.
  const moreBtn = region.getByRole('button', { name: '展开其余 8 个文件', exact: true })
  await expect.element(moreBtn).toBeVisible()
  await moreBtn.click()
  const scrollList = region
    .element()
    .querySelector<HTMLElement>('[data-slot="deliverables-list"][data-scrollable="true"]')!
  expect(scrollList).not.toBeNull()
  expect(scrollList.querySelectorAll('[data-slot="deliverables-file-row"]')).toHaveLength(13)
  expect(getComputedStyle(scrollList).overflowY).toBe('auto')
  expect(scrollList.clientHeight).toBeLessThanOrEqual(300)
  expect(scrollList.scrollHeight).toBeGreaterThan(scrollList.clientHeight)
  const collapseListBtn = region.getByRole('button', { name: '收起文件列表', exact: true })
  await expect.element(collapseListBtn).toBeVisible()
  expect(scrollList.contains(collapseListBtn.element())).toBe(false)

  // Narrow 380px container triggers @container dlv-wrap adaptation with zero horizontal overflow.
  await view.rerender(
    <div style={{ width: 380 }}>
      <TurnDeliverables
        messageId={multiMessage.id}
        steps={multiMessage.toolSteps}
        streaming={false}
        artifactsById={artifactsById}
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )
  const card = document.querySelector<HTMLElement>('[data-slot="deliverables"]')!
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1)
  const dirSpan = card.querySelector<HTMLElement>('[data-slot="smart-path-dir"]')!
  expect(getComputedStyle(dirSpan).display).toBe('none')

  // Streaming turn hides TurnDeliverables to avoid duplicating the open live ProcessRail.
  await view.rerender(
    <div style={{ width: 640 }}>
      <TurnDeliverables
        messageId={multiMessage.id}
        steps={multiMessage.toolSteps}
        streaming={true}
        artifactsById={artifactsById}
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )
  expect(document.querySelector('[data-slot="deliverables"]')).toBeNull()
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

test('ProcessRail renders concurrent read steps stably and shows merged wall-clock duration', async () => {
  const processEntries = [
    { kind: 'tool' as const, stepIndex: 0 },
    { kind: 'tool' as const, stepIndex: 1 },
    { kind: 'tool' as const, stepIndex: 2 },
  ]

  const view = await render(
    <div style={{ width: 520 }}>
      <ProcessRail
        messageId="msg-parallel"
        steps={[
          {
            tool: 'read_file',
            path: 'src/slow.ts',
            status: 'running',
            startedAt: '2026-12-09T10:00:00.000Z',
          },
          {
            tool: 'search_text',
            path: 'src',
            input: { query: 'semaphore' },
            status: 'completed',
            summary: '3 处匹配',
            startedAt: '2026-12-09T10:00:00.100Z',
            durationMs: 1200,
          },
          {
            tool: 'read_file',
            path: 'src/second.ts',
            status: 'running',
            startedAt: '2026-12-09T10:00:00.200Z',
          },
        ]}
        process={processEntries}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )

  await expect
    .element(page.getByRole('button', { name: /^正在并行查阅 2 处（1\/3）/ }))
    .toBeVisible()

  const headerMainBefore = document
    .querySelector<HTMLElement>('[data-slot="process-header-main"]')!
    .getBoundingClientRect().left

  // Step 2 completes while step 0 is still running; active round header stays anchor-stable.
  await view.rerender(
    <div style={{ width: 520 }}>
      <ProcessRail
        messageId="msg-parallel"
        steps={[
          {
            tool: 'read_file',
            path: 'src/slow.ts',
            status: 'running',
            startedAt: '2026-12-09T10:00:00.000Z',
          },
          {
            tool: 'search_text',
            path: 'src',
            input: { query: 'semaphore' },
            status: 'completed',
            summary: '3 处匹配',
            startedAt: '2026-12-09T10:00:00.100Z',
            durationMs: 1200,
          },
          {
            tool: 'read_file',
            path: 'src/second.ts',
            status: 'completed',
            summary: '60 行',
            startedAt: '2026-12-09T10:00:00.200Z',
            durationMs: 1800,
          },
        ]}
        process={processEntries}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )

  await expect.element(page.getByRole('button', { name: /^正在读取 src\/slow\.ts/ })).toBeVisible()
  const headerEl = document.querySelector<HTMLElement>('[data-slot="process-header"]')!
  const headerMainAfter = document
    .querySelector<HTMLElement>('[data-slot="process-header-main"]')!
    .getBoundingClientRect().left
  expect(Math.abs(headerMainAfter - headerMainBefore)).toBeLessThanOrEqual(1)
  expect(headerEl.scrollWidth).toBeLessThanOrEqual(headerEl.clientWidth + 1)

  // All 3 finish with overlapping windows: [0, 2400] ∪ [100, 1300] ∪ [200, 2000] = 2400ms -> "2.4s" (not naive sum 5400ms).
  await view.rerender(
    <div style={{ width: 520 }}>
      <ProcessRail
        messageId="msg-parallel"
        steps={[
          {
            tool: 'read_file',
            path: 'src/slow.ts',
            status: 'completed',
            summary: '120 行',
            startedAt: '2026-12-09T10:00:00.000Z',
            durationMs: 2400,
          },
          {
            tool: 'search_text',
            path: 'src',
            input: { query: 'semaphore' },
            status: 'completed',
            summary: '3 处匹配',
            startedAt: '2026-12-09T10:00:00.100Z',
            durationMs: 1200,
          },
          {
            tool: 'read_file',
            path: 'src/second.ts',
            status: 'completed',
            summary: '60 行',
            startedAt: '2026-12-09T10:00:00.200Z',
            durationMs: 1800,
          },
        ]}
        process={processEntries}
        streaming={false}
        hasContent={true}
        interrupted={false}
      />
    </div>,
  )

  await expect.element(page.getByRole('button', { name: /已完成 1 个步骤/ })).toBeVisible()
  expect(
    document.querySelector('[data-slot="process-header"] [data-slot="process-duration"]')
      ?.textContent,
  ).toBe('2.4s')
})

test('sends default medium thinkingLevel, excludes thinking text when copying, and switches mid-conversation to high', async () => {
  const originalCopy = platform.copyText
  const copied: string[] = []
  platform.copyText = (text) => {
    copied.push(text)
    return Promise.resolve()
  }
  try {
    const { api } = await openChatApp((mock) => {
      mock.setThinkingLevels(['off', 'low', 'medium', 'high', 'xhigh'])
      mock.appendNextThinking('先拆解问题，再检查边界条件。')
      mock.appendNextDelta('这是最终结论。')
    })

    const thinkingTrigger = page.getByRole('button', { name: '选择思考等级', exact: true })
    await expect.element(thinkingTrigger).toHaveTextContent('中')

    await send('分析一段架构设计')
    const replies = page.getByRole('article', { name: '助手回复' })
    await expect.element(replies.first().getByText('这是最终结论。', { exact: true })).toBeVisible()
    expect(api.lastRequest?.thinkingLevel).toBe('medium')

    await replies.first().getByRole('button', { name: '复制回复' }).click()
    expect(copied).toEqual(['这是最终结论。'])

    await thinkingTrigger.click()
    await page
      .getByRole('menu', { name: '思考等级', exact: true })
      .getByRole('menuitemradio', { name: /高.*深入分析/ })
      .click()
    await expect.element(thinkingTrigger).toHaveTextContent('高')
    expect(replies.elements()).toHaveLength(1)

    api.appendNextThinking('第二次更高强度的推理。')
    api.appendNextDelta('第二轮回答。')
    await send('继续深入')
    await expect.element(replies.nth(1).getByText('第二轮回答。', { exact: true })).toBeVisible()
    expect(api.lastRequest?.thinkingLevel).toBe('high')
  } finally {
    platform.copyText = originalCopy
  }
})

test('ProcessRail integrates inline file/command approval, folds older steps, and truncates settled long interjections without overflow', async () => {
  const onDecide = vi.fn().mockResolvedValue(true)
  const onInspect = vi.fn()
  const approvalDiff =
    '--- src/auth.ts\n+++ src/auth.ts\n@@ -1,2 +1,2 @@\n-const ttl = 10\n+const ttl = 60\n'
  const approvalStep = {
    tool: 'edit_file' as const,
    path: 'src/auth.ts',
    status: 'waiting_approval' as const,
    approval: { id: 'app-inline-1', diff: approvalDiff },
  }
  const approvalMsg: Message = {
    id: 'msg-inline',
    role: 'assistant',
    content: '',
    createdAt: '2026-12-13T10:00:00.000Z',
    status: 'streaming',
    toolSteps: [approvalStep],
  }
  const approvalArtifacts = new Map(
    collectSessionArtifacts([approvalMsg]).map((item) => [item.id, item]),
  )

  const view = await render(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId={approvalMsg.id}
        steps={[approvalStep]}
        process={[
          { kind: 'note', id: 'n-app', text: '调整令牌有效期并等待审批' },
          { kind: 'tool', stepIndex: 0 },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
        artifactsById={approvalArtifacts}
        inspectorFocusedPending={false}
        decideApproval={onDecide}
        onInspectArtifact={onInspect}
      />
    </div>,
  )

  const expectAligned = (a: number, b: number, tolerance = 1) =>
    expect(Math.abs(a - b)).toBeLessThanOrEqual(tolerance)
  const leftOf = (el: Element) => el.getBoundingClientRect().left
  const rightOf = (el: Element) => el.getBoundingClientRect().right
  const centerXOf = (el: Element) => {
    const rect = el.getBoundingClientRect()
    return rect.left + rect.width / 2
  }

  // Integrated inline approval keeps the action row and single amber sub-card flush with the round title axis (zero extra indent layer).
  const approvalFooter = page.getByRole('region', { name: '待审批操作' })
  await expect.element(approvalFooter).toBeVisible()
  await expect.element(page.getByText('const ttl = 60')).toBeVisible()
  const approvalActionRow = document.querySelector<HTMLElement>(
    '[data-slot="process-approval-row"]',
  )!
  const approvalActionIcon = approvalActionRow.querySelector<HTMLElement>('.process-item-icon')!
  const approvalCard = document.querySelector<HTMLElement>('[data-slot="process-approval-card"]')!
  const approvalRoundTitle = document.querySelector<HTMLElement>(
    '[data-slot="process-active-head"] .process-round-idx',
  )!.nextElementSibling as HTMLElement
  expectAligned(leftOf(approvalActionIcon), leftOf(approvalRoundTitle))
  expectAligned(leftOf(approvalCard), leftOf(approvalActionIcon))
  await approvalFooter.getByRole('button', { name: '批准并写入', exact: true }).click()
  expect(onDecide).toHaveBeenCalledWith('approve')

  // Command approval displays command exactly once (no duplicate $ cmd preview box) and consistent 批准并执行 button.
  const cmdApprovalStep = {
    tool: 'run_command' as const,
    path: 'apps/server',
    status: 'waiting_approval' as const,
    approval: {
      id: 'app-cmd-1',
      program: 'pnpm',
      args: ['run', 'test:server', '--grep', 'retry'],
    },
  }
  const cmdApprovalMsg: Message = {
    id: 'msg-cmd-app',
    role: 'assistant',
    content: '',
    createdAt: '2026-12-13T10:00:00.000Z',
    status: 'streaming',
    toolSteps: [cmdApprovalStep],
  }
  const cmdArtifacts = new Map(
    collectSessionArtifacts([cmdApprovalMsg]).map((item) => [item.id, item]),
  )
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId={cmdApprovalMsg.id}
        steps={[cmdApprovalStep]}
        process={[
          { kind: 'note', id: 'n-cmd', text: '运行服务端定向测试' },
          { kind: 'tool', stepIndex: 0 },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
        artifactsById={cmdArtifacts}
        inspectorFocusedPending={false}
        decideApproval={onDecide}
        onInspectArtifact={onInspect}
      />
    </div>,
  )
  const activeCard = document.querySelector<HTMLElement>('[data-slot="process-active-round"]')!
  const cmdMatches = activeCard.textContent?.match(/pnpm run test:server --grep retry/g) ?? []
  expect(cmdMatches).toHaveLength(1)
  await expect.element(approvalFooter.getByText(/工作目录：apps\/server/)).toBeVisible()
  await expect
    .element(approvalFooter.getByRole('button', { name: '详情', exact: true }))
    .toBeVisible()
  await expect
    .element(approvalFooter.getByRole('button', { name: '批准并执行', exact: true }))
    .toBeVisible()

  // MCP tool approval shares the exact same unified shell: collapsible parameter preview + unified footer with 详情 & 批准并调用.
  const mcpMeta = {
    serverId: 'srv-local',
    serverName: 'Workspace Tools',
    toolName: 'inspect_bundle',
    argsPreview: '{"checkDevLeak": true}',
  }
  const mcpApprovalStep = {
    tool: 'mcp_tool' as const,
    status: 'waiting_approval' as const,
    mcp: mcpMeta,
    approval: { id: 'app-mcp-1', mcp: mcpMeta },
  }
  const mcpApprovalMsg: Message = {
    id: 'msg-mcp-app',
    role: 'assistant',
    content: '',
    createdAt: '2026-12-13T10:00:00.000Z',
    status: 'streaming',
    toolSteps: [mcpApprovalStep],
  }
  const mcpArtifacts = new Map(
    collectSessionArtifacts([mcpApprovalMsg]).map((item) => [item.id, item]),
  )
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId={mcpApprovalMsg.id}
        steps={[mcpApprovalStep]}
        process={[
          { kind: 'thinking', id: 't-mcp', text: '调用本地工具检查产物泄露', durationMs: 280 },
          { kind: 'tool', stepIndex: 0 },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
        artifactsById={mcpArtifacts}
        inspectorFocusedPending={false}
        decideApproval={onDecide}
        onInspectArtifact={onInspect}
      />
    </div>,
  )
  // Single-line thinking identical to the derived step title does not repeat verbatim under the step header.
  expect(document.querySelector('[data-slot="round-thinking-summary"]')).toBeNull()
  const mcpRow = document.querySelector<HTMLButtonElement>('[data-slot="process-approval-row"]')!
  expect(mcpRow.getAttribute('aria-expanded')).toBe('true')
  await expect.element(page.getByText('{"checkDevLeak": true}')).toBeVisible()
  await expect
    .element(approvalFooter.getByRole('button', { name: '批准并调用', exact: true }))
    .toBeVisible()
  mcpRow.click()
  await expect.element(mcpRow).toHaveAttribute('aria-expanded', 'false')
  await expect.element(page.getByText('{"checkDevLeak": true}')).not.toBeInTheDocument()
  await expect.element(approvalFooter).toBeVisible()

  // When Inspector focuses the pending approval, sticky footer yields quietly without duplicate buttons.
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId={approvalMsg.id}
        steps={[approvalStep]}
        process={[
          { kind: 'note', id: 'n-app', text: '调整令牌有效期并等待审批' },
          { kind: 'tool', stepIndex: 0 },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
        artifactsById={approvalArtifacts}
        inspectorFocusedPending={true}
        decideApproval={onDecide}
        onInspectArtifact={onInspect}
      />
    </div>,
  )
  await expect.element(approvalFooter.getByText(/工作台正聚焦待审批项/)).toBeVisible()
  await expect
    .element(approvalFooter.getByRole('button', { name: '批准并写入', exact: true }))
    .not.toBeInTheDocument()

  // Long workflow (>5 rounds) folds earliest rounds into 更早的 3 个步骤, and auto-collapses into V4 settled summary once prose begins.
  const longSteps = Array.from({ length: 6 }, (_, index) => ({
    tool: index === 5 ? ('run_command' as const) : ('edit_file' as const),
    path: index === 5 ? '.' : `src/part-${index + 1}.ts`,
    status: index === 5 ? ('applying' as const) : ('completed' as const),
    durationMs: 1200,
    ...(index === 5
      ? { command: { program: 'pnpm', args: ['test'] }, output: 'RUN vitest\nPASS 10 tests' }
      : {
          appliedDiff: `--- src/part-${index + 1}.ts\n+++ src/part-${index + 1}.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n`,
        }),
  }))
  const longSteerText =
    '这是一段非常长的用户直接插话说明，用于验证在收起状态下超长单行文本会安全截断，绝对不会把 560px 外层容器横向撑爆或引发页面水平滚动条出现。'
  const longProcess = [
    ...longSteps.slice(0, 5).flatMap((_, index) => [
      { kind: 'note' as const, id: `n-long-${index}`, text: `阶段 ${index + 1}` },
      { kind: 'tool' as const, stepIndex: index },
    ]),
    { kind: 'steer' as const, id: 's-long', text: longSteerText, delivery: 'immediate' as const },
    { kind: 'note' as const, id: 'n-long-5', text: '阶段 6' },
    { kind: 'tool' as const, stepIndex: 5 },
  ]

  const onLiveApprovalVisibility = vi.fn()
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-long-flow"
        steps={longSteps}
        process={longProcess}
        streaming={true}
        hasContent={false}
        interrupted={false}
        onPendingApprovalVisibilityChange={onLiveApprovalVisibility}
      />
    </div>,
  )
  const liveHeader = document.querySelector<HTMLButtonElement>('[data-slot="process-header"]')!
  expect(liveHeader.getAttribute('aria-expanded')).toBe('true')
  await expect.element(page.getByRole('button', { name: /正在执行 · 第 6 步/ })).toBeVisible()
  expect(
    liveHeader.querySelector('[data-slot="process-duration"]')?.textContent?.trim(),
  ).toBeTruthy()
  const liveHeaderMain = liveHeader.querySelector<HTMLElement>('[data-slot="process-header-main"]')!
  const liveHeaderLabel = liveHeaderMain.children[1] as HTMLElement
  const liveHeaderMainLeft = liveHeaderMain.getBoundingClientRect().left
  const liveHeaderChev = liveHeader.querySelector<SVGElement>('.process-chev')!

  const bundleToggle = page.getByRole('button', { name: /更早的 4 个步骤/ })
  await expect.element(bundleToggle).toBeVisible()
  const liveBundleChev = document.querySelector<SVGElement>('.process-earlier-btn .process-chev')!
  expectAligned(rightOf(liveBundleChev), rightOf(liveHeaderChev))
  await bundleToggle.click()
  await expect.element(page.getByText('阶段 1', { exact: true })).toBeVisible()
  const liveFirstRoundBtn = document.querySelector<HTMLButtonElement>(
    '[data-slot="process-live-rounds"] .process-round-past-btn',
  )!
  const liveFirstRoundIdx = liveFirstRoundBtn.querySelector<HTMLElement>('.process-round-idx')!
  const liveFirstRoundChev = liveFirstRoundBtn.querySelector<SVGElement>('.process-chev')!
  const liveActiveRound = document.querySelector<HTMLElement>('[data-slot="process-active-round"]')!
  const liveActiveHead = liveActiveRound.querySelector<HTMLButtonElement>(
    '[data-slot="process-active-head"]',
  )!
  const liveActiveIdx = liveActiveHead.querySelector<HTMLElement>('.process-round-idx')!
  const liveActiveTitle = liveActiveIdx.nextElementSibling as HTMLElement
  const liveActiveChev = liveActiveHead.querySelector<SVGElement>('.process-chev')!
  const liveActiveBody = liveActiveRound.querySelector<HTMLElement>(
    '[data-slot="process-active-body"]',
  )!
  const liveActiveActionIcon = liveActiveBody.querySelector<HTMLElement>('.process-item-icon')!
  const liveActiveActionChev = liveActiveBody.querySelector<SVGElement>('.process-chev')!
  expect(liveFirstRoundIdx.textContent).toBe('01')
  expect(liveActiveIdx.textContent).toBe('06')
  expectAligned(leftOf(liveFirstRoundIdx), leftOf(liveHeaderLabel))
  expectAligned(leftOf(liveActiveIdx), leftOf(liveFirstRoundIdx))
  expectAligned(leftOf(liveActiveActionIcon), leftOf(liveActiveTitle))
  expectAligned(rightOf(liveFirstRoundChev), rightOf(liveHeaderChev))
  expectAligned(rightOf(liveActiveChev), rightOf(liveHeaderChev))
  expectAligned(rightOf(liveActiveActionChev), rightOf(liveHeaderChev))
  expect(
    document.querySelector<HTMLElement>('[data-slot="process-rail"]')!.scrollWidth,
  ).toBeLessThanOrEqual(560 + 1)

  // User can manually collapse the live execution block; collapsed header surfaces current step title & steer preview without overflow.
  liveHeader.click()
  await expect.element(liveHeader).toHaveAttribute('aria-expanded', 'false')
  expect(document.querySelector('[data-slot="process-active-round"]')).toBeNull()
  expect(liveHeader.textContent).toContain('阶段 6')
  expect(document.querySelector('[data-slot="process-settled-steer"]')).not.toBeNull()

  // A new waiting_approval step automatically unfolds a manually collapsed live execution block.
  const waitingLongSteps = longSteps.map((step, index) =>
    index === 5
      ? {
          ...step,
          status: 'waiting_approval' as const,
          approval: { id: 'app-live-unfold', program: 'pnpm', args: ['test'] },
        }
      : step,
  )
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-long-flow"
        steps={waitingLongSteps}
        process={longProcess}
        streaming={true}
        hasContent={false}
        interrupted={false}
        onPendingApprovalVisibilityChange={onLiveApprovalVisibility}
      />
    </div>,
  )
  await expect.element(liveHeader).toHaveAttribute('aria-expanded', 'true')
  await expect.element(page.getByRole('button', { name: /等待确认 · 第 6 步/ })).toBeVisible()
  expect(document.querySelector('[data-slot="process-approval-card"]')).not.toBeNull()
  expect(document.querySelector('[data-slot="process-inline-approval"]')).not.toBeNull()

  // Explicitly collapsing again during pending approval notifies the bottom dock that inline approval is hidden.
  onLiveApprovalVisibility.mockClear()
  liveHeader.click()
  await expect.element(liveHeader).toHaveAttribute('aria-expanded', 'false')
  expect(onLiveApprovalVisibility).toHaveBeenCalledWith(false)

  // Once prose begins streaming, workflow auto-collapses into settled summary at the exact same horizontal anchor + single-line truncated interjection with zero horizontal overflow.
  const settledSteps = longSteps.map((step) => ({ ...step, status: 'completed' as const }))
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-long-flow"
        steps={settledSteps}
        process={longProcess}
        streaming={true}
        hasContent={true}
        interrupted={false}
      />
    </div>,
  )
  const settledHeader = document.querySelector<HTMLButtonElement>('[data-slot="process-header"]')!
  expect(settledHeader).toBe(liveHeader)
  expect(settledHeader.getAttribute('aria-expanded')).toBe('false')
  const settledRail = document.querySelector<HTMLElement>('[data-slot="process-rail"]')!
  expect(settledRail.scrollWidth).toBeLessThanOrEqual(560 + 1)
  const settledRailRect = settledRail.getBoundingClientRect()
  const settledHeaderRect = settledHeader.getBoundingClientRect()
  const settledHeaderMain = settledHeader.querySelector<HTMLElement>(
    '[data-slot="process-header-main"]',
  )!
  const settledHeaderIcon = settledHeaderMain.firstElementChild as HTMLElement
  const settledHeaderMainLeft = leftOf(settledHeaderMain)
  expectAligned(settledHeaderMainLeft, settledRailRect.left)
  expectAligned(settledHeaderMainLeft, liveHeaderMainLeft)
  expect(settledHeaderRect.right).toBeLessThanOrEqual(settledRailRect.right + 1)
  const settledSteer = document.querySelector<HTMLElement>('[data-slot="process-settled-steer"]')!
  expect(settledSteer).not.toBeNull()
  expect(settledSteer.scrollWidth).toBeLessThanOrEqual(settledSteer.clientWidth + 1)
  const settledIconCenterX = centerXOf(settledHeaderIcon)
  expectAligned(leftOf(settledSteer), settledIconCenterX - 0.5)

  // Clicking header expands all 6 rounds collapsed by default with interjection inline and no filter bar.
  settledHeader.click()
  await expect.element(page.getByText('阶段 6', { exact: true })).toBeVisible()
  expectAligned(leftOf(settledHeaderMain), settledHeaderMainLeft)
  const settledSummaryLabel = settledHeaderMain.children[1] as HTMLElement
  const settledRounds = document.querySelector<HTMLElement>('[data-slot="process-settled-rounds"]')!
  expectAligned(leftOf(settledRounds), settledIconCenterX - 0.5)
  const settledHeaderChev = settledHeader.querySelector<SVGElement>('.process-chev')!
  const firstPastRoundBtn =
    settledRounds.querySelector<HTMLButtonElement>('.process-round-past-btn')!
  const firstPastRoundIdx = firstPastRoundBtn.querySelector<HTMLElement>('.process-round-idx')!
  const firstPastRoundChev = firstPastRoundBtn.querySelector<SVGElement>('.process-chev')!
  expectAligned(leftOf(firstPastRoundIdx), leftOf(settledSummaryLabel))
  expectAligned(rightOf(firstPastRoundChev), rightOf(settledHeaderChev))

  // Expanding a nested round inside settled view keeps its body rail centered on its index, aligns child icons to parent title text (22px), and aligns deep action chevrons with the root header.
  const sixthRoundBtn =
    settledRounds.querySelectorAll<HTMLButtonElement>('.process-round-past-btn')[5]!
  sixthRoundBtn.click()
  await expect.element(page.getByText('pnpm test')).toBeVisible()
  const sixthRoundIdx = sixthRoundBtn.querySelector<HTMLElement>('.process-round-idx')!
  const sixthRoundTitle = sixthRoundIdx.nextElementSibling as HTMLElement
  const sixthRoundBody = sixthRoundBtn.nextElementSibling as HTMLElement
  expectAligned(leftOf(sixthRoundBody), centerXOf(sixthRoundIdx) - 0.5)
  const sixthActionIcon = sixthRoundBody.querySelector<HTMLElement>('.process-item-icon')!
  expectAligned(leftOf(sixthActionIcon), leftOf(sixthRoundTitle))
  const sixthActionChev = sixthRoundBody.querySelector<SVGElement>('.process-chev')!
  expectAligned(rightOf(sixthActionChev), rightOf(settledHeaderChev))
  expect(settledRail.scrollWidth).toBeLessThanOrEqual(560 + 1)
  expect(document.querySelector('[data-slot="process-filter-bar"]')).toBeNull()
})

test('ProcessRail reads detail keeps long search queries, paths, match counts, and dot-directories non-overlapping', async () => {
  const steps = [
    {
      tool: 'search_text' as const,
      path: '.agent-tmp/20261213T132023Z_test-web-timing_e27c/logs',
      input: {
        query: 'FAIL|Error|Test Files|Tests|Duration|timed out|failed|×',
        include: 'initial.log',
        regex: true,
      },
      status: 'completed' as const,
      summary: '28 处匹配',
      durationMs: 31,
    },
    {
      tool: 'read_file' as const,
      path: '.turbo/runs/3NQ8xC3iZK4LsMRnVXeYYwySPih.json',
      input: { startLine: 1, lineCount: 120 },
      status: 'completed' as const,
      summary: '120 行',
      durationMs: 12,
    },
    {
      tool: 'search_text' as const,
      path: '.turbo/runs',
      input: {
        query: '"taskId"|"duration"',
        include: '3NQ8xC3iZK4LsMRnVXeYYwySPih.json',
        regex: true,
      },
      status: 'completed' as const,
      summary: '52 处匹配',
      durationMs: 23,
    },
    {
      tool: 'read_file' as const,
      path: '.agent-tmp/20261213T132023Z_test-web-timing_e27c/run/initial.json',
      input: { startLine: 1, lineCount: 60 },
      status: 'completed' as const,
      summary: '60 行',
      durationMs: 11,
    },
  ]
  const process = [
    {
      kind: 'thinking' as const,
      id: 't-search',
      text: '**Searching targeted failure logs**',
      durationMs: 10_000,
    },
    ...steps.map((_, stepIndex) => ({ kind: 'tool' as const, stepIndex })),
  ]
  const railAt = (width: number) => (
    <div style={{ width }}>
      <ProcessRail
        messageId="msg-long-search"
        steps={steps}
        process={process}
        streaming={false}
        hasContent={true}
        interrupted={false}
      />
    </div>
  )
  const textRangeRect = (el: HTMLElement, start: number, end: number) => {
    const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range.getBoundingClientRect()
  }

  const view = await render(railAt(680))
  await page.getByRole('button', { name: /已完成 1 个步骤/ }).click()
  await page.getByRole('button', { name: /01.*Searching targeted failure logs/ }).click()
  await page.getByRole('button', { name: /查阅了 4 处/ }).click()

  const assertReadRowsHealthy = (minPrimaryWidth: number) => {
    const detailList = document.querySelector<HTMLElement>('[data-slot="process-reads-detail"]')!
    expect(detailList.scrollWidth).toBeLessThanOrEqual(detailList.clientWidth + 1)

    const groupTimeRight = document
      .querySelector<HTMLElement>(
        '[data-slot="process-reads-group"] > .process-item-row .process-time',
      )!
      .getBoundingClientRect().right
    const entries = Array.from(detailList.querySelectorAll<HTMLElement>('.process-read-entry'))
    expect(entries).toHaveLength(4)

    for (const entry of entries) {
      expect(entry.scrollWidth).toBeLessThanOrEqual(entry.clientWidth + 1)
      const timeRight = entry
        .querySelector<HTMLElement>('.process-time')!
        .getBoundingClientRect().right
      expect(Math.abs(timeRight - groupTimeRight)).toBeLessThanOrEqual(1)
    }

    for (const [rowIndex, queryPrefix, matchLabel] of [
      [0, '"FAIL|Error', '28 处匹配'],
      [2, '""taskId"', '52 处匹配'],
    ] as const) {
      const entry = entries[rowIndex]!
      const verb = Array.from(entry.querySelectorAll<HTMLElement>('span')).find(
        (el) => el.textContent === '搜索',
      )!
      const primary = entry.querySelector<HTMLElement>(`[title^='${queryPrefix}']`)!
      const meta = entry.querySelector<HTMLElement>('[data-slot="process-read-meta"]')!
      const matchEl = meta.querySelector<HTMLElement>(`[title='${matchLabel}']`)!
      const time = entry.querySelector<HTMLElement>('.process-time')!

      expect(primary.getBoundingClientRect().width).toBeGreaterThanOrEqual(minPrimaryWidth)
      expect(verb.getBoundingClientRect().right).toBeLessThanOrEqual(
        primary.getBoundingClientRect().left + 1,
      )
      expect(primary.getBoundingClientRect().right).toBeLessThanOrEqual(
        meta.getBoundingClientRect().left + 1,
      )
      expect(meta.getBoundingClientRect().right).toBeLessThanOrEqual(
        time.getBoundingClientRect().left + 1,
      )
      expect(matchEl.getBoundingClientRect().width).toBeGreaterThan(20)
      expect(matchEl.scrollWidth).toBeLessThanOrEqual(matchEl.clientWidth + 1)
    }

    // Dot-prefixed directories keep the leading '.' on the left (not bidi-flipped) and leave gap before line meta.
    const dotDir = entries[1]!.querySelector<HTMLElement>('[data-slot="smart-path-dir"]')!
    expect(dotDir.textContent).toBe('.turbo/runs')
    expect(textRangeRect(dotDir, 0, 1).left).toBeLessThan(textRangeRect(dotDir, 1, 2).left)
    const readFile = entries[1]!.querySelector<HTMLElement>('[data-slot="smart-path-file"]')!
    const readMeta = entries[1]!.querySelector<HTMLElement>('[data-slot="process-read-meta"]')!
    expect(readFile.getBoundingClientRect().right).toBeLessThanOrEqual(
      readMeta.getBoundingClientRect().left - 4,
    )

    const longDotDir = entries[3]!.querySelector<HTMLElement>('[data-slot="smart-path-dir"]')!
    const runStart = longDotDir.textContent.lastIndexOf('run')
    const runRect = textRangeRect(longDotDir, runStart, runStart + 3)
    expect(textRangeRect(longDotDir, 0, 1).left).toBeLessThan(runRect.left)
    expect(runRect.right).toBeLessThanOrEqual(longDotDir.getBoundingClientRect().right + 1)
  }

  assertReadRowsHealthy(120)
  await view.rerender(railAt(380))
  assertReadRowsHealthy(40)
})

test('ProcessRail renders SingleDraftRail, streams live draft inside ActiveRoundNode, and stays in Live mode while steps or drafts remain active', async () => {
  const startedAt = new Date().toISOString()

  // 1. First-turn live draft without thinking/tools renders SingleDraftRail with zero horizontal overflow.
  const view = await render(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-single-draft"
        process={[
          {
            kind: 'note',
            id: 'acp-note-1',
            text: '正在准备初步方案与排查清单，这段较长文本在窄容器内应自动换行而不溢出。',
            startedAt,
            active: true,
          },
        ]}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )
  await expect.element(page.getByText('正在生成', { exact: true })).toBeVisible()
  await expect.element(page.getByRole('region', { name: '正在生成的内容' })).toBeVisible()
  const singleRail = document.querySelector<HTMLElement>('[data-slot="process-rail"]')!
  expect(singleRail.scrollWidth).toBeLessThanOrEqual(560 + 1)

  // 2. Multi-step workflow with active live draft keeps ActiveRoundNode expanded even if hasContent=true.
  const runningSteps = [
    {
      tool: 'acp_tool' as const,
      path: 'src/app.ts',
      status: 'completed' as const,
      durationMs: 30,
      acp: {
        profileId: 'prof-agy',
        profileName: 'Antigravity (agy)',
        toolName: 'read_file',
        title: 'File src/app.ts',
        kind: 'read',
        locations: ['src/app.ts'],
      },
    },
    {
      tool: 'acp_tool' as const,
      path: '.',
      status: 'applying' as const,
      startedAt,
      acp: {
        profileId: 'prof-agy',
        profileName: 'Antigravity (agy)',
        toolName: 'run_command',
        title: 'pnpm run test:web:browser',
        kind: 'execute',
      },
    },
  ]

  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-live-guard"
        steps={runningSteps}
        process={[
          { kind: 'note', id: 'n-1', text: '先查阅源码' },
          { kind: 'tool', stepIndex: 0 },
          { kind: 'note', id: 'n-2', text: '执行浏览器测试验证' },
          { kind: 'tool', stepIndex: 1 },
        ]}
        streaming={true}
        hasContent={true}
        interrupted={false}
      />
    </div>,
  )
  expect(document.querySelector('[data-slot="process-active-round"]')).not.toBeNull()
  expect(document.querySelector('[data-slot="process-settled-rounds"]')).toBeNull()
  await expect.element(page.getByRole('button', { name: /正在执行 · 第 2 步/ })).toBeVisible()

  // 3. Active live draft after completed steps renders bounded live draft preview in ActiveRoundNode with zero overflow.
  const completedSteps = runningSteps.map((step) => ({
    ...step,
    status: 'completed' as const,
    durationMs: 120,
  }))
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-live-guard"
        steps={completedSteps}
        process={[
          { kind: 'note', id: 'n-1', text: '先查阅源码' },
          { kind: 'tool', stepIndex: 0 },
          { kind: 'note', id: 'n-2', text: '执行浏览器测试验证' },
          { kind: 'tool', stepIndex: 1 },
          {
            kind: 'note',
            id: 'n-3',
            text: '命令正在后台运行，等待 `pnpm run test:web:browser` 输出最终统计结果。',
            startedAt,
            active: true,
          },
        ]}
        streaming={true}
        hasContent={true}
        interrupted={false}
      />
    </div>,
  )
  const activeDraftRegion = document.querySelector<HTMLElement>('[data-slot="process-live-draft"]')!
  expect(activeDraftRegion).not.toBeNull()
  expect(activeDraftRegion.scrollWidth).toBeLessThanOrEqual(activeDraftRegion.clientWidth + 1)
  expect(
    document.querySelector<HTMLElement>('[data-slot="process-rail"]')!.scrollWidth,
  ).toBeLessThanOrEqual(560 + 1)

  // 4. Once all steps settle and no active draft remains while final prose streams, ProcessRail folds cleanly.
  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-live-guard"
        steps={completedSteps}
        process={[
          { kind: 'note', id: 'n-1', text: '先查阅源码' },
          { kind: 'tool', stepIndex: 0 },
          { kind: 'note', id: 'n-2', text: '执行浏览器测试验证' },
          { kind: 'tool', stepIndex: 1 },
        ]}
        streaming={true}
        hasContent={true}
        interrupted={false}
      />
    </div>,
  )
  expect(document.querySelector('[data-slot="process-active-round"]')).toBeNull()
  expect(
    document
      .querySelector<HTMLButtonElement>('[data-slot="process-header"]')
      ?.getAttribute('aria-expanded'),
  ).toBe('false')
})
