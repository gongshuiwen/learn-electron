import { expect, test } from 'vitest'
import {
  buildSplitDiffRows,
  computeDiffStats,
  hunkTitle,
  parseDiffHunks,
} from '@/features/chat/diff'
import { textChanges } from '@/features/chat/diff-text'
import { prepareMarkdown } from '@/features/chat/markdown-diff'
import { collectSessionArtifacts, type ToolStep } from '@/features/chat/state/artifacts'
import { buildInspectorNav } from '@/features/chat/state/inspector-nav'

const code = [
  '--- src/reconnect.ts',
  '+++ src/reconnect.ts',
  '@@ -2,3 +2,4 @@',
  ' function retryDelay() {',
  '-  return 300',
  '+  logAttempt()',
  '+  return 500',
  ' }',
  '@@ -18 +19 @@',
  '-const shouldRetry = () => online',
  '+const shouldRetry = () => online && !stopped',
].join('\n')

const docs = [
  '@@ -1,2 +1,2 @@',
  ' ## 退避时间',
  '-`retryDelay` 延迟 300 毫秒。',
  '+`retryDelay` 延迟 500 毫秒。',
  '@@ -21 +21 @@',
  '-允许重试 3 次。',
  '+允许重试 5 次。',
].join('\n')

function step(path: string, appliedDiff: string): ToolStep {
  return { tool: 'edit_file', status: 'completed', path, appliedDiff }
}

test('keeps exact ranges, both context coordinates and paired lines without a positional shift', () => {
  const blocks = parseDiffHunks(code.replaceAll('\n', '\r\n'))
  expect(blocks).toHaveLength(2)
  expect(blocks[0]).toMatchObject({
    oldStart: 2,
    oldCount: 3,
    newStart: 2,
    newCount: 4,
    stats: { added: 2, removed: 1 },
    complete: true,
  })
  expect(blocks[1]).toMatchObject({
    header: '@@ -18 +19 @@',
    oldStart: 18,
    newStart: 19,
    oldCount: 1,
    newCount: 1,
    complete: true,
  })
  expect(buildSplitDiffRows(blocks[0]!.rows).slice(1)).toEqual([
    { right: { marker: '+', number: 3, text: '  logAttempt()' } },
    {
      left: { marker: '−', number: 3, text: '  return 300' },
      right: { marker: '+', number: 4, text: '  return 500' },
    },
    {
      left: { marker: ' ', number: 4, text: '}' },
      right: { marker: ' ', number: 5, text: '}' },
    },
  ])
  expect(computeDiffStats('--- a\n+++ b\n@@ -1 +1 @@\n--- old\n+++ new')).toEqual({
    added: 1,
    removed: 1,
  })
  expect(prepareMarkdown(parseDiffHunks(docs)[0]!)).toEqual({
    canCompare: true,
    before: '## 退避时间\n`retryDelay` 延迟 300 毫秒。',
    after: '## 退避时间\n`retryDelay` 延迟 500 毫秒。',
  })
})

test('extracts scope titles for TypeScript interfaces, types, methods and Markdown headings', () => {
  const tsHunks = parseDiffHunks(
    [
      '@@ -1,2 +1,2 @@',
      ' export interface RetryConfig {',
      '-  limit: 3',
      '+  limit: 5',
      '@@ -12,2 +12,2 @@',
      '   async flushQueue(force: boolean): Promise<void> {',
      '-    return',
      '+    if (force) return',
      '@@ -25,2 +25,2 @@',
      '-  if (ready) {',
      '+  if (ready && online) {',
    ].join('\n'),
  )
  expect(hunkTitle(tsHunks[0]!, 'src/retry.ts', false)).toBe('RetryConfig')
  expect(hunkTitle(tsHunks[1]!, 'src/retry.ts', false)).toBe('flushQueue')
  // Reserved control-flow keyword "if" is never mistaken for a method name.
  expect(hunkTitle(tsHunks[2]!, 'src/retry.ts', true)).toBe('retry.ts · L25')

  const mdHunks = parseDiffHunks(docs)
  expect(hunkTitle(mdHunks[0]!, 'docs/connection.md', false)).toBe('退避时间')
})

test('isolates unrelated, oversized and incomplete lines, and distinguishes empty files from missing context', () => {
  expect(parseDiffHunks('')).toEqual([])
  expect(parseDiffHunks('--- /dev/null\n+++ empty.ts\n')[0]).toMatchObject({
    complete: true,
    rows: [],
  })
  const removed = parseDiffHunks('@@ -1 +0,0 @@\n-old\n\\ No newline at end of file')[0]!
  expect(removed).toMatchObject({ complete: true, noNewline: true, newCount: 0 })
  const partial = parseDiffHunks(
    '@@ -1 +1 @@\n-old\n+ne\n... [补丁预览已截断：完整约 18 KiB，共 2 行]',
    true,
  )[0]!
  expect(partial.complete).toBe(false)
  expect(partial.rows).toHaveLength(2)
  expect(parseDiffHunks('@@ -2,5 +2,5 @@\n-old\n+new')[0]?.complete).toBe(false)
  expect(parseDiffHunks('malformed\n+new')[0]?.complete).toBe(false)
  expect(buildSplitDiffRows(parseDiffHunks('@@ -1 +1 @@\n-old\n+new')[0]!.rows)).toHaveLength(2)
  const large = 'x '.repeat(2049)
  expect(textChanges(large, large + '1')).toEqual([
    { kind: 'remove', text: large },
    { kind: 'add', text: large + '1' },
  ])
})

test('retains Chinese, punctuation, identifiers and whitespace through word comparisons', () => {
  const before = 'retryDelay延迟 3.5 秒，重试。'
  const after = 'retryDelay延迟 5 秒，停止！'
  const changes = textChanges(before, after)
  expect(changes).toContainEqual({ kind: 'same', text: 'retryDelay延迟 ' })
  expect(changes).toContainEqual({ kind: 'remove', text: '3.5' })
  expect(changes).toContainEqual({ kind: 'add', text: '停止！' })
  expect(
    changes
      .filter((c) => c.kind !== 'add')
      .map((c) => c.text)
      .join(''),
  ).toBe(before)
  expect(
    changes
      .filter((c) => c.kind !== 'remove')
      .map((c) => c.text)
      .join(''),
  ).toBe(after)
})

test('only renders reconstructable Markdown fragments', () => {
  const fragments = parseDiffHunks(
    [
      '@@ -1,3 +1,3 @@',
      ' | 策略 | 上限 |',
      ' | --- | --- |',
      '-| 自动 | 3 次 |',
      '+| 自动 | 5 次 |',
      '@@ -10 +10 @@',
      '-| 手动 | 5 次 |',
      '+| 手动 | 6 次 |',
      '@@ -20,2 +20,2 @@',
      ' ```ts',
      '-stop()',
      '+cancel()',
      '@@ -30 +30 @@',
      '-safe',
      '+<img src="https://invalid.example/image">',
      '@@ -35,0 +36,3 @@',
      '+| 项 | 值 |',
      '+| --- | --- |',
      '+| 自动 | 1 |',
    ].join('\n'),
  )
  expect(fragments.map((block) => prepareMarkdown(block)?.canCompare ?? false)).toEqual([
    true,
    false,
    false,
    false,
    true,
  ])
  expect(prepareMarkdown(fragments[2]!)).toBeNull()
  expect(prepareMarkdown(fragments[3]!)).toMatchObject({ before: 'safe', canCompare: false })
})

test('buildInspectorNav groups current-turn files first, deduplicates repeated edits, and scopes stepping', () => {
  const artifacts = collectSessionArtifacts([
    {
      id: 'u-1',
      role: 'user',
      content: '第一轮',
      createdAt: '2026-12-01T00:00:00Z',
      status: 'complete',
    },
    {
      id: 'a-1',
      role: 'assistant',
      content: '跑测试',
      createdAt: '2026-12-01T00:00:00Z',
      status: 'complete',
      toolSteps: [
        {
          tool: 'run_command',
          path: '.',
          status: 'completed',
          command: { program: 'pnpm', args: ['test'] },
        },
      ],
    },
    {
      id: 'u-2',
      role: 'user',
      content: '第二轮',
      createdAt: '2026-12-01T00:00:00Z',
      status: 'complete',
    },
    {
      id: 'a-2',
      role: 'assistant',
      content: '改两个文件并校验',
      createdAt: '2026-12-01T00:00:00Z',
      status: 'complete',
      toolSteps: [
        step('src/reconnect.ts', code),
        step('docs/connection.md', docs),
        step('src/reconnect.ts', '@@ -1 +1 @@\n-a\n+b'),
        {
          tool: 'run_command',
          path: '.',
          status: 'completed',
          command: { program: 'pnpm', args: ['check'] },
        },
      ],
    },
  ])

  const latestReconnect = artifacts[3]!
  const nav = buildInspectorNav(artifacts, latestReconnect)
  expect(nav.currentTurnFiles.map((entry) => entry.artifact.path)).toEqual([
    'src/reconnect.ts',
    'docs/connection.md',
  ])
  expect(nav.currentTurnFiles[0]?.revisionCount).toBe(2)
  expect(nav.currentTurnTools).toHaveLength(1)
  expect(nav.otherTurnEntries).toHaveLength(1)
  expect(nav.stepperScope).toBe('turn-files')
  expect(nav.stepperEntries).toHaveLength(2)
  expect(nav.stepperIndex).toBe(0)
  expect(nav.nextId).toBe(artifacts[2]!.id)

  // Selecting an earlier revision of the same file keeps its merged entry active.
  const firstReconnect = artifacts[1]!
  const navEarlier = buildInspectorNav(artifacts, firstReconnect)
  expect(navEarlier.active.artifactIds).toContain(firstReconnect.id)
  expect(navEarlier.stepperIndex).toBe(0)

  // Selecting a command in the same turn switches stepper scope to session-wide entries with stable turn-invariant ordering.
  const turn2Command = artifacts[4]!
  const navCmd = buildInspectorNav(artifacts, turn2Command)
  expect(navCmd.stepperScope).toBe('session')
  expect(navCmd.stepperEntries).toHaveLength(4)
  const turn1Command = artifacts[0]!
  const navTurn1Cmd = buildInspectorNav(artifacts, turn1Command)
  expect(navTurn1Cmd.stepperEntries.map((entry) => entry.id)).toEqual(
    navCmd.stepperEntries.map((entry) => entry.id),
  )
  expect(navCmd.nextId).toBe(turn1Command.id)
  expect(navTurn1Cmd.previousId).toBe(turn2Command.id)
})
