import { describe, expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import type { Message, ProcessEntry } from '@/api'
import { collectSessionArtifacts, type ToolStep } from '@/features/workbench/state/artifacts'
import { summarizeTurnDeliverables } from '@/features/chat/state/deliverables'
import { formatReadGroupSummary, formatStepDuration } from '@/features/chat/state/process'
import {
  buildNarrativeProjection,
  extractCommandTail,
  formatActionLabel,
  isErrorLogLine,
  isSingleDraftOnly,
  sliceLiveNarrativeWindow,
} from '@/features/chat/state/process-narrative'

const ts = '2026-12-13T10:00:00.000Z'

function makeDiff(path: string, lines = 2): string {
  return [
    `--- ${path}`,
    `+++ ${path}`,
    `@@ -1,1 +1,${lines} @@`,
    '-old',
    ...Array.from({ length: lines }, (_, index) => `+new-${index}`),
  ].join('\n')
}

describe('process-narrative projection', () => {
  test('assigns sequential step numbers, pairs causal failure with passing retry, and keeps deliverables file-only', () => {
    const steps: ToolStep[] = [
      { tool: 'read_file', path: 'src/auth.ts', status: 'completed', durationMs: 40 },
      {
        tool: 'edit_file',
        path: 'src/auth.ts',
        status: 'completed',
        durationMs: 60,
        appliedDiff: makeDiff('src/auth.ts'),
      },
      {
        tool: 'run_command',
        path: '.',
        status: 'failed',
        summary: '退出码 1',
        durationMs: 1200,
        command: { program: 'pnpm', args: ['test'] },
        output: 'RUN vitest\nFAIL src/auth.test.ts\nAssertionError: token mismatch\n[输出已截断]',
      },
      {
        tool: 'edit_file',
        path: 'src/auth.ts',
        status: 'completed',
        durationMs: 50,
        appliedDiff: makeDiff('src/auth.ts', 3),
      },
      {
        tool: 'run_command',
        path: '.',
        status: 'completed',
        summary: '退出码 0',
        durationMs: 900,
        command: { program: 'pnpm', args: ['test'] },
        output: 'PASS src/auth.test.ts (12 tests)',
      },
    ]
    const message: Message = {
      id: 'msg-heal',
      role: 'assistant',
      content: '已完成修复并验证通过。',
      createdAt: ts,
      status: 'complete',
      toolSteps: steps,
    }
    const artifacts = collectSessionArtifacts([message])
    const artifactsById = new Map(artifacts.map((item) => [item.id, item]))
    const entries: ProcessEntry[] = [
      { kind: 'note', id: 'n-1', text: '定位鉴权校验并打补丁' },
      { kind: 'tool', stepIndex: 0 },
      { kind: 'tool', stepIndex: 1 },
      { kind: 'tool', stepIndex: 2 },
      { kind: 'note', id: 'n-2', text: '根据失败断言二次修正并复测' },
      { kind: 'tool', stepIndex: 3 },
      { kind: 'tool', stepIndex: 4 },
    ]

    const projection = buildNarrativeProjection({
      messageId: message.id,
      entries,
      steps,
      streaming: false,
      artifactsById,
    })

    expect(projection.hasUnresolvedArtifactFailure).toBe(false)
    expect(projection.chapterCount).toBe(2)
    expect(projection.beats).toHaveLength(2)

    const firstBeat = projection.beats[0]!
    const secondBeat = projection.beats[1]!
    expect(firstBeat.kind).toBe('chapter')
    expect(secondBeat.kind).toBe('chapter')
    if (firstBeat.kind === 'chapter' && secondBeat.kind === 'chapter') {
      expect(firstBeat.stepNumber).toBe(1)
      expect(secondBeat.stepNumber).toBe(2)
      const failedCmd = firstBeat.actions.find((action) => action.stepIndex === 2)
      const passedCmd = secondBeat.actions.find((action) => action.stepIndex === 4)
      expect(failedCmd?.recoveredByStepIndex).toBe(4)
      expect(passedCmd?.recoversStepIndex).toBe(2)
      expect(failedCmd?.outputPreviewLines).toEqual([
        'RUN vitest',
        'FAIL src/auth.test.ts',
        'AssertionError: token mismatch',
      ])
      expect(passedCmd?.outputPreviewLines).toEqual(['PASS src/auth.test.ts (12 tests)'])
    }

    const deliverables = summarizeTurnDeliverables(message.id, steps, artifactsById)
    expect(deliverables.hasRenderableReceipt).toBe(true)
    expect(deliverables.files).toHaveLength(1)
    expect(deliverables.files[0]?.editCount).toBe(2)
  })

  test('folds long live history into steer-anchored bundles with summed duration and error counts', () => {
    const steps: ToolStep[] = Array.from({ length: 8 }, (_, index) => ({
      tool: 'edit_file' as const,
      path: `src/mod-${index + 1}.ts`,
      status:
        index === 1
          ? ('failed' as const)
          : index === 7
            ? ('applying' as const)
            : ('completed' as const),
      durationMs: 1000,
      ...(index !== 1 ? { appliedDiff: makeDiff(`src/mod-${index + 1}.ts`) } : {}),
    }))
    const entries: ProcessEntry[] = [
      { kind: 'note', id: 'n-1', text: '步骤 1' },
      { kind: 'tool', stepIndex: 0 },
      { kind: 'note', id: 'n-2', text: '步骤 2' },
      { kind: 'tool', stepIndex: 1 },
      { kind: 'note', id: 'n-3', text: '步骤 3' },
      { kind: 'tool', stepIndex: 2 },
      { kind: 'note', id: 'n-4', text: '步骤 4' },
      { kind: 'tool', stepIndex: 3 },
      { kind: 'steer', id: 's-1', text: '只改核心模块，跳过测试脚手架', delivery: 'immediate' },
      { kind: 'note', id: 'n-5', text: '步骤 5' },
      { kind: 'tool', stepIndex: 4 },
      { kind: 'note', id: 'n-6', text: '步骤 6' },
      { kind: 'tool', stepIndex: 5 },
      { kind: 'note', id: 'n-7', text: '步骤 7' },
      { kind: 'tool', stepIndex: 6 },
      { kind: 'note', id: 'n-8', text: '步骤 8（当前聚焦）' },
      { kind: 'tool', stepIndex: 7 },
    ]

    const projection = buildNarrativeProjection({
      messageId: 'msg-long',
      entries,
      steps,
      streaming: true,
    })

    expect(projection.chapterCount).toBe(8)
    expect(projection.steerBeats).toHaveLength(1)

    const liveWindow = sliceLiveNarrativeWindow(projection.beats)
    expect(liveWindow.activeBeat?.kind).toBe('chapter')
    if (liveWindow.activeBeat?.kind === 'chapter') {
      expect(liveWindow.activeBeat.title).toBe('步骤 8（当前聚焦）')
      expect(liveWindow.activeBeat.stepNumber).toBe(8)
    }

    const segmentKinds = liveWindow.historySegments.map((seg) =>
      seg.kind === 'bundle' ? `bundle:${seg.beats.length}` : seg.beat.kind,
    )
    expect(segmentKinds).toEqual(['bundle:3', 'chapter', 'steer', 'chapter', 'chapter', 'chapter'])

    const firstBundle = liveWindow.historySegments[0]!
    expect(firstBundle.kind).toBe('bundle')
    if (firstBundle.kind === 'bundle') {
      expect(firstBundle.summary).toBe('更早的 3 个步骤')
      expect(firstBundle.totalDurationMs).toBe(3000)
      expect(firstBundle.errorCount).toBe(1)
    }
  })

  test('extractCommandTail strips ANSI, filters ELIFECYCLE boilerplate on failure, and respects 5-line window', () => {
    const esc = String.fromCharCode(27)
    const raw = [
      `${esc}[32m> vitest run${esc}[0m`,
      'stdout line 1',
      `${esc}[31mFAIL apps/web/test/demo.test.tsx${esc}[0m`,
      'AssertionError: expected true to be false',
      '  at line 42',
      'Expected: false',
      'Received: true',
      'ELIFECYCLE Command failed with exit code 1.',
      'ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL',
      '[输出已截断]',
    ].join('\n')

    const failedLines = extractCommandTail(raw, { failed: true })
    expect(failedLines).toEqual([
      'FAIL apps/web/test/demo.test.tsx',
      'AssertionError: expected true to be false',
      '  at line 42',
      'Expected: false',
      'Received: true',
    ])
    expect(failedLines.every((line) => isErrorLogLine(line))).toBe(true)

    expect(extractCommandTail(raw, { failed: false, maxLines: 3 })).toEqual([
      'Received: true',
      'ELIFECYCLE Command failed with exit code 1.',
      'ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL',
    ])
  })

  test('formatStepDuration uses whole seconds in live mode and crisp units when settled', () => {
    expect(formatStepDuration(85)).toBe('85ms')
    expect(formatStepDuration(1240)).toBe('1.2s')
    expect(formatStepDuration(2000)).toBe('2s')
    expect(formatStepDuration(12_400)).toBe('12s')
    expect(formatStepDuration(62_000)).toBe('1m 02s')
    expect(formatStepDuration(6850, { live: true })).toBe('6s')
    expect(formatStepDuration(62_900, { live: true })).toBe('1m 02s')
  })

  test('hides post-reply deliverables completely when no completed file modifications exist', () => {
    const purePassSteps: ToolStep[] = [
      {
        tool: 'run_command',
        path: '.',
        status: 'completed',
        summary: '退出码 0',
        command: { program: 'pnpm', args: ['test'] },
      },
      {
        tool: 'run_command',
        path: '.',
        status: 'failed',
        summary: '退出码 1',
        command: { program: 'pnpm', args: ['check'] },
      },
    ]
    const pureMsg: Message = {
      id: 'msg-pure',
      role: 'assistant',
      content: '命令执行结束。',
      createdAt: ts,
      status: 'complete',
      toolSteps: purePassSteps,
    }
    const pureArtifacts = new Map(collectSessionArtifacts([pureMsg]).map((item) => [item.id, item]))
    const pureSummary = summarizeTurnDeliverables(pureMsg.id, purePassSteps, pureArtifacts)
    expect(pureSummary.hasRenderableReceipt).toBe(false)

    const supersededSteps: ToolStep[] = [
      { tool: 'edit_file', path: 'src/old.ts', status: 'superseded' },
    ]
    const supSummary = summarizeTurnDeliverables('msg-sup', supersededSteps, new Map())
    expect(supSummary.hasRenderableReceipt).toBe(false)
  })

  test('tracks liveStartedAt from currently in-flight steps instead of historical settled steps', () => {
    const oldStart = '2026-12-13T10:00:00.000Z'
    const liveStart = '2026-12-13T10:04:50.000Z'
    const steps: ToolStep[] = [
      {
        tool: 'read_file',
        path: 'src/a.ts',
        status: 'completed',
        startedAt: oldStart,
        durationMs: 40,
      },
      {
        tool: 'run_command',
        path: '.',
        status: 'applying',
        startedAt: liveStart,
        command: { program: 'pnpm', args: ['test'] },
      },
    ]
    const projection = buildNarrativeProjection({
      messageId: 'msg-live-start',
      entries: [
        { kind: 'thinking', id: 't-1', text: '准备测试', durationMs: 500 },
        { kind: 'tool', stepIndex: 0 },
        { kind: 'tool', stepIndex: 1 },
      ],
      steps,
      streaming: true,
    })
    const chapter = projection.beats.find((beat) => beat.kind === 'chapter')
    expect(chapter?.kind).toBe('chapter')
    if (chapter?.kind === 'chapter') {
      expect(chapter.startedAt).toBe(oldStart)
      expect(chapter.liveStartedAt).toBe(liveStart)
      expect(chapter.durationMs).toBe(540)
    }
  })

  test('projects active live drafts seamlessly and routes ACP read/execute ToolKinds like built-in steps', () => {
    const draftOnlyEntries: ProcessEntry[] = [
      { kind: 'note', id: 'acp-note-1', text: '正在分析目标文件…', startedAt: ts, active: true },
    ]
    expect(isSingleDraftOnly(draftOnlyEntries, [])).toEqual(draftOnlyEntries[0])

    const steps: ToolStep[] = [
      {
        tool: 'acp_tool',
        path: 'src/app.ts',
        status: 'completed',
        durationMs: 40,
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
        tool: 'acp_tool',
        path: '.',
        status: 'completed',
        durationMs: 320,
        summary: '退出码 0',
        output: 'line 1\nPASS 4 tests',
        acp: {
          profileId: 'prof-agy',
          profileName: 'Antigravity (agy)',
          toolName: 'run_command',
          title: 'pnpm test',
          kind: 'execute',
        },
      },
    ]
    const msg: Message = {
      id: 'msg-acp-route',
      role: 'assistant',
      content: '',
      createdAt: ts,
      status: 'streaming',
      toolSteps: steps,
    }
    const artifactsById = new Map(collectSessionArtifacts([msg]).map((item) => [item.id, item]))
    const draftStart = '2026-12-13T10:00:05.000Z'
    const projection = buildNarrativeProjection({
      messageId: msg.id,
      entries: [
        { kind: 'note', id: 'acp-note-1', text: '检查源码并运行测试' },
        { kind: 'tool', stepIndex: 0 },
        { kind: 'tool', stepIndex: 1 },
        {
          kind: 'note',
          id: 'acp-note-2',
          text: '正在整理最终结论…',
          startedAt: draftStart,
          active: true,
        },
      ],
      steps,
      streaming: true,
      artifactsById,
    })

    expect(projection.chapterCount).toBe(2)
    const first = projection.beats[0]!
    const second = projection.beats[1]!
    expect(first.kind).toBe('chapter')
    expect(second.kind).toBe('chapter')
    if (first.kind === 'chapter' && second.kind === 'chapter') {
      // ACP read step lands in readSteps, not actions.
      expect(first.readSteps).toHaveLength(1)
      expect(formatReadGroupSummary(first.readSteps).summary).toBe('读取 src/app.ts')
      // ACP execute step lands as command action with inline log tail and clean title.
      expect(first.actions).toHaveLength(1)
      expect(first.actions[0]?.kind).toBe('command')
      expect(first.actions[0]?.outputPreviewLines).toEqual(['line 1', 'PASS 4 tests'])
      expect(
        formatActionLabel(first.actions[0]!, artifactsById.get(first.actions[0]!.artifactId)),
      ).toEqual({
        label: 'pnpm test',
        title: 'pnpm test',
        isFilePath: false,
      })

      // Active live draft chapter stays active with stable '正在输出…' title and liveStartedAt.
      expect(second.id).toBe('note-acp-note-2')
      expect(second.title).toBe('正在输出…')
      expect(second.status).toBe('active')
      expect(second.activeDraft?.text).toBe('正在整理最终结论…')
      expect(second.liveStartedAt).toBe(draftStart)
    }
  })
})
