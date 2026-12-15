import fc from 'fast-check'
import { expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import type {
  AcpAgentView,
  Conversation,
  ConversationSnapshot,
  Message,
  Run,
  RunEvent,
  ThinkingLevel,
} from '@/api'
import {
  buildSplitDiffRows,
  BUILTIN_PI_AGENT_ID,
  computeDiffStats,
  parseDiffHunks,
  toAcpAgentId,
} from '@/lib'
import {
  buildInspectorNav,
  collectSessionArtifacts,
  findSameTargetRevisions,
  formatAcpPermissionOptionLabel,
  groupMessagesIntoTurns,
  hasArtifactDiff,
  partitionAcpApprovalOptions,
  resolveStepStatus,
} from '@/features/workbench'
import { summarizeTurnDeliverables } from '@/features/chat/state/deliverables'
import { resolveSessionState } from '@/features/chat/state/session-state'
import {
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatDuration,
  formatReadGroupSummary,
  formatStepTarget,
  resolveProcessEntries,
  splitDisplayPath,
  sumToolStepsDurationMs,
  summarizeWorkflowDurationMs,
} from '@/features/chat/state/process'
import { pendingToolApproval } from '@/features/chat/run-events'
import {
  listSupportedExecutionModes,
  resolveExecutionMode,
} from '@/features/chat/state/execution-mode'
import {
  aggregateConversationStatuses,
  formatScopeStatusDetail,
  matchesStatusFilter,
  resolveConversationStatus,
} from '@/features/chat/state/conversation-activity'
import {
  applyConversationActivitySnapshot,
  patchConversationActivity,
} from '@/features/chat/state/use-conversation-activity-stream'
import {
  groupRecentConversations,
  recentTimeGroupMinItems,
} from '@/features/chat/state/conversation-groups'
import { applyRunEvent, latestSnapshot } from '@/features/chat/state/use-run-stream'
import {
  attachmentExtensionBadge,
  formatAttachmentSize,
  newAttachments,
  type DraftAttachment,
} from '@/features/chat/storage/attachments'
import {
  draftProjectId,
  emptyDraft,
  hasDraftContent,
  isNewDraftScope,
  mergeDraftContents,
  type DraftContents,
} from '@/features/chat/storage/draft-storage'
import { matchAtProjects, parseOmniboxQuery } from '@/features/chat/state/omnibox'
import { computeSmartProjectBadges } from '@/features/chat/state/project-badges'
import { clampThinkingLevel, thinkingLevelOrder } from '@/features/models/thinking'

const timestamp = '2026-11-29T00:00:00.000Z'

function makeSnapshot(sequence: number, content = '', thinking?: string): ConversationSnapshot {
  const assistant: Message = {
    id: 'assistant-1',
    role: 'assistant',
    content,
    ...(thinking !== undefined ? { thinking } : {}),
    createdAt: timestamp,
    status: 'streaming',
  }
  const run: Run = {
    id: 'run-1',
    conversationId: 'conversation-1',
    status: 'running',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  return {
    conversation: {
      id: 'conversation-1',
      title: 'Test',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'user-1',
        role: 'user',
        content: 'hello',
        createdAt: timestamp,
        status: 'complete',
      },
      assistant,
    ],
    run,
    sequence,
  }
}

test('SSE stream state never regresses sequence or duplicates deltas across arbitrary event orders', () => {
  const stepArb = fc.oneof(
    fc.record({
      kind: fc.constant('delta' as const),
      sequence: fc.integer({ min: 1, max: 12 }),
      text: fc.string({ maxLength: 8 }),
    }),
    fc.record({
      kind: fc.constant('thinking' as const),
      sequence: fc.integer({ min: 1, max: 12 }),
      text: fc.string({ maxLength: 8 }),
    }),
    fc.record({
      kind: fc.constant('snapshot' as const),
      sequence: fc.integer({ min: 1, max: 12 }),
      text: fc.string({ maxLength: 8 }),
    }),
  )

  fc.assert(
    fc.property(fc.array(stepArb, { minLength: 1, maxLength: 30 }), (steps) => {
      let state: ConversationSnapshot | undefined = makeSnapshot(1)
      let expectedContent = ''
      let expectedThinking = ''

      for (const step of steps) {
        const previousSequence = state.sequence
        if (step.kind === 'snapshot') {
          const incoming = makeSnapshot(step.sequence, step.text)
          const merged = latestSnapshot(state, incoming) as ConversationSnapshot
          expect(merged.sequence).toBeGreaterThanOrEqual(previousSequence)
          if (step.sequence >= previousSequence) {
            expectedContent = step.text
            expectedThinking = ''
          }
          state = merged
          continue
        }

        const event: RunEvent =
          step.kind === 'delta'
            ? {
                apiVersion: 1,
                conversationId: 'conversation-1',
                runId: 'run-1',
                sequence: step.sequence,
                type: 'message.delta',
                messageId: 'assistant-1',
                delta: step.text,
              }
            : {
                apiVersion: 1,
                conversationId: 'conversation-1',
                runId: 'run-1',
                sequence: step.sequence,
                type: 'message.thinking_delta',
                messageId: 'assistant-1',
                delta: step.text,
              }

        const next = applyRunEvent(state, event)
        expect(next).toBeDefined()
        if (!next) continue
        expect(next.sequence).toBeGreaterThanOrEqual(previousSequence)
        if (step.sequence > previousSequence) {
          expect(next.sequence).toBe(step.sequence)
          if (step.kind === 'delta') expectedContent += step.text
          else expectedThinking += step.text
        } else {
          expect(next).toBe(state)
        }
        state = next
        const assistant = state.messages[1]!
        expect(assistant.content).toBe(expectedContent)
        expect(assistant.thinking ?? '').toBe(expectedThinking)
      }
    }),
    { numRuns: 200 },
  )
})

test('mergeDraftContents never loses non-empty text and deduplicates attachments by id', () => {
  const attachmentArb = fc
    .record({
      id: fc.constantFrom('a1', 'a2', 'a3', 'a4'),
      name: fc.constantFrom('one.txt', 'two.txt', 'img.png'),
    })
    .map(({ id, name }): DraftAttachment => ({
      id,
      file: { name } as File,
      mimeType: name.endsWith('.png') ? 'image/png' : 'text/plain',
    }))

  const draftArb = fc.record<DraftContents>({
    text: fc.string({ maxLength: 30 }),
    files: fc.uniqueArray(attachmentArb, { maxLength: 4, selector: (item) => item.id }),
  })

  fc.assert(
    fc.property(draftArb, draftArb, (target, incoming) => {
      const merged = mergeDraftContents(target, incoming)
      if (target.text) expect(merged.text).toContain(target.text)
      if (incoming.text) expect(merged.text).toContain(incoming.text)
      const ids = merged.files.map(({ id }) => id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const file of target.files) expect(ids).toContain(file.id)
      for (const file of incoming.files) expect(ids).toContain(file.id)
      expect(merged.pendingRequestId).toBeUndefined()
    }),
    { numRuns: 200 },
  )

  expect(mergeDraftContents(emptyDraft, { text: 'hello' }).text).toBe('hello')
  expect(
    mergeDraftContents({ ...emptyDraft, mcpServerIds: ['srv-1'] }, { mcpServerIds: [] })
      .mcpServerIds,
  ).toEqual([])
  expect(
    mergeDraftContents({ ...emptyDraft, mcpServerIds: ['srv-1'] }, { text: 'more' }).mcpServerIds,
  ).toEqual(['srv-1'])
  expect(draftProjectId('project:alpha')).toBe('alpha')
  expect(draftProjectId('new')).toBeUndefined()
  expect(draftProjectId('conversation:c1')).toBeUndefined()
  expect(isNewDraftScope('new')).toBe(true)
  expect(isNewDraftScope('project:alpha')).toBe(true)
  expect(isNewDraftScope('conversation:c1')).toBe(false)
  expect(hasDraftContent({ text: '   \n\t ', files: [] })).toBe(false)
  expect(hasDraftContent({ text: 'draft', files: [] })).toBe(true)
  expect(
    hasDraftContent({
      text: '',
      files: [{ id: 'f1', file: { name: 'a.txt' } as File, mimeType: 'text/plain' }],
    }),
  ).toBe(true)
})

test('parseOmniboxQuery and matchAtProjects route @project prefixes cleanly without false matches', () => {
  const projects = [
    {
      id: 'p-proto',
      name: 'learn-electron-prototypes',
      workspaceName: 'learn-electron-prototypes',
    },
    { id: 'p-electron', name: 'learn-electron', workspaceName: 'learn-electron' },
  ]
  const badges = computeSmartProjectBadges(projects)

  expect(parseOmniboxQuery('帮我写个正则', projects, badges)).toEqual({
    isAtQuery: false,
    atToken: '',
    promptText: '帮我写个正则',
  })

  expect(parseOmniboxQuery('@', projects, badges)).toEqual({
    isAtQuery: true,
    atToken: '',
    promptText: '',
  })
  expect(matchAtProjects('', projects, badges).map((p) => p.id)).toEqual(['p-proto', 'p-electron'])
  expect(matchAtProjects('lp', projects, badges).map((p) => p.id)).toEqual(['p-proto'])

  // Without a trailing space, `@le` remains in completion mode instead of locking prematurely.
  expect(parseOmniboxQuery('@le', projects, badges)).toEqual({
    isAtQuery: true,
    atToken: 'le',
    promptText: '',
  })

  // Trailing space or prompt text locks the matched project.
  expect(parseOmniboxQuery('@le 排查冷启动白屏', projects, badges)).toEqual({
    isAtQuery: true,
    atToken: 'le',
    project: projects[1],
    promptText: '排查冷启动白屏',
  })
  expect(parseOmniboxQuery('@LP ', projects, badges)).toEqual({
    isAtQuery: true,
    atToken: 'LP',
    project: projects[0],
    promptText: '',
  })

  // Unmatched @tokens preserve the full raw query as prompt text without locking a project.
  expect(parseOmniboxQuery('@unknown 排查报错', projects, badges)).toEqual({
    isAtQuery: true,
    atToken: 'unknown',
    promptText: '@unknown 排查报错',
  })
})

test('clampThinkingLevel always selects a supported level and prefers exact match', () => {
  const levelArb = fc.constantFrom<ThinkingLevel>(...thinkingLevelOrder)
  const supportedArb = fc.uniqueArray(levelArb, { minLength: 1, maxLength: 7 })

  fc.assert(
    fc.property(supportedArb, levelArb, (supported, requested) => {
      const clamped = clampThinkingLevel(supported, requested)
      expect(supported).toContain(clamped)
      if (supported.includes(requested)) expect(clamped).toBe(requested)
    }),
    { numRuns: 200 },
  )
})

function makeConversation(id: string, updatedAt: string): Conversation {
  return { id, title: id, createdAt: updatedAt, updatedAt }
}

test('groupRecentConversations keeps short or single-bucket lists flat and groups multi-day lists', () => {
  const now = new Date(2026, 10, 29, 15, 30, 0)
  const localIso = (daysAgo: number, hour = 10) =>
    new Date(2026, 10, 29 - daysAgo, hour, 0, 0).toISOString()

  expect(groupRecentConversations([], now)).toEqual([])

  const shortList = [
    makeConversation('today-1', localIso(0, 12)),
    makeConversation('yesterday-1', localIso(1, 12)),
    makeConversation('older-1', localIso(45, 12)),
  ]
  expect(shortList.length).toBeLessThan(recentTimeGroupMinItems)
  expect(groupRecentConversations(shortList, now)).toEqual([
    { id: 'all', label: null, items: shortList },
  ])

  const sameDayList = Array.from({ length: recentTimeGroupMinItems + 2 }, (_, index) =>
    makeConversation(`today-${index}`, localIso(0, 14 - index)),
  )
  expect(groupRecentConversations(sameDayList, now)).toEqual([
    { id: 'all', label: null, items: sameDayList },
  ])

  const multiDayList = [
    makeConversation('future-skew', new Date(2026, 10, 30, 1, 0, 0).toISOString()),
    makeConversation('today-1', localIso(0, 0)),
    makeConversation('yesterday-1', localIso(1, 23)),
    makeConversation('week-1', localIso(6, 0)),
    makeConversation('month-1', localIso(29, 0)),
    makeConversation('older-1', localIso(30, 23)),
    makeConversation('invalid-date', 'not-a-timestamp'),
  ]
  const sections = groupRecentConversations(multiDayList, now)
  expect(
    sections.map(({ id, label, items }) => ({
      id,
      label,
      ids: items.map((item) => item.id),
    })),
  ).toEqual([
    { id: 'today', label: '今天', ids: ['future-skew', 'today-1'] },
    { id: 'yesterday', label: '昨天', ids: ['yesterday-1'] },
    { id: 'last7Days', label: '7 天内', ids: ['week-1'] },
    { id: 'last30Days', label: '30 天内', ids: ['month-1'] },
    { id: 'older', label: '更早', ids: ['older-1', 'invalid-date'] },
  ])
})

test('computeDiffStats and buildSplitDiffRows pair deletions and additions accurately', () => {
  const diff = [
    '--- a.ts',
    '+++ a.ts',
    '@@ -1,3 +1,4 @@',
    ' const a = 1',
    '-const b = 2',
    '+const b = 20',
    '+const c = 30',
    ' export { a, b }',
    '@@ -10,1 +11,1 @@',
    '-export const x = 1',
    '+export const x = 2',
  ].join('\n')

  expect(computeDiffStats(diff)).toEqual({ added: 3, removed: 2 })
  const blocks = parseDiffHunks(diff)
  expect(blocks).toHaveLength(2)
  expect(buildSplitDiffRows(blocks[0]!.rows)).toEqual([
    {
      left: { marker: ' ', number: 1, text: 'const a = 1' },
      right: { marker: ' ', number: 1, text: 'const a = 1' },
    },
    {
      left: { marker: '−', number: 2, text: 'const b = 2' },
      right: { marker: '+', number: 2, text: 'const b = 20' },
    },
    {
      right: { marker: '+', number: 3, text: 'const c = 30' },
    },
    {
      left: { marker: ' ', number: 3, text: 'export { a, b }' },
      right: { marker: ' ', number: 4, text: 'export { a, b }' },
    },
  ])
  expect(buildSplitDiffRows(blocks[1]!.rows)).toEqual([
    {
      left: { marker: '−', number: 10, text: 'export const x = 1' },
      right: { marker: '+', number: 11, text: 'export const x = 2' },
    },
  ])
})

test('groupMessagesIntoTurns and collectSessionArtifacts index file and command steps across turns', () => {
  const diff = '--- src/app.ts\n+++ src/app.ts\n@@ -1,1 +1,2 @@\n-old\n+new\n+more\n'
  const messages: Message[] = [
    {
      id: 'a-0',
      role: 'assistant',
      content: '孤立助手回复',
      createdAt: timestamp,
      status: 'complete',
    },
    {
      id: 'u-1',
      role: 'user',
      content: '第一轮',
      createdAt: timestamp,
      status: 'complete',
    },
    {
      id: 'a-1',
      role: 'assistant',
      content: '完成',
      createdAt: timestamp,
      status: 'complete',
      toolSteps: [
        { tool: 'read_file', path: 'src/app.ts', status: 'completed' },
        {
          tool: 'run_command',
          path: '.',
          status: 'completed',
          summary: '退出码 0',
          command: { program: 'C:\\Tools\\node.exe', args: ['-v'] },
          output: 'v22.0.0',
        },
        { tool: 'edit_file', path: 'src/old.ts', status: 'superseded' },
      ],
    },
    {
      id: 'u-2',
      role: 'user',
      content: '第二轮',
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
          tool: 'edit_file',
          path: 'src/app.ts',
          status: 'waiting_approval',
          approval: { id: '00000000-0000-4000-8000-000000000099', diff },
        },
      ],
    },
  ]

  const turns = groupMessagesIntoTurns(messages)
  expect(
    turns.map((turn) => ({
      turnNumber: turn.turnNumber,
      user: turn.user?.id,
      assistant: turn.assistant?.id,
    })),
  ).toEqual([
    { turnNumber: 1, user: undefined, assistant: 'a-0' },
    { turnNumber: 2, user: 'u-1', assistant: 'a-1' },
    { turnNumber: 3, user: 'u-2', assistant: 'a-2' },
  ])

  const artifacts = collectSessionArtifacts(messages)
  expect(artifacts).toEqual([
    {
      id: 'a-1:1',
      messageId: 'a-1',
      stepIndex: 1,
      turnNumber: 2,
      turnPrompt: '第一轮',
      step: messages[2]!.toolSteps![1],
      presentation: 'command',
      kind: 'command',
      tool: 'run_command',
      title: 'node.exe',
      path: '.',
      status: 'completed',
      summary: '退出码 0',
      command: { program: 'C:\\Tools\\node.exe', args: ['-v'] },
      output: 'v22.0.0',
      pending: false,
    },
    {
      id: 'a-1:2',
      messageId: 'a-1',
      stepIndex: 2,
      turnNumber: 2,
      turnPrompt: '第一轮',
      step: messages[2]!.toolSteps![2],
      presentation: 'file_change',
      kind: 'diff',
      tool: 'edit_file',
      fileChangeKind: 'modified',
      title: 'old.ts',
      path: 'src/old.ts',
      status: 'superseded',
      pending: false,
    },
    {
      id: 'a-2:0',
      messageId: 'a-2',
      stepIndex: 0,
      turnNumber: 3,
      turnPrompt: '第二轮',
      step: messages[4]!.toolSteps![0],
      presentation: 'file_change',
      kind: 'diff',
      tool: 'edit_file',
      fileChangeKind: 'modified',
      title: 'app.ts',
      path: 'src/app.ts',
      status: 'waiting_approval',
      diff,
      diffStats: { added: 2, removed: 1 },
      approvalId: '00000000-0000-4000-8000-000000000099',
      pending: true,
    },
  ])
})

test('execution mode helpers clamp 3-tier modes to platform capabilities', () => {
  expect(listSupportedExecutionModes({ tools: true })).toEqual(['read_only'])
  expect(listSupportedExecutionModes({ tools: true, editFiles: true })).toEqual([
    'read_only',
    'auto_edit',
  ])
  expect(listSupportedExecutionModes({ tools: true, editFiles: true, runCommands: true })).toEqual([
    'read_only',
    'auto_edit',
    'full_auto',
  ])

  expect(resolveExecutionMode('full_auto', { tools: true })).toBe('read_only')
  expect(resolveExecutionMode('full_auto', { tools: true, editFiles: true })).toBe('auto_edit')
  expect(resolveExecutionMode(undefined, { tools: true, editFiles: true, runCommands: true })).toBe(
    'auto_edit',
  )
})

test('applyRunEvent maintains interleaved process timeline across multi-round thinking, notes, and tools', () => {
  let state: ConversationSnapshot | undefined = makeSnapshot(1)
  const base = { apiVersion: 1 as const, conversationId: 'conversation-1', runId: 'run-1' }

  state = applyRunEvent(state, {
    ...base,
    sequence: 2,
    type: 'message.thinking_delta',
    messageId: 'assistant-1',
    delta: '**定位入口**\n先搜关键字',
    entryId: 't-1',
    startedAt: timestamp,
  })
  state = applyRunEvent(state, {
    ...base,
    sequence: 3,
    type: 'message.process_note',
    messageId: 'assistant-1',
    entry: { kind: 'note', id: 'n-1', text: '先搜索重连处理函数。' },
  })
  state = applyRunEvent(state, {
    ...base,
    sequence: 4,
    type: 'message.tools_updated',
    messageId: 'assistant-1',
    toolSteps: [
      {
        tool: 'search_text',
        path: 'src',
        input: { query: 'applyRunEvent' },
        status: 'completed',
        summary: '3 处匹配',
        durationMs: 25,
      },
    ],
  })
  state = applyRunEvent(state, {
    ...base,
    sequence: 5,
    type: 'message.thinking_delta',
    messageId: 'assistant-1',
    delta: '**确认修复方案**\n保留待审批状态',
    entryId: 't-2',
    startedAt: timestamp,
  })

  const assistant = state!.messages[1]!
  expect(assistant.thinking).toBe('**定位入口**\n先搜关键字\n\n**确认修复方案**\n保留待审批状态')
  const firstThinking = assistant.process?.[0]
  expect(firstThinking?.kind).toBe('thinking')
  expect(firstThinking?.kind === 'thinking' && typeof firstThinking.durationMs).toBe('number')
  expect(assistant.process).toEqual([
    {
      kind: 'thinking',
      id: 't-1',
      text: '**定位入口**\n先搜关键字',
      startedAt: timestamp,
      durationMs: firstThinking?.kind === 'thinking' ? firstThinking.durationMs : undefined,
    },
    { kind: 'note', id: 'n-1', text: '先搜索重连处理函数。' },
    { kind: 'tool', stepIndex: 0 },
    {
      kind: 'thinking',
      id: 't-2',
      text: '**确认修复方案**\n保留待审批状态',
      startedAt: timestamp,
      active: true,
    },
  ])

  // Receiving final answer delta settles any still-active thinking entry and computes durationMs.
  state = applyRunEvent(state, {
    ...base,
    sequence: 6,
    type: 'message.delta',
    messageId: 'assistant-1',
    delta: '修复完成。',
  })
  const settled = state!.messages[1]!
  const secondThinking = settled.process?.[3]
  expect(secondThinking?.kind).toBe('thinking')
  expect(secondThinking?.kind === 'thinking' && secondThinking.active).toBeUndefined()
  expect(secondThinking?.kind === 'thinking' && typeof secondThinking.durationMs).toBe('number')
  expect(secondThinking).toEqual({
    kind: 'thinking',
    id: 't-2',
    text: '**确认修复方案**\n保留待审批状态',
    startedAt: timestamp,
    durationMs: secondThinking?.kind === 'thinking' ? secondThinking.durationMs : undefined,
  })
})

test('process projection helpers format commands, read failures, deduplicated summaries, and legacy fallbacks', () => {
  expect(formatDuration(450)).toBe('<1s')
  expect(formatDuration(4200)).toBe('4s')
  expect(formatDuration(72_000)).toBe('1m 12s')
  expect(extractThinkingHeadline('**定位根因**\n具体说明', 'latest')).toBe('定位根因')
  expect(
    extractThinkingHeadline('好的，让我先看看这个问题。\n定位顶部遮罩误裁短文本的根因', 'first'),
  ).toBe('定位顶部遮罩误裁短文本的根因')
  expect(extractThinkingHeadline('好的，让我先看看。', 'first')).toBe('好的，让我先看看。')

  expect(splitDisplayPath('apps/web/src/ProcessRail.tsx')).toEqual({
    dir: 'apps/web/src',
    sep: '/',
    file: 'ProcessRail.tsx',
  })
  expect(splitDisplayPath('C:\\Tools\\pnpm.cmd')).toEqual({
    dir: 'C:\\Tools',
    sep: '\\',
    file: 'pnpm.cmd',
  })
  expect(splitDisplayPath('README.md')).toEqual({ dir: '', sep: '', file: 'README.md' })
  expect(splitDisplayPath('apps/web/src/')).toEqual({ dir: 'apps/web', sep: '/', file: 'src/' })

  const commandStep = {
    tool: 'run_command' as const,
    path: '.',
    status: 'completed' as const,
    summary: '退出码 0',
    command: { program: 'C:\\Tools\\pnpm.cmd', args: ['test', '--run', 'chat workbench'] },
  }
  expect(formatCommandChipLabel(commandStep).label).toBe('pnpm.cmd test --run "chat workbench"')

  const editStep = {
    tool: 'edit_file' as const,
    path: 'src/app.ts',
    status: 'completed' as const,
    summary: '已写入文件',
  }

  const readSteps = [
    {
      tool: 'search_text' as const,
      path: 'src',
      input: { query: 'pendingToolApproval' },
      status: 'completed' as const,
      summary: '4 处匹配',
      durationMs: 24,
    },
    {
      tool: 'read_file' as const,
      path: 'src/missing.ts',
      input: { startLine: 1, lineCount: 60 },
      status: 'failed' as const,
      summary: '文件不存在',
      durationMs: 12,
    },
  ]
  const readGroup = formatReadGroupSummary(readSteps.map((step, index) => ({ step, index })))
  expect(readGroup.tone).toBe('danger')
  expect(readGroup.totalDurationMs).toBe(36)
  expect(readGroup.failedRows).toHaveLength(1)
  expect(readGroup.rows[0]?.primary).toBe('"pendingToolApproval"')
  expect(readGroup.rows[1]?.detail).toBe('L1–60')

  expect(
    summarizeWorkflowDurationMs(
      [
        { kind: 'thinking', id: 't-1', text: 'first', durationMs: 2500 },
        { kind: 'thinking', id: 't-2', text: 'live', active: true },
      ],
      readSteps,
      1400,
    ),
  ).toBe(3936)
  expect(
    summarizeWorkflowDurationMs([{ kind: 'note', id: 'n-1', text: '说明' }], []),
  ).toBeUndefined()

  // Legacy message without process falls back cleanly.
  const legacyEntries = resolveProcessEntries({
    thinking: '旧版思考',
    toolSteps: [...readSteps, editStep, commandStep],
    status: 'complete',
    content: '完成',
  })
  expect(legacyEntries.map((entry) => entry.kind)).toEqual([
    'thinking',
    'tool',
    'tool',
    'tool',
    'tool',
  ])
})

test('newAttachments preserves skip deduplication by default and renames repeated pasted screenshots', () => {
  const pngA = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'image.png', {
    type: 'image/png',
  })
  const pngB = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])], 'image.png', {
    type: 'image/png',
  })
  const noteA = new File(['hello'], 'notes.markdown', { type: 'text/plain' })
  const noteB = new File(['world'], 'notes.markdown', { type: 'text/plain' })

  const skipped = newAttachments([], [noteA, noteB])
  expect(skipped.map(({ file }) => file.name)).toEqual(['notes.markdown'])

  const firstPaste = newAttachments([], [pngA], { deduplicate: 'rename' })
  expect(firstPaste.map(({ file }) => file.name)).toEqual(['截图-1.png'])

  const secondPaste = newAttachments(firstPaste, [pngB, noteA, noteB], { deduplicate: 'rename' })
  expect(secondPaste.map(({ file }) => file.name)).toEqual([
    '截图-2.png',
    'notes.markdown',
    'notes-2.markdown',
  ])

  expect(formatAttachmentSize(512)).toBe('512 B')
  expect(formatAttachmentSize(14_336)).toBe('14 KB')
  expect(formatAttachmentSize(1_572_864)).toBe('1.5 MB')
  expect(attachmentExtensionBadge('notes.markdown', 'text/plain')).toBe('MD')
  expect(attachmentExtensionBadge('README', 'text/plain')).toBe('TXT')
})

test('mcp_tool steps map cleanly into session artifacts, statuses, and process summaries', () => {
  const pendingStep = {
    tool: 'mcp_tool' as const,
    status: 'waiting_approval' as const,
    mcp: {
      serverId: 'srv-1',
      serverName: 'Docs MCP',
      toolName: 'search_docs',
      argsPreview: '{\n  "query": "mcp"\n}',
    },
    approval: {
      id: '11111111-1111-4111-8111-111111111111',
      mcp: {
        serverId: 'srv-1',
        serverName: 'Docs MCP',
        toolName: 'search_docs',
        argsPreview: '{\n  "query": "mcp"\n}',
      },
    },
  }
  const doneStep = {
    tool: 'mcp_tool' as const,
    status: 'completed' as const,
    mcp: {
      serverId: 'srv-1',
      serverName: 'Docs MCP',
      toolName: 'search_docs',
    },
    summary: '调用完成',
    output: 'result text',
    durationMs: 42,
  }
  const assistant: Message = {
    id: 'assistant-mcp',
    role: 'assistant',
    content: '已查询文档',
    createdAt: timestamp,
    status: 'complete',
    toolSteps: [pendingStep, doneStep],
  }
  const artifacts = collectSessionArtifacts([
    { id: 'user-mcp', role: 'user', content: '查文档', createdAt: timestamp, status: 'complete' },
    assistant,
  ])
  expect(artifacts).toHaveLength(2)
  expect(artifacts[0]).toMatchObject({
    kind: 'mcp',
    tool: 'mcp_tool',
    title: 'search_docs',
    path: 'Docs MCP / search_docs',
    pending: true,
    approvalId: '11111111-1111-4111-8111-111111111111',
  })
  expect(artifacts[1]).toMatchObject({
    kind: 'mcp',
    tool: 'mcp_tool',
    output: 'result text',
    pending: false,
  })
  expect(resolveStepStatus(pendingStep)).toEqual({ label: '待审批', tone: 'warning' })
  expect(resolveStepStatus(doneStep)).toEqual({ label: '调用完成', tone: 'success' })
  expect(formatStepTarget(doneStep)).toBe('Docs MCP · search_docs')
  expect(resolveProcessEntries(assistant)).toHaveLength(2)
})

test('summarizeTurnDeliverables deduplicates files by line count, keeps only unresolved alerts, and finds revisions', () => {
  const diffCreate = '--- /dev/null\n+++ src/new.ts\n@@ -0,0 +1,2 @@\n+const a = 1\n+const b = 2\n'
  const diffEdit = '--- src/new.ts\n+++ src/new.ts\n@@ -1,2 +1,2 @@\n-const a = 1\n+const a = 2\n'
  const diffLarge =
    '--- src/large.ts\n+++ src/large.ts\n@@ -1,2 +1,5 @@\n-old1\n-old2\n+new1\n+new2\n+new3\n+new4\n'
  const diffDelete = '--- src/old.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-export const dead = true\n'
  const diffRecreate =
    '--- /dev/null\n+++ src/old.ts\n@@ -0,0 +1,1 @@\n+export const reborn = true\n'
  const diffRemove = '--- src/gone.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-remove\n'

  const assistant: Message = {
    id: 'a-dlv',
    role: 'assistant',
    content: '已完成修改并通过验证。',
    createdAt: timestamp,
    status: 'complete',
    toolSteps: [
      { tool: 'read_file', path: 'src/new.ts', status: 'completed' },
      { tool: 'create_file', path: 'src/new.ts', status: 'completed', appliedDiff: diffCreate },
      {
        tool: 'edit_file',
        path: 'src/new.ts',
        status: 'completed',
        appliedDiff: diffEdit,
        diffTruncated: true,
      },
      { tool: 'delete_file', path: 'src/old.ts', status: 'completed', appliedDiff: diffDelete },
      { tool: 'create_file', path: 'src/old.ts', status: 'completed', appliedDiff: diffRecreate },
      { tool: 'edit_file', path: 'src/large.ts', status: 'completed', appliedDiff: diffLarge },
      { tool: 'delete_file', path: 'src/gone.ts', status: 'completed', appliedDiff: diffRemove },
      { tool: 'edit_file', path: 'src/ignored.ts', status: 'superseded' },
      { tool: 'edit_file', path: 'src/rejected.ts', status: 'rejected' },
      {
        tool: 'run_command',
        path: '.',
        status: 'failed',
        summary: '退出码 1',
        durationMs: 420,
        command: { program: 'pnpm', args: ['test'] },
        output: 'RUN vitest\nAssertionError: expected 1 to be 2\n[输出已截断]',
      },
      {
        tool: 'run_command',
        path: '.',
        status: 'completed',
        summary: '退出码 0',
        durationMs: 510,
        command: { program: 'pnpm', args: ['test'] },
        output: 'PASS 12 tests',
      },
      {
        tool: 'run_command',
        path: 'apps/web',
        status: 'failed',
        summary: '退出码 1',
        durationMs: 180,
        command: { program: 'pnpm', args: ['test'] },
        output: 'FAIL apps/web\nTypeError: boom\n[stderr]',
      },
      {
        tool: 'mcp_tool',
        status: 'completed',
        summary: '命中 3 篇',
        durationMs: 90,
        mcp: { serverId: 's1', serverName: 'Docs', toolName: 'search' },
      },
      {
        tool: 'mcp_tool',
        status: 'failed',
        summary: '超时',
        durationMs: 120,
        mcp: { serverId: 's1', serverName: 'Docs', toolName: 'get_doc' },
        output: 'Error: MCP request timed out\n[stderr]',
      },
    ],
  }

  const artifacts = collectSessionArtifacts([
    { id: 'u-dlv', role: 'user', content: '执行重构', createdAt: timestamp, status: 'complete' },
    assistant,
  ])
  const artifactsById = new Map(artifacts.map((item) => [item.id, item]))
  const summary = summarizeTurnDeliverables(assistant.id, assistant.toolSteps, artifactsById)

  // Non-effective steps are excluded; deleted file sorts first, then remaining files sort by changed lines descending.
  expect(
    summary.files.map((file) => ({
      path: file.path,
      kind: file.changeKind,
      edits: file.editCount,
      lines: file.added + file.removed,
    })),
  ).toEqual([
    { path: 'src/gone.ts', kind: 'deleted', edits: 1, lines: 1 },
    { path: 'src/large.ts', kind: 'modified', edits: 1, lines: 6 },
    { path: 'src/new.ts', kind: 'added', edits: 2, lines: 4 },
    { path: 'src/old.ts', kind: 'modified', edits: 2, lines: 2 },
  ])
  expect(summary.files[2]).toMatchObject({
    added: 3,
    removed: 1,
    diffTruncated: true,
    latestArtifactId: 'a-dlv:2',
    artifactIds: ['a-dlv:1', 'a-dlv:2'],
  })
  expect(summary.totalAdded).toBe(8)
  expect(summary.totalRemoved).toBe(5)
  expect(summary.totalDiffTruncated).toBe(true)

  // Deliverables strictly retain net completed file modifications only (commands & MCP stay in ProcessRail).
  expect(summary.hasRenderableReceipt).toBe(true)
  expect(summary.files[0]?.latestArtifactId).toBe('a-dlv:6')

  // findSameTargetRevisions still resolves both repeated file edits and retried passing commands.
  expect(
    findSameTargetRevisions(artifacts, artifactsById.get('a-dlv:2')!).map((a) => a.id),
  ).toEqual(['a-dlv:1', 'a-dlv:2'])
  expect(
    findSameTargetRevisions(artifacts, artifactsById.get('a-dlv:10')!).map((a) => a.id),
  ).toEqual(['a-dlv:9', 'a-dlv:10'])
  expect(findSameTargetRevisions(artifacts, artifactsById.get('a-dlv:11')!)).toEqual([])
  expect(findSameTargetRevisions(artifacts, artifactsById.get('a-dlv:12')!)).toEqual([])
})

test('sumToolStepsDurationMs merges overlapping parallel intervals, falls back for legacy steps, and handles concurrent read groups', () => {
  const parallelSteps = [
    {
      tool: 'read_file' as const,
      path: 'src/a.ts',
      status: 'completed' as const,
      startedAt: '2026-12-09T10:00:00.000Z',
      durationMs: 400,
    },
    {
      tool: 'search_text' as const,
      path: 'src',
      status: 'completed' as const,
      startedAt: '2026-12-09T10:00:00.100Z',
      durationMs: 200,
    },
    {
      tool: 'find_files' as const,
      path: 'src',
      status: 'completed' as const,
      startedAt: '2026-12-09T10:00:00.250Z',
      durationMs: 300,
    },
    // Separate disjoint sequential step (simulates approval pause already excluded from durationMs).
    {
      tool: 'edit_file' as const,
      path: 'src/a.ts',
      status: 'completed' as const,
      startedAt: '2026-12-09T10:00:05.000Z',
      durationMs: 150,
    },
    // Legacy step without startedAt falls back cleanly.
    {
      tool: 'read_file' as const,
      path: 'src/legacy.ts',
      status: 'completed' as const,
      durationMs: 50,
    },
  ]

  // [0, 400] ∪ [100, 300] ∪ [250, 550] = 550ms, plus disjoint 150ms + legacy 50ms = 750ms.
  expect(sumToolStepsDurationMs(parallelSteps)).toBe(750)
  expect(
    summarizeWorkflowDurationMs(
      [{ kind: 'thinking', id: 't-1', text: 'plan', durationMs: 1250 }],
      parallelSteps,
    ),
  ).toBe(2000)

  // Live tool steps merge with overlapping completed intervals while waiting_approval stays paused.
  const liveNowMs = Date.parse('2026-12-09T10:00:10.000Z')
  const inFlightSteps = [
    {
      tool: 'read_file' as const,
      path: 'src/a.ts',
      status: 'completed' as const,
      startedAt: '2026-12-09T10:00:00.000Z',
      durationMs: 2000,
    },
    {
      tool: 'run_command' as const,
      path: '.',
      status: 'applying' as const,
      startedAt: '2026-12-09T10:00:01.000Z',
    },
    {
      tool: 'edit_file' as const,
      path: 'src/b.ts',
      status: 'waiting_approval' as const,
      startedAt: '2026-12-09T10:00:05.000Z',
    },
  ]
  // [0, 2000] ∪ [1000, 10000] = 10000ms (waiting_approval excluded).
  expect(sumToolStepsDurationMs(inFlightSteps, liveNowMs)).toBe(10_000)
  expect(
    summarizeWorkflowDurationMs(
      [{ kind: 'thinking', id: 't-1', text: 'plan', durationMs: 1500 }],
      inFlightSteps,
      undefined,
      liveNowMs,
    ),
  ).toBe(11_500)

  // Out-of-order completion: step 1 completed while step 0 and step 2 are still running.
  const twoRunning = formatReadGroupSummary(
    [
      { step: { tool: 'read_file', path: 'src/a.ts', status: 'running' }, index: 0 },
      {
        step: {
          tool: 'search_text',
          path: 'src',
          input: { query: 'foo' },
          status: 'completed',
          summary: '1 处匹配',
          startedAt: '2026-12-09T10:00:00.000Z',
          durationMs: 100,
        },
        index: 1,
      },
      { step: { tool: 'find_files', path: 'src', status: 'running' }, index: 2 },
    ],
    'running',
  )
  expect(twoRunning.running).toBe(true)
  expect(twoRunning.tone).toBe('active')
  expect(twoRunning.summary).toBe('正在并行查阅 2 处（1/3）…')

  // When only step 0 remains running after step 1 finished, summary focuses on step 0 rather than last item.
  const oneRemaining = formatReadGroupSummary([
    { step: { tool: 'read_file', path: 'src/slow.ts', status: 'running' }, index: 0 },
    {
      step: { tool: 'read_file', path: 'src/fast.ts', status: 'completed', summary: '10 行' },
      index: 1,
    },
  ])
  expect(oneRemaining.running).toBe(true)
  expect(oneRemaining.summary).toBe('正在读取 src/slow.ts…')

  // pendingToolApproval locates waiting_approval even when not the last step.
  const approval = {
    id: '22222222-2222-4222-8222-222222222222',
    diff: '-a\n+b\n',
  }
  const msgWithNonLastApproval: Message = {
    id: 'm-approval',
    role: 'assistant',
    content: '',
    createdAt: timestamp,
    status: 'streaming',
    toolSteps: [
      { tool: 'edit_file', path: 'src/a.ts', status: 'waiting_approval', approval },
      { tool: 'read_file', path: 'src/b.ts', status: 'completed' },
    ],
  }
  expect(pendingToolApproval(msgWithNonLastApproval)).toEqual(approval)
})

test('applyRunEvent handles tool_output_delta and process_steer across run lifecycle', () => {
  const initial: ConversationSnapshot = {
    conversation: {
      id: 'conv-sse-p2',
      title: 'SSE Phase 2',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
    },
    run: {
      id: 'run-p2',
      conversationId: 'conv-sse-p2',
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: '执行测试',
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
            tool: 'run_command',
            path: '.',
            status: 'applying',
            command: { program: 'pnpm', args: ['test'] },
          },
        ],
        process: [
          {
            kind: 'thinking',
            id: 't-1',
            text: '准备跑测试',
            startedAt: timestamp,
            active: true,
          },
          { kind: 'tool', stepIndex: 0 },
        ],
      },
    ],
    sequence: 1,
  }

  const withTail = applyRunEvent(initial, {
    apiVersion: 1,
    conversationId: 'conv-sse-p2',
    runId: 'run-p2',
    sequence: 2,
    type: 'message.tool_output_delta',
    messageId: 'a-1',
    stepIndex: 0,
    outputTail: 'RUN vitest\nPASS 3 tests',
  })
  expect(withTail?.messages[1]?.toolSteps?.[0]?.output).toBe('RUN vitest\nPASS 3 tests')

  const withSteer = applyRunEvent(withTail, {
    apiVersion: 1,
    conversationId: 'conv-sse-p2',
    runId: 'run-p2',
    sequence: 3,
    type: 'message.process_steer',
    messageId: 'a-1',
    entry: {
      kind: 'steer',
      id: 's-1',
      text: '停止测试，改检查样式',
      createdAt: timestamp,
      delivery: 'immediate',
    },
  })
  const proc = withSteer?.messages[1]?.process ?? []
  expect(proc.find((entry) => entry.kind === 'thinking')?.active).toBeUndefined()
  expect(proc.at(-1)).toMatchObject({ kind: 'steer', id: 's-1', delivery: 'immediate' })

  const finished = applyRunEvent(withSteer, {
    apiVersion: 1,
    conversationId: 'conv-sse-p2',
    runId: 'run-p2',
    sequence: 4,
    type: 'run.updated',
    run: { ...initial.run!, status: 'completed' },
  })
  expect(finished?.run?.status).toBe('completed')
})

test('acp_tool steps produce ACP artifacts, target labels, status labels, and pending approvals', () => {
  const acpMeta = {
    profileId: 'prof-codex',
    profileName: 'OpenAI Codex',
    toolName: 'execute',
    title: 'Run pnpm test',
    kind: 'execute',
    locations: ['package.json:1'],
    inputPreview: '{"cmd":"pnpm test"}',
  }
  const acpApproval = {
    id: '33333333-3333-4333-8333-333333333333',
    acp: acpMeta,
    options: [
      { optionId: 'opt-allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'opt-allow-always', name: 'Always allow', kind: 'allow_always' },
      { optionId: 'opt-reject-once', name: 'Reject once', kind: 'reject_once' },
      { optionId: 'opt-reject-always', name: 'Always reject', kind: 'reject_always' },
    ],
    diff: '--- a/package.json\n+++ b/package.json\n@@ -1,1 +1,1 @@\n-old\n+new',
  }
  const assistant: Message = {
    id: 'm-acp',
    role: 'assistant',
    content: '',
    createdAt: timestamp,
    status: 'streaming',
    toolSteps: [
      {
        tool: 'acp_tool',
        path: 'package.json:1',
        acp: acpMeta,
        status: 'waiting_approval',
        approval: acpApproval,
      },
      {
        tool: 'acp_tool',
        acp: { ...acpMeta, title: 'Create notes' },
        status: 'completed',
        appliedDiff: '--- /dev/null\n+++ b/notes.md\n@@ -0,0 +1,1 @@\n+hello',
        output: 'ok',
      },
      {
        tool: 'acp_tool',
        acp: { ...acpMeta, title: 'Inspect repo', locations: ['README.md'] },
        status: 'completed',
        output: 'clean',
      },
      {
        tool: 'acp_tool',
        acp: {
          ...acpMeta,
          kind: 'other',
          toolName: 'lookup',
          title: 'External lookup',
          locations: ['docs/spec.md'],
        },
        status: 'completed',
        output: 'found',
      },
      {
        tool: 'acp_tool',
        acp: {
          ...acpMeta,
          kind: 'read',
          toolName: 'read_file',
          title: 'File src/app.ts',
          locations: ['src/app.ts'],
        },
        status: 'completed',
        output: 'contents',
      },
    ],
  }

  expect(resolveStepStatus(assistant.toolSteps![0]!)).toEqual({ label: '待审批', tone: 'warning' })
  expect(formatStepTarget(assistant.toolSteps![0]!)).toBe('OpenAI Codex · Run pnpm test')
  expect(pendingToolApproval(assistant)).toEqual(acpApproval)

  const artifacts = collectSessionArtifacts([
    { id: 'u-acp', role: 'user', content: 'run tests', createdAt: timestamp, status: 'complete' },
    assistant,
  ])
  // Read-only ACP steps without diff/approval route into process reads instead of workbench artifacts.
  expect(artifacts).toHaveLength(4)
  expect(artifacts[0]).toMatchObject({
    kind: 'acp',
    presentation: 'file_change',
    fileChangeKind: 'modified',
    tool: 'acp_tool',
    title: 'package.json',
    path: 'package.json',
    pending: true,
    approvalId: acpApproval.id,
    approvalOptions: acpApproval.options,
    diff: acpApproval.diff,
    diffStats: { added: 1, removed: 1 },
  })
  expect(hasArtifactDiff(artifacts[0])).toBe(true)
  expect(artifacts[1]).toMatchObject({
    kind: 'acp',
    presentation: 'file_change',
    fileChangeKind: 'added',
    tool: 'acp_tool',
    title: 'notes.md',
    path: 'notes.md',
    output: 'ok',
    diffStats: { added: 1, removed: 0 },
    pending: false,
  })
  expect(artifacts[2]).toMatchObject({
    kind: 'acp',
    presentation: 'command',
    tool: 'acp_tool',
    title: 'Inspect repo',
    path: 'README.md',
    pending: false,
  })
  expect(artifacts[3]).toMatchObject({
    kind: 'acp',
    presentation: 'tool',
    tool: 'acp_tool',
    title: 'External lookup',
    path: 'docs/spec.md',
    pending: false,
  })

  // Completed ACP file-diff artifacts flow into TurnDeliverables identically to built-in edits (pending approvals stay out until applied).
  const artifactsById = new Map(artifacts.map((item) => [item.id, item]))
  const deliverables = summarizeTurnDeliverables(assistant.id, assistant.toolSteps, artifactsById)
  expect(deliverables.files.map((file) => [file.path, file.changeKind])).toEqual([
    ['notes.md', 'added'],
  ])
  const nav = buildInspectorNav(artifacts, artifacts[0]!)
  expect(nav.currentTurnFiles.map((entry) => entry.detail)).toEqual(['package.json', 'notes.md'])
  expect(nav.currentTurnTools.map((entry) => entry.label)).toEqual([
    'Inspect repo',
    'External lookup',
  ])
  expect(nav.stepperScope).toBe('turn-files')

  const repeatedAcpDiffs = collectSessionArtifacts([
    { id: 'u-rep', role: 'user', content: 'edit twice', createdAt: timestamp, status: 'complete' },
    {
      id: 'm-rep',
      role: 'assistant',
      content: 'done',
      createdAt: timestamp,
      status: 'complete',
      toolSteps: [
        {
          tool: 'acp_tool',
          acp: acpMeta,
          status: 'completed',
          appliedDiff: '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n-1\n+2',
        },
        {
          tool: 'acp_tool',
          acp: acpMeta,
          status: 'completed',
          appliedDiff: '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n-2\n+3',
        },
      ],
    },
  ])
  expect(findSameTargetRevisions(repeatedAcpDiffs, repeatedAcpDiffs[1]!)).toHaveLength(2)

  const partitioned = partitionAcpApprovalOptions(acpApproval.options)
  expect(partitioned.primaryApprove?.optionId).toBe('opt-allow-once')
  expect(partitioned.secondaryApprove?.optionId).toBe('opt-allow-always')
  expect(partitioned.primaryReject?.optionId).toBe('opt-reject-once')
  expect(partitioned.extraOptions.map((o) => o.optionId)).toEqual(['opt-reject-always'])
  expect(formatAcpPermissionOptionLabel(partitioned.secondaryApprove!)).toBe('始终允许')
  expect(formatAcpPermissionOptionLabel({ optionId: 'custom', name: 'Session trust' })).toBe(
    'Session trust',
  )
})

test('mergeDraftContents retains, overrides, and clears agentId and sessionOptions cleanly', () => {
  const base: DraftContents = {
    ...emptyDraft,
    text: 'hello',
    agentId: toAcpAgentId('acp-agy'),
    sessionOptions: { model: 'gemini-4-neon' },
  }
  expect(mergeDraftContents(base, { text: 'more' }).agentId).toBe('acp:acp-agy')
  expect(mergeDraftContents(base, { text: 'more' }).sessionOptions).toEqual({
    model: 'gemini-4-neon',
  })
  expect(
    mergeDraftContents(base, { agentId: toAcpAgentId('acp-codex'), sessionOptions: undefined }),
  ).toMatchObject({ agentId: 'acp:acp-codex', sessionOptions: undefined })
  expect(mergeDraftContents(base, { agentId: BUILTIN_PI_AGENT_ID }).agentId).toBe('builtin:pi')
  expect(mergeDraftContents(base, { agentId: undefined }).agentId).toBeUndefined()
})

test('resolveSessionState unifies draft and persisted capabilities for Pi and ACP sessions', () => {
  const agyProfile: AcpAgentView = {
    id: 'acp-agy',
    name: 'Antigravity (agy)',
    preset: 'agy',
    enabled: true,
    command: 'agy',
    args: ['acp'],
    hasEnv: false,
    envKeys: [],
    timeoutMs: 30_000,
    status: 'connected',
    supportsImages: true,
    supportsMcpHttp: false,
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        currentValue: 'gemini-4-neon',
        options: [
          { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
          { value: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
        ],
      },
    ],
  }

  const acpDraft = resolveSessionState({
    selectedId: null,
    snapshot: null,
    meta: null,
    model: null,
    hasAgent: true,
    draftAgentId: toAcpAgentId('acp-agy'),
    draftSessionOptions: { model: 'claude-sonnet-5-5' },
    acpEnabled: true,
    acpProfiles: [agyProfile],
    acpLoaded: true,
    mcpEnabled: true,
    mcpStdioEnabled: true,
  })
  expect(acpDraft).toMatchObject({
    agent: { id: 'acp:acp-agy', kind: 'acp', label: 'Antigravity (agy)', preset: 'agy' },
    ready: true,
    capabilities: {
      approvalModel: 'approval_gate',
      supportsImages: true,
      supportsMcp: true,
      supportsMcpHttp: false,
      supportsRegenerate: false,
    },
  })
  expect(acpDraft.options?.[0]?.currentValue).toBe('claude-sonnet-5-5')

  const acpUnavailable = resolveSessionState({
    selectedId: null,
    snapshot: null,
    meta: null,
    model: null,
    hasAgent: true,
    draftAgentId: toAcpAgentId('acp-missing'),
    acpEnabled: true,
    acpProfiles: [agyProfile],
    acpLoaded: true,
    mcpEnabled: true,
    mcpStdioEnabled: false,
  })
  expect(acpUnavailable.ready).toBe(false)
  expect(acpUnavailable.recoveryTarget).toBe('acp')
  expect(acpUnavailable.capabilities.supportsMcp).toBe(false)

  const piDraft = resolveSessionState({
    selectedId: null,
    snapshot: null,
    meta: null,
    model: {
      selection: null,
      target: null,
      model: { provider: 'demo', id: 'claude' },
      configured: true,
      supportsImages: true,
    },
    hasAgent: false,
    draftAgentId: BUILTIN_PI_AGENT_ID,
    acpEnabled: true,
    acpProfiles: [agyProfile],
    acpLoaded: true,
    mcpEnabled: true,
    mcpStdioEnabled: false,
  })
  expect(piDraft).toMatchObject({
    agent: { id: 'builtin:pi', kind: 'pi' },
    ready: true,
    capabilities: {
      approvalModel: 'workspace_tiers',
      supportsImages: true,
      supportsMcp: true,
      supportsMcpHttp: true,
      supportsRegenerate: true,
    },
  })
})

test('resolveConversationStatus, unread outcomes, and scope aggregation follow 4-state rules without false unreads', () => {
  const idleLive = {
    selectedId: 'c-selected',
    snapshot: null,
    active: false,
    sending: false,
    waitingApproval: false,
    reconnecting: false,
  }

  // Historical completed/failed/interrupted runs without unread ledger entries never show badges.
  const historicalCompleted: Conversation = {
    id: 'c-hist-done',
    title: '历史已完成',
    createdAt: timestamp,
    updatedAt: timestamp,
    activity: { status: 'completed', runId: 'run-old-1', updatedAt: timestamp },
  }
  const historicalFailed: Conversation = {
    id: 'c-hist-fail',
    title: '历史失败',
    createdAt: timestamp,
    updatedAt: timestamp,
    activity: { status: 'failed', runId: 'run-old-2', updatedAt: timestamp },
  }
  expect(resolveConversationStatus(historicalCompleted, idleLive, {})).toEqual({ isBusy: false })
  expect(resolveConversationStatus(historicalFailed, idleLive, {})).toEqual({ isBusy: false })

  // Background active states map cleanly (cancelling folds visually into running).
  const runningConv: Conversation = {
    id: 'c-run',
    title: '后台运行',
    createdAt: timestamp,
    updatedAt: timestamp,
    activity: {
      status: 'running',
      runId: 'run-a',
      updatedAt: timestamp,
      tool: 'edit_file',
      summary: 'App.tsx',
    },
  }
  const cancellingConv: Conversation = {
    id: 'c-cancel',
    title: '正在停止',
    createdAt: timestamp,
    updatedAt: timestamp,
    activity: { status: 'cancelling', runId: 'run-b', updatedAt: timestamp },
  }
  const waitingConv: Conversation = {
    id: 'c-wait',
    title: '等待审批',
    createdAt: timestamp,
    updatedAt: timestamp,
    activity: {
      status: 'waiting_approval',
      runId: 'run-c',
      updatedAt: timestamp,
      tool: 'run_command',
      summary: 'pnpm',
    },
  }
  expect(resolveConversationStatus(runningConv, idleLive, {})).toEqual({
    status: 'running',
    isBusy: true,
    detail: '正在修改文件 App.tsx',
  })
  expect(resolveConversationStatus(cancellingConv, idleLive, {})).toEqual({
    status: 'running',
    isBusy: true,
    detail: '正在停止…',
  })
  expect(resolveConversationStatus(waitingConv, idleLive, {})).toEqual({
    status: 'waiting_approval',
    isBusy: true,
    detail: '等待审批 · 执行命令 pnpm',
  })

  // Unread ledger marks unread_done / failed only for matching runId on non-selected conversations.
  const unreadLedger = {
    'c-hist-done': { runId: 'run-old-1', kind: 'done' as const },
    'c-hist-fail': { runId: 'run-old-2', kind: 'failed' as const },
    'c-selected': { runId: 'run-sel', kind: 'done' as const },
  }
  const selectedConv: Conversation = {
    id: 'c-selected',
    title: '当前选中',
    createdAt: timestamp,
    updatedAt: timestamp,
    activity: { status: 'completed', runId: 'run-sel', updatedAt: timestamp },
  }
  expect(resolveConversationStatus(historicalCompleted, idleLive, unreadLedger).status).toBe(
    'unread_done',
  )
  expect(resolveConversationStatus(historicalFailed, idleLive, unreadLedger).status).toBe('failed')
  expect(resolveConversationStatus(selectedConv, idleLive, unreadLedger).status).toBeUndefined()

  // Current conversation live reconnecting folds visually into running with precise tooltip detail.
  expect(
    resolveConversationStatus(
      selectedConv,
      { ...idleLive, active: true, reconnecting: true },
      unreadLedger,
    ),
  ).toEqual({
    status: 'running',
    isBusy: true,
    detail: '正在重连…',
  })

  // Aggregation enforces waiting_approval > failed > running > unread_done priority and filter buckets.
  const all = [historicalCompleted, historicalFailed, runningConv, waitingConv, selectedConv]
  const statusMap = new Map(
    all.map((conv) => [conv.id, resolveConversationStatus(conv, idleLive, unreadLedger)]),
  )
  const summary = aggregateConversationStatuses(all, statusMap)
  expect(summary).toEqual({
    highest: 'waiting_approval',
    waitingApproval: 1,
    failed: 1,
    running: 1,
    unreadDone: 1,
    attentionCount: 3,
    activeCount: 2,
  })
  expect(formatScopeStatusDetail(summary)).toBe('1 待审批 · 1 失败')
  expect(matchesStatusFilter('waiting_approval', 'attention')).toBe(true)
  expect(matchesStatusFilter('waiting_approval', 'active')).toBe(true)
  expect(matchesStatusFilter('running', 'attention')).toBe(false)
  expect(matchesStatusFilter('running', 'active')).toBe(true)
  expect(matchesStatusFilter('unread_done', 'attention')).toBe(true)
  expect(matchesStatusFilter('unread_done', 'active')).toBe(false)
  expect(matchesStatusFilter(undefined, 'all')).toBe(true)
  expect(matchesStatusFilter(undefined, 'attention')).toBe(false)

  // Activity stream patch & reconnect snapshot preserve historical rows and clear stale busy rows.
  const patched = patchConversationActivity([runningConv, historicalCompleted], 'c-run', null)
  expect(patched.found).toBe(true)
  expect(patched.next?.[0]?.activity).toBeUndefined()
  expect(patched.next?.[1]?.activity?.status).toBe('completed')

  const synced = applyConversationActivitySnapshot(
    [runningConv, historicalCompleted],
    [{ conversationId: 'c-new', activity: waitingConv.activity! }],
  )
  expect(synced.hasMissingIds).toBe(true)
  expect(synced.hadStaleBusy).toBe(true)
  expect(synced.next?.[0]?.activity).toBeUndefined()
  expect(synced.next?.[1]?.activity?.status).toBe('completed')
})

test('applyRunEvent streams process_note_delta, promotes same-id process_note in place, and clears stale drafts', () => {
  const base = { apiVersion: 1 as const, conversationId: 'conversation-1', runId: 'run-1' }
  let snap: ConversationSnapshot | undefined = makeSnapshot(1)

  snap = applyRunEvent(snap, {
    ...base,
    sequence: 2,
    type: 'message.thinking_delta',
    messageId: 'assistant-1',
    entryId: 't-1',
    startedAt: timestamp,
    delta: '先规划步骤',
  })
  snap = applyRunEvent(snap, {
    ...base,
    sequence: 3,
    type: 'message.process_note_delta',
    messageId: 'assistant-1',
    entryId: 'n-1',
    startedAt: '2026-11-29T00:00:01.000Z',
    delta: '准备读取',
  })
  snap = applyRunEvent(snap, {
    ...base,
    sequence: 4,
    type: 'message.process_note_delta',
    messageId: 'assistant-1',
    entryId: 'n-1',
    delta: ' src/app.ts。',
  })

  let msg = snap!.messages[1]!
  expect(msg.content).toBe('')
  expect(msg.process).toHaveLength(2)
  expect(msg.process?.[0]).toMatchObject({ kind: 'thinking', id: 't-1' })
  expect(msg.process?.[0]?.kind === 'thinking' ? msg.process[0].active : undefined).toBeUndefined()
  expect(msg.process?.[1]).toEqual({
    kind: 'note',
    id: 'n-1',
    text: '准备读取 src/app.ts。',
    startedAt: '2026-11-29T00:00:01.000Z',
    active: true,
  })

  // Same-id process_note promotes the live draft in place without duplicating entries.
  snap = applyRunEvent(snap, {
    ...base,
    sequence: 5,
    type: 'message.process_note',
    messageId: 'assistant-1',
    entry: { kind: 'note', id: 'n-1', text: '准备读取 src/app.ts。' },
  })
  msg = snap!.messages[1]!
  expect(msg.process).toHaveLength(2)
  expect(msg.process?.[1]).toEqual({ kind: 'note', id: 'n-1', text: '准备读取 src/app.ts。' })

  // A subsequent live draft is cleared if a new thinking segment or final prose delta arrives.
  snap = applyRunEvent(snap, {
    ...base,
    sequence: 6,
    type: 'message.process_note_delta',
    messageId: 'assistant-1',
    entryId: 'n-2',
    delta: '未定型草稿',
  })
  expect(snap?.messages[1]?.process?.at(-1)).toMatchObject({
    kind: 'note',
    id: 'n-2',
    active: true,
  })

  snap = applyRunEvent(snap, {
    ...base,
    sequence: 7,
    type: 'message.delta',
    messageId: 'assistant-1',
    delta: '最终正文',
  })
  expect(snap?.messages[1]?.content).toBe('最终正文')
  expect(snap?.messages[1]?.process?.some((entry) => entry.kind === 'note' && entry.active)).toBe(
    false,
  )
})
