import { describe, expect, test } from 'vitest'
import type { Message, ProcessEntry } from '@/api'
import { collectSessionArtifacts, type ToolStep } from '@/features/chat/state/artifacts'
import { summarizeTurnDeliverables } from '@/features/chat/state/deliverables'
import {
  buildNarrativeProjection,
  extractCommandTail,
  matchesNarrativeFilter,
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
  test('pairs causal failure with subsequent passing retry and avoids escalating turn tone', () => {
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

    expect(projection.hasRecoveredFailure).toBe(true)
    expect(projection.hasUnresolvedArtifactFailure).toBe(false)
    expect(projection.beats).toHaveLength(2)

    const firstBeat = projection.beats[0]!
    const secondBeat = projection.beats[1]!
    expect(firstBeat.kind).toBe('chapter')
    expect(secondBeat.kind).toBe('chapter')
    if (firstBeat.kind === 'chapter' && secondBeat.kind === 'chapter') {
      const failedCmd = firstBeat.actions.find((action) => action.stepIndex === 2)
      const passedCmd = secondBeat.actions.find((action) => action.stepIndex === 4)
      expect(failedCmd?.recoveredByStepIndex).toBe(4)
      expect(passedCmd?.recoversStepIndex).toBe(2)
      expect(failedCmd?.outputPreviewLines).toEqual([
        'RUN vitest',
        'FAIL src/auth.test.ts',
        'AssertionError: token mismatch',
      ])
    }

    const deliverables = summarizeTurnDeliverables(message.id, steps, artifactsById)
    expect(deliverables.hasRenderableReceipt).toBe(true)
    expect(deliverables.overallTone).toBe('neutral')
    expect(deliverables.files).toHaveLength(1)
    expect(deliverables.files[0]?.editCount).toBe(2)
    expect(deliverables.verifications).toHaveLength(1)
    expect(deliverables.verifications[0]).toMatchObject({
      label: 'pnpm test',
      status: 'completed',
      attemptCount: 2,
      recovered: true,
    })
  })

  test('folds long live history into steer-anchored bundles without ever swallowing interjections', () => {
    const steps: ToolStep[] = Array.from({ length: 8 }, (_, index) => ({
      tool: 'edit_file' as const,
      path: `src/mod-${index + 1}.ts`,
      status: index === 7 ? ('applying' as const) : ('completed' as const),
      appliedDiff: makeDiff(`src/mod-${index + 1}.ts`),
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

    expect(projection.shouldShowFilterBar).toBe(true)
    expect(projection.steerBeats).toHaveLength(1)
    expect(projection.filterCounts.steers).toBe(1)
    expect(projection.beats.filter((beat) => matchesNarrativeFilter(beat, 'steers'))).toHaveLength(
      1,
    )

    const liveWindow = sliceLiveNarrativeWindow(projection.beats)
    // Active beat is step 8.
    expect(liveWindow.activeBeat?.kind).toBe('chapter')
    if (liveWindow.activeBeat?.kind === 'chapter') {
      expect(liveWindow.activeBeat.title).toBe('步骤 8（当前聚焦）')
    }
    // Pre-steer run had 4 chapters -> folded into 1 bundle (3 beats) + 1 tail beat, followed by the visible steer anchor, then 3 post-steer chapters (<4 so all kept).
    const segmentKinds = liveWindow.historySegments.map((seg) =>
      seg.kind === 'bundle' ? `bundle:${seg.beats.length}` : seg.beat.kind,
    )
    expect(segmentKinds).toEqual(['bundle:3', 'chapter', 'steer', 'chapter', 'chapter', 'chapter'])
  })

  test('extractCommandTail strips ANSI sequences and prioritizes error lines within 3-line bound', () => {
    const esc = String.fromCharCode(27)
    const raw = [
      `${esc}[32m> vitest run${esc}[0m`,
      'stdout line 1',
      `${esc}[31mFAIL apps/web/test/demo.test.tsx${esc}[0m`,
      'AssertionError: expected true to be false',
      'at line 42',
      'tail noise line',
      '[输出已截断]',
    ].join('\n')

    expect(extractCommandTail(raw, { failed: true })).toEqual([
      'FAIL apps/web/test/demo.test.tsx',
      'AssertionError: expected true to be false',
      'at line 42',
    ])
    expect(extractCommandTail(raw, { failed: false })).toEqual([
      'AssertionError: expected true to be false',
      'at line 42',
      'tail noise line',
    ])
  })

  test('keeps post-reply deliverables clean for pure passing command turns while surfacing superseded counts', () => {
    const purePassSteps: ToolStep[] = [
      {
        tool: 'run_command',
        path: '.',
        status: 'completed',
        summary: '退出码 0',
        command: { program: 'pnpm', args: ['test'] },
      },
    ]
    const pureMsg: Message = {
      id: 'msg-pure',
      role: 'assistant',
      content: '全部通过。',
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
    expect(supSummary.supersededCount).toBe(1)
    expect(supSummary.hasRenderableReceipt).toBe(true)
  })
})
