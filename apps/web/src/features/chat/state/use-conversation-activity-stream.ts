import { useEffect, useEffectEvent, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ApiRequestError,
  ConversationActivityEvent as ConversationActivityEventSchema,
  ProtocolError,
  apiBase,
  getListConversationsQueryKey,
  type Conversation,
  type ConversationActivity,
  type ConversationActivityEvent,
  type ConversationActivityStatus,
} from '@/api'
import { readSseStream, reconnectDelay } from '../run-events'
import {
  isBusyActivity,
  isBusyActivityStatus,
  sameConversationActivity,
} from './conversation-activity'

const listKey = getListConversationsQueryKey()

export function parseConversationActivityEvent(data: string): ConversationActivityEvent {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch (cause) {
    throw new ProtocolError('服务端状态流事件不是有效 JSON，请刷新页面。', { cause })
  }
  try {
    return ConversationActivityEventSchema.parse(value)
  } catch (cause) {
    throw new ProtocolError('服务端状态流事件格式不兼容，请刷新页面。', { cause })
  }
}

export async function listenConversationActivityEvents(
  signal: AbortSignal,
  onEvent: (event: ConversationActivityEvent) => void,
): Promise<void> {
  let retries = 0
  while (!signal.aborted) {
    const startedAt = Date.now()
    let sawLiveUpdate = false
    try {
      await readSseStream(
        `${apiBase}/conversations/events`,
        signal,
        '服务端状态流格式不兼容，请刷新页面。',
        (payload) => {
          if (signal.aborted) return true
          const event = parseConversationActivityEvent(payload)
          if (event.type === 'activity.updated') sawLiveUpdate = true
          onEvent(event)
          return false
        },
      )
    } catch (cause) {
      if (signal.aborted) return
      if (
        cause instanceof ProtocolError ||
        (cause instanceof ApiRequestError && !cause.retryable)
      ) {
        return
      }
    }
    if (signal.aborted) return
    if (sawLiveUpdate || Date.now() - startedAt > 10_000) retries = 0
    await reconnectDelay(signal, Math.min(500 * 2 ** retries++, 5000))
  }
}

export function patchConversationActivity(
  list: Conversation[] | undefined,
  conversationId: string,
  activity: ConversationActivity | null,
): { next: Conversation[] | undefined; found: boolean } {
  if (!list) return { next: list, found: false }
  const index = list.findIndex((item) => item.id === conversationId)
  if (index < 0) return { next: list, found: false }
  const existing = list[index]!
  if (sameConversationActivity(existing.activity ?? null, activity)) {
    return { next: list, found: true }
  }
  const next = [...list]
  if (activity === null) {
    const { activity: _removed, ...rest } = existing
    next[index] = rest
  } else {
    next[index] = { ...existing, activity }
  }
  return { next, found: true }
}

export function applyConversationActivitySnapshot(
  list: Conversation[] | undefined,
  items: readonly { conversationId: string; activity: ConversationActivity }[],
): { next: Conversation[] | undefined; hasMissingIds: boolean; hadStaleBusy: boolean } {
  if (!list) return { next: list, hasMissingIds: false, hadStaleBusy: false }
  const byId = new Map(items.map((item) => [item.conversationId, item.activity]))
  const knownIds = new Set(list.map((item) => item.id))
  const hasMissingIds = items.some((item) => !knownIds.has(item.conversationId))
  let changed = false
  let hadStaleBusy = false
  const next = list.map((item) => {
    const live = byId.get(item.id)
    if (live) {
      if (sameConversationActivity(item.activity, live)) return item
      changed = true
      return { ...item, activity: live }
    }
    if (isBusyActivity(item.activity)) {
      changed = true
      hadStaleBusy = true
      const { activity: _stale, ...rest } = item
      return rest
    }
    return item
  })
  return { next: changed ? next : list, hasMissingIds, hadStaleBusy }
}

export function useConversationActivityStream({
  enabled,
  paused,
  onActivityUpdate,
}: {
  enabled: boolean
  paused: boolean
  onActivityUpdate: (
    conversationId: string,
    activity: ConversationActivity | null,
    previousStatus: ConversationActivityStatus | undefined,
  ) => void
}) {
  const client = useQueryClient()
  const knownStatuses = useRef(new Map<string, ConversationActivityStatus>())
  const hasConnectedOnce = useRef(false)

  const handleEvent = useEffectEvent((event: ConversationActivityEvent) => {
    if (event.type === 'activity.snapshot') {
      const reconnecting = hasConnectedOnce.current
      hasConnectedOnce.current = true
      const nextActiveIds = new Set(event.items.map((item) => item.conversationId))
      let shouldInvalidate = false
      if (reconnecting) {
        for (const [id, status] of knownStatuses.current) {
          if (isBusyActivityStatus(status) && !nextActiveIds.has(id)) {
            shouldInvalidate = true
            break
          }
        }
      }
      knownStatuses.current.clear()
      for (const item of event.items) {
        knownStatuses.current.set(item.conversationId, item.activity.status)
      }
      client.setQueryData<Conversation[]>(listKey, (current) => {
        const result = applyConversationActivitySnapshot(current, event.items)
        if (result.hasMissingIds || result.hadStaleBusy) shouldInvalidate = true
        return result.next
      })
      if (shouldInvalidate) {
        void client.invalidateQueries({ queryKey: listKey, exact: true })
      }
      return
    }

    const previousStatus = knownStatuses.current.get(event.conversationId)
    if (event.activity) knownStatuses.current.set(event.conversationId, event.activity.status)
    else knownStatuses.current.delete(event.conversationId)

    let missingConversation = false
    client.setQueryData<Conversation[]>(listKey, (current) => {
      const result = patchConversationActivity(current, event.conversationId, event.activity)
      if (current && !result.found && event.activity !== null) {
        missingConversation = true
      }
      return result.next
    })

    if (missingConversation) {
      void client.invalidateQueries({ queryKey: listKey, exact: true })
    }

    onActivityUpdate(event.conversationId, event.activity, previousStatus)
  })

  useEffect(() => {
    if (!enabled || paused) return
    const controller = new AbortController()
    void listenConversationActivityEvents(controller.signal, handleEvent)
    return () => {
      controller.abort()
    }
  }, [enabled, paused])
}
