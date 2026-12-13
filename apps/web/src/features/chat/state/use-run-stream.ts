import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { replaceEqualDeep, useQueryClient } from '@tanstack/react-query'
import {
  getGetConversationQueryKey,
  type ConversationSnapshot,
  type ProcessEntry,
  type RunEvent,
} from '@/api'
import { isActiveRun, listenRunEvents } from '../run-events'
import { resolveProcessEntries, settleActiveThinkingEntries } from './process'

export type RunConnection = {
  runId: string
  status: 'connected' | 'reconnecting' | 'failed'
  error?: string
}

// HTTP reads can complete after a newer SSE frame has updated the same cache entry.
export function latestSnapshot(previous: unknown, next: unknown): unknown {
  const old = previous as ConversationSnapshot | undefined
  const fresh = next as ConversationSnapshot
  return old && old.conversation.id === fresh.conversation.id && old.sequence > fresh.sequence
    ? old
    : replaceEqualDeep(previous, next)
}

export function applyRunEvent(
  current: ConversationSnapshot | undefined,
  event: RunEvent,
): ConversationSnapshot | undefined {
  if (event.type === 'snapshot') return event.snapshot
  if (!current || current.run?.id !== event.runId || event.sequence <= current.sequence)
    return current
  if (event.type === 'run.updated') {
    const stillActive = isActiveRun(event.run)
    const { pendingSteers: _pendingSteers, ...rest } = current
    return {
      ...rest,
      sequence: event.sequence,
      run: event.run,
      ...(stillActive && current.pendingSteers?.length
        ? { pendingSteers: current.pendingSteers }
        : {}),
    }
  }
  if (event.type === 'run.steers_updated') {
    const { pendingSteers: _pendingSteers, ...rest } = current
    return {
      ...rest,
      sequence: event.sequence,
      ...(event.pendingSteers.length ? { pendingSteers: event.pendingSteers } : {}),
    }
  }
  const messageId = event.type === 'message.completed' ? event.message.id : event.messageId
  const messages = [...current.messages]
  const index = messages.findIndex(({ id }) => id === messageId)
  if (event.type === 'message.completed')
    messages[index < 0 ? messages.length : index] = event.message
  else {
    const message = messages[index]
    if (message) {
      if (event.type === 'message.delta') {
        const settledProcess = message.process
          ? settleActiveThinkingEntries(message.process)
          : undefined
        messages[index] = {
          ...message,
          content: message.content + event.delta,
          ...(settledProcess ? { process: settledProcess } : {}),
        }
      } else if (event.type === 'message.thinking_delta') {
        if (event.entryId) {
          const entries = resolveProcessEntries(message)
          const existingIndex = entries.findIndex(
            (entry) => entry.kind === 'thinking' && entry.id === event.entryId,
          )
          let nextThinking: string
          if (existingIndex >= 0) {
            const existing = entries[existingIndex] as Extract<ProcessEntry, { kind: 'thinking' }>
            const { durationMs: _durationMs, ...rest } = existing
            entries[existingIndex] = {
              ...rest,
              text: existing.text + event.delta,
              active: true,
            }
            nextThinking = (message.thinking ?? '') + event.delta
          } else {
            const settled = settleActiveThinkingEntries(entries)
            settled.push({
              kind: 'thinking',
              id: event.entryId,
              text: event.delta,
              ...(event.startedAt ? { startedAt: event.startedAt } : {}),
              active: true,
            })
            entries.length = 0
            entries.push(...settled)
            nextThinking = message.thinking ? `${message.thinking}\n\n${event.delta}` : event.delta
          }
          messages[index] = {
            ...message,
            thinking: nextThinking,
            process: entries,
          }
        } else {
          messages[index] = { ...message, thinking: (message.thinking ?? '') + event.delta }
        }
      } else if (event.type === 'message.process_note') {
        const entries = settleActiveThinkingEntries(resolveProcessEntries(message))
        const exists = entries.some((entry) => entry.kind === 'note' && entry.id === event.entry.id)
        if (!exists) entries.push(event.entry)
        messages[index] = { ...message, process: entries }
      } else if (event.type === 'message.process_steer') {
        const entries = settleActiveThinkingEntries(resolveProcessEntries(message))
        const exists = entries.some(
          (entry) => entry.kind === 'steer' && entry.id === event.entry.id,
        )
        if (!exists) entries.push(event.entry)
        messages[index] = { ...message, process: entries }
      } else if (event.type === 'message.tool_output_delta') {
        const existingSteps = message.toolSteps
        if (existingSteps && event.stepIndex >= 0 && event.stepIndex < existingSteps.length) {
          const nextSteps = [...existingSteps]
          nextSteps[event.stepIndex] = {
            ...existingSteps[event.stepIndex]!,
            output: event.outputTail,
          }
          messages[index] = { ...message, toolSteps: nextSteps }
        }
      } else {
        const entries = settleActiveThinkingEntries(resolveProcessEntries(message))
        const existingSteps = new Set(
          entries.filter((entry) => entry.kind === 'tool').map((entry) => entry.stepIndex),
        )
        for (let stepIndex = 0; stepIndex < event.toolSteps.length; stepIndex++) {
          if (!existingSteps.has(stepIndex)) entries.push({ kind: 'tool', stepIndex })
        }
        messages[index] = {
          ...message,
          toolSteps: event.toolSteps,
          ...(entries.length ? { process: entries } : {}),
        }
      }
    }
  }
  return { ...current, sequence: event.sequence, messages }
}

export function useRunStream({
  runId,
  active,
  selectedId,
  selectedRef,
  paused,
}: {
  runId: string | undefined
  active: boolean
  selectedId: string | null
  selectedRef: RefObject<string | null>
  paused: boolean
}) {
  const client = useQueryClient()
  const [runConnection, setRunConnection] = useState<RunConnection | null>(null)
  const stream = useRef<{ conversationId: string; reconnect: () => void } | null>(null)
  const connection = active && runConnection?.runId === runId ? runConnection : null

  const reconnect = useCallback(
    (id = selectedRef.current) => {
      const current = stream.current
      if (current?.conversationId === id && selectedRef.current === id) current.reconnect()
    },
    [selectedRef],
  )

  const resetConnection = useCallback(() => {
    setRunConnection(null)
  }, [])

  useEffect(() => {
    if (!runId || !active || !selectedId || paused) return
    const id = selectedId
    const queryKey = getGetConversationQueryKey(id)
    const reconnecting = { runId, status: 'reconnecting' } as const
    const isCurrent = () => selectedRef.current === id
    const listen = (signal: AbortSignal) => {
      void listenRunEvents(runId, signal, {
        onEvent: (event) => {
          if (!isCurrent() || event.conversationId !== id) return
          client.setQueryData<ConversationSnapshot>(queryKey, (current) =>
            applyRunEvent(current, event),
          )
          if (event.type === 'snapshot') setRunConnection({ runId, status: 'connected' })
        },
        onReconnect: () => {
          if (isCurrent()) setRunConnection(reconnecting)
        },
        onError: (error) => {
          if (isCurrent()) setRunConnection({ runId, status: 'failed', error: error.message })
        },
      })
    }
    let controller = new AbortController()
    stream.current = {
      conversationId: id,
      reconnect() {
        controller.abort()
        controller = new AbortController()
        setRunConnection(reconnecting)
        listen(controller.signal)
      },
    }
    listen(controller.signal)
    return () => {
      controller.abort()
      stream.current = null
    }
  }, [runId, active, selectedId, selectedRef, client, paused])

  return { connection, reconnect, resetConnection }
}
