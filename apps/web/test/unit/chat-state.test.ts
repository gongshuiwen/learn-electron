import fc from 'fast-check'
import { expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))

import type {
  Conversation,
  ConversationSnapshot,
  Message,
  Run,
  RunEvent,
  ThinkingLevel,
} from '@/api'
import {
  groupRecentConversations,
  recentTimeGroupMinItems,
} from '@/features/chat/state/conversation-groups'
import { applyRunEvent, latestSnapshot } from '@/features/chat/state/use-run-stream'
import type { DraftAttachment } from '@/features/chat/storage/attachments'
import {
  emptyDraft,
  mergeDraftContents,
  type DraftContents,
} from '@/features/chat/storage/draft-storage'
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
