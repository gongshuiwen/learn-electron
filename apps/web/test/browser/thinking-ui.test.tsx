import { useState } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { Message, ThinkingLevel } from '@/api'
import { ProcessRail } from '@/features/chat/components/ProcessRail'
import { TurnDeliverables } from '@/features/chat/components/TurnDeliverables'
import { collectSessionArtifacts } from '@/features/chat/state/artifacts'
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

  // Multi-round thinking after a tool step resumes active embedded stream without nested duplicate title bar.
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
  await expect.element(page.getByText('正在思考（第 2 轮）', { exact: true })).toBeVisible()
  await expect
    .element(page.getByRole('region', { name: '思考过程内容' }).getByText(/已确认根因/))
    .toBeVisible()
})

test('ProcessRail prevents overflow on long failed read paths, exposes failed command tail preview, and escalates header on artifact failures', async () => {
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

  const header = page.getByRole('button', { name: /过程.*查阅 1 处（1 项失败）/ })
  await expect.element(header).toHaveAttribute('data-tone', 'neutral')
  await header.click()
  await page.getByRole('button', { name: new RegExp(longPath) }).click()
  const list = document.querySelector<HTMLElement>('[data-slot="process-read-list"]')!
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth)
  expect(list.querySelector('[data-slot="smart-path-file"]')?.textContent).toBe(
    'verification-snapshot-helpers.test.mts',
  )

  const onInspectArtifact = vi.fn()
  const failedCmdStep = {
    tool: 'run_command' as const,
    path: '.',
    status: 'failed' as const,
    summary: '退出码 1',
    durationMs: 1800,
    command: { program: 'pnpm', args: ['test'] },
    output:
      'RUN vitest\nFAIL apps/web/test/thinking-ui.test.tsx\nAssertionError: expected 0 to be 1\n[输出已截断]',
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
  const failHeader = page.getByRole('button', { name: /执行 1 条命令（1 项失败）/ })
  await expect.element(failHeader).toHaveAttribute('data-tone', 'danger')
  expect(document.querySelector('.process-settled-strip')).toBeNull()

  // Expanding reveals failed command row + bounded 3-line error tail preview with zero overflow and direct inspector click.
  await failHeader.click()
  const cmdTail = document.querySelector<HTMLElement>('[data-slot="process-cmd-tail"]')!
  expect(cmdTail).not.toBeNull()
  expect(cmdTail.textContent).toContain('AssertionError: expected 0 to be 1')
  expect(cmdTail.scrollWidth).toBeLessThanOrEqual(cmdTail.clientWidth)
  const chip = document.querySelector<HTMLElement>('[data-slot="process-artifact-chip"]')!
  expect(chip.scrollWidth).toBeLessThanOrEqual(chip.clientWidth)
  expect(chip.textContent).not.toContain('审阅')
  // Header, read-group, thinking, and artifact-chip duration trailing edges align on the exact same vertical column.
  const headerDurationRight = document
    .querySelector<HTMLElement>('[data-slot="process-header"] [data-slot="process-duration"]')!
    .getBoundingClientRect().right
  const subDurationRights = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-slot="process-sub-toggle"] [data-slot="process-duration"]',
    ),
  ).map((element) => element.getBoundingClientRect().right)
  const chipDurationRight = chip
    .querySelector<HTMLElement>('[data-slot="process-duration"]')!
    .getBoundingClientRect().right
  expect(subDurationRights).toHaveLength(2)
  for (const right of [...subDurationRights, chipDurationRight]) {
    expect(Math.abs(right - headerDurationRight)).toBeLessThanOrEqual(0.5)
  }
  // Artifact chip leading icon vertically centers on the chip row with zero upward drift.
  const chipAxisIcon = chip.querySelector<SVGElement>('[data-slot="process-axis-icon"]')!
  const chipRect = chip.getBoundingClientRect()
  const chipIconRect = chipAxisIcon.getBoundingClientRect()
  expect(
    Math.abs(chipIconRect.top + chipIconRect.height / 2 - (chipRect.top + chipRect.height / 2)),
  ).toBeLessThanOrEqual(0.5)
  await expect.element(page.getByRole('status').filter({ hasText: '失败' })).toBeVisible()
  chip.click()
  expect(onInspectArtifact).toHaveBeenCalledWith('msg-cmd-fail:1')
})

test('TurnDeliverables shows files + unresolved alerts only, bounds expanded long lists, aligns slots, and fits 380px', async () => {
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

  // Pure completed command + MCP turn (no file edits, no failures) keeps post-reply area completely clean.
  const pureProcessMessage: Message = {
    id: 'msg-dlv-clean',
    role: 'assistant',
    content: '已运行测试并核对文档，一切正常。',
    createdAt: '2026-12-08T10:00:00.000Z',
    status: 'complete',
    toolSteps: [
      {
        tool: 'run_command',
        path: '.',
        status: 'completed',
        summary: '退出码 0',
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
  await expect.element(page.getByText('5 个文件', { exact: true })).toBeVisible()
  expect(document.querySelector('[data-slot="deliverables-more"]')).toBeNull()

  // Long list (13 unique files) + resolved retry (omitted) + unresolved failed command & failed MCP.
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
      command: { program: 'pnpm', args: ['run', 'test:web:unit'] },
      output: 'FAIL unit',
    },
    {
      tool: 'run_command' as const,
      path: '.',
      status: 'completed' as const,
      summary: '退出码 0',
      command: { program: 'pnpm', args: ['run', 'test:web:unit'] },
      output: 'PASS unit',
    },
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
    {
      tool: 'mcp_tool' as const,
      status: 'failed' as const,
      durationMs: 85,
      mcp: {
        serverId: 'srv-1',
        serverName: 'workspace-docs-mcp',
        toolName: 'search_design_guidelines',
      },
      output: 'Error: upstream 503',
    },
  ]
  const multiMessage: Message = {
    id: 'msg-dlv-multi',
    role: 'assistant',
    content: '已完成多文件重构，但检查仍有失败项。',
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

  const region = page.getByRole('region', { name: '本轮交付与验证凭据' })
  await expect.element(region).toBeVisible()
  await expect.element(region.getByText('本轮产出')).not.toBeInTheDocument()
  await expect.element(region.getByText('13 个文件', { exact: true })).toBeVisible()
  await expect.element(region.getByText('2 项验证', { exact: true })).toBeVisible()
  // Unified receipt merges final effective verification commands (retried pass + unresolved fail) while keeping MCP calls in ProcessRail.
  await expect.element(region.getByText(/test:web:unit/)).toBeVisible()
  await expect.element(region.getByText('自愈通过', { exact: true })).toBeVisible()
  await expect.element(region.getByText(/run check/)).toBeVisible()
  await expect.element(region.getByText(/search_ok/)).not.toBeInTheDocument()
  await expect.element(region.getByText(/search_design_guidelines/)).not.toBeInTheDocument()
  // Rows omit repetitive "补丁" text labels and keep icon-only affordance.
  await expect.element(region.getByText('补丁', { exact: true })).not.toBeInTheDocument()

  // Selecting an earlier revision of a merged file keeps the merged row highlighted.
  await expect
    .element(region.getByRole('button', { name: /src\/big-core\.ts/ }))
    .toHaveAttribute('aria-pressed', 'true')

  // Priority + line-count sort surfaces deleted file and largest diffs inside the initial 5 visible rows.
  const initialFileButtons = Array.from(
    region.element().querySelectorAll<HTMLButtonElement>('[data-slot="deliverables-row"]'),
  )
  expect(initialFileButtons).toHaveLength(5)
  expect(initialFileButtons[0]?.textContent).toContain('removed.ts')
  expect(initialFileButtons[1]?.textContent).toContain('big-core.ts')
  expect(initialFileButtons[2]?.textContent).toContain('TurnDeliverablesPanel.tsx')

  // Expanding >5 files switches the file list into a bounded scroll container while keeping the collapse button pinned below.
  const moreBtn = region.getByRole('button', { name: '展开其余 8 个文件', exact: true })
  await expect.element(moreBtn).toBeVisible()
  await moreBtn.click()
  const scrollList = region
    .element()
    .querySelector<HTMLElement>('[data-slot="deliverables-list"][data-scrollable="true"]')!
  expect(scrollList).not.toBeNull()
  expect(scrollList.querySelectorAll('[data-slot="deliverables-row"]')).toHaveLength(13)
  expect(getComputedStyle(scrollList).overflowY).toBe('auto')
  expect(scrollList.clientHeight).toBeLessThanOrEqual(300)
  expect(scrollList.scrollHeight).toBeGreaterThan(scrollList.clientHeight)
  const collapseListBtn = region.getByRole('button', { name: '收起文件列表', exact: true })
  await expect.element(collapseListBtn).toBeVisible()
  expect(scrollList.contains(collapseListBtn.element())).toBe(false)

  // Header review button uses icon-only arrow (no redundant "审阅" label), opens highest-priority file artifact, and stays fixed when collapsing.
  await expect.element(region.getByText('审阅', { exact: true })).not.toBeInTheDocument()
  expect(
    region.element().querySelector('[data-slot="deliverables-file-icon"][data-change="deleted"]'),
  ).not.toBeNull()
  expect(
    region.element().querySelector('[data-slot="deliverables-file-icon"][data-change="added"]'),
  ).not.toBeNull()
  expect(
    region.element().querySelector('[data-slot="deliverables-file-icon"][data-change="modified"]'),
  ).not.toBeNull()
  const reviewBtn = region.getByRole('button', { name: '在随行审阅台查看', exact: true })
  const reviewTopBefore = reviewBtn.element().getBoundingClientRect().top
  await reviewBtn.click()
  expect(onInspectArtifact).toHaveBeenCalledWith('msg-dlv-multi:4')
  const toggleBtn = region
    .element()
    .querySelector<HTMLButtonElement>('[data-slot="deliverables-toggle"]')!
  toggleBtn.click()
  await expect.poll(() => toggleBtn.getAttribute('aria-expanded')).toBe('false')
  expect(
    Math.abs(reviewBtn.element().getBoundingClientRect().top - reviewTopBefore),
  ).toBeLessThanOrEqual(0.5)
  toggleBtn.click()
  await expect.poll(() => toggleBtn.getAttribute('aria-expanded')).toBe('true')

  // Header chevron & row leading file icons share the exact same vertical center axis, and text starts align.
  const dlvChevronRect = region
    .element()
    .querySelector<SVGElement>('[data-slot="deliverables-chevron"]')!
    .getBoundingClientRect()
  const dlvFirstIconRect = region
    .element()
    .querySelector<HTMLElement>('[data-slot="deliverables-icon-slot"]')!
    .getBoundingClientRect()
  expect(
    Math.abs(
      dlvChevronRect.left +
        dlvChevronRect.width / 2 -
        (dlvFirstIconRect.left + dlvFirstIconRect.width / 2),
    ),
  ).toBeLessThanOrEqual(0.5)
  const dlvHeadTextLeft = region
    .element()
    .querySelector<HTMLElement>('[data-slot="deliverables-summary"]')!
    .getBoundingClientRect().left
  const dlvRowMainLeft = region
    .element()
    .querySelector<HTMLElement>('[data-slot="deliverables-row-main"]')!
    .getBoundingClientRect().left
  expect(Math.abs(dlvHeadTextLeft - dlvRowMainLeft)).toBeLessThanOrEqual(0.5)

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
  const card = document.querySelector<HTMLElement>('[data-slot="deliverables-card"]')!
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth)
  const dirSpan = card.querySelector<HTMLElement>('[data-slot="smart-path-dir"]')!
  expect(getComputedStyle(dirSpan).display).toBe('none')

  // Single deliverable auto-degrades to a headerless compact bar.
  const singleMessage: Message = {
    id: 'msg-dlv-single',
    role: 'assistant',
    content: '已修改单文件。',
    createdAt: '2026-12-08T10:00:00.000Z',
    status: 'complete',
    toolSteps: [
      {
        tool: 'edit_file',
        path: 'src/only.ts',
        status: 'completed',
        appliedDiff: makeDiff('src/only.ts'),
      },
    ],
  }
  const singleArtifacts = collectSessionArtifacts([singleMessage])
  await view.rerender(
    <div style={{ width: 640 }}>
      <TurnDeliverables
        messageId={singleMessage.id}
        steps={singleMessage.toolSteps}
        streaming={false}
        artifactsById={new Map(singleArtifacts.map((item) => [item.id, item]))}
        onInspectArtifact={onInspectArtifact}
      />
    </div>,
  )
  expect(document.querySelector('[data-slot="deliverables-head"]')).toBeNull()
  await expect.element(page.getByRole('button', { name: /src\/only\.ts/ })).toBeVisible()

  // Streaming turn hides TurnDeliverables to avoid duplicating the open live ProcessRail.
  await view.rerender(
    <div style={{ width: 640 }}>
      <TurnDeliverables
        messageId={singleMessage.id}
        steps={singleMessage.toolSteps}
        streaming={true}
        artifactsById={new Map(singleArtifacts.map((item) => [item.id, item]))}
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

  const header = page.getByRole('button', { name: /正在并行查阅 2 处工作区/ })
  await expect.element(header).toBeVisible()
  await expect
    .element(page.getByRole('button', { name: /正在并行查阅 2 项（1\/3）/ }))
    .toBeVisible()

  const headerMainBefore = document
    .querySelector<HTMLElement>('[data-slot="process-header-main"]')!
    .getBoundingClientRect().left

  // Step 2 completes while step 0 is still running; header keeps active focus on step 0 without anchor shift.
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

  await expect.element(page.getByRole('button', { name: /正在查阅工作区/ })).toBeVisible()
  await expect.element(page.getByRole('button', { name: /正在读文件 src\/slow\.ts/ })).toBeVisible()
  const headerEl = document.querySelector<HTMLElement>('[data-slot="process-header"]')!
  const headerMainAfter = document
    .querySelector<HTMLElement>('[data-slot="process-header-main"]')!
    .getBoundingClientRect().left
  expect(Math.abs(headerMainAfter - headerMainBefore)).toBeLessThanOrEqual(1)
  expect(headerEl.scrollWidth).toBeLessThanOrEqual(headerEl.clientWidth + 1)

  // All 3 finish with overlapping windows: [0, 2400] ∪ [100, 1300] ∪ [200, 2000] = 2400ms -> "2s" (not naive sum 5400ms -> "5s").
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

  await expect.element(page.getByRole('button', { name: /查阅 3 处/ })).toBeVisible()
  expect(
    document.querySelector('[data-slot="process-header"] [data-slot="process-duration"]')
      ?.textContent,
  ).toBe('2s')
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

test('ProcessRail renders single-focus inline approval, auto-collapses live workflow on prose, and compresses long workflows with filter bar', async () => {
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

  // Single-focus inline approval shows mini-diff and direct Approve/Reject/Inspect controls.
  const approvalRegion = page.getByRole('region', { name: '待审批操作' })
  await expect.element(approvalRegion).toBeVisible()
  await expect.element(approvalRegion.getByText('const ttl = 60')).toBeVisible()
  await approvalRegion.getByRole('button', { name: '批准并写入', exact: true }).click()
  expect(onDecide).toHaveBeenCalledWith('approve')

  // When Inspector focuses the pending approval, main thread yields quietly without duplicate buttons.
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
  await expect.element(approvalRegion.getByText(/审阅台正聚焦待审批项/)).toBeVisible()
  await expect
    .element(approvalRegion.getByRole('button', { name: '批准并写入', exact: true }))
    .not.toBeInTheDocument()

  // Long workflow (>5 chapters) folds early live beats into a clickable bundle, then auto-collapses once prose begins and exposes filter bar on expand.
  const longSteps = Array.from({ length: 6 }, (_, index) => ({
    tool: index === 5 ? ('run_command' as const) : ('edit_file' as const),
    path: index === 5 ? '.' : `src/part-${index + 1}.ts`,
    status: index === 5 ? ('applying' as const) : ('completed' as const),
    ...(index === 5
      ? { command: { program: 'pnpm', args: ['test'] }, output: 'RUN vitest\nPASS 10 tests' }
      : {
          appliedDiff: `--- src/part-${index + 1}.ts\n+++ src/part-${index + 1}.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n`,
        }),
  }))
  const longProcess = longSteps.flatMap((_, index) => [
    { kind: 'note' as const, id: `n-long-${index}`, text: `阶段 ${index + 1}` },
    { kind: 'tool' as const, stepIndex: index },
  ])

  await view.rerender(
    <div style={{ width: 560 }}>
      <ProcessRail
        messageId="msg-long-flow"
        steps={longSteps}
        process={longProcess}
        streaming={true}
        hasContent={false}
        interrupted={false}
      />
    </div>,
  )
  const bundleToggle = page.getByRole('button', { name: /已折叠 3 项早期步骤/ })
  await expect.element(bundleToggle).toBeVisible()
  await bundleToggle.click()
  await expect.element(page.getByText('阶段 1', { exact: true })).toBeVisible()

  // Once final prose begins streaming (hasContent=true), workflow auto-collapses into settled receipt and exposes filter bar when expanded.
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
  expect(settledHeader.getAttribute('aria-expanded')).toBe('false')
  settledHeader.click()
  await expect.element(page.getByRole('group', { name: '筛选过程步骤' })).toBeVisible()
  await page.getByRole('button', { name: /命令验证/ }).click()
  await expect.element(page.getByText('阶段 6', { exact: true })).toBeVisible()
  await expect.element(page.getByText('阶段 1', { exact: true })).not.toBeInTheDocument()
})
