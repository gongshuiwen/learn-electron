import {
  ApiRequestError,
  ProtocolError,
  RunEvent as RunEventSchema,
  apiBase,
  readRequestError,
  type Message,
  type Run,
  type RunEvent,
} from '@/api'

export function isActiveRun(run: Run | null | undefined): boolean {
  return run?.status === 'running' || run?.status === 'cancelling'
}

export function pendingToolApproval(message: Message | undefined) {
  return message?.toolSteps?.find((step) => step.status === 'waiting_approval')?.approval
}

export function parseRunEvent(data: string): RunEvent {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch (cause) {
    throw new ProtocolError('服务端事件不是有效 JSON，请刷新页面。', { cause })
  }
  try {
    return RunEventSchema.parse(value)
  } catch (cause) {
    throw new ProtocolError('服务端事件格式不兼容，请刷新页面。', { cause })
  }
}

export async function readSseStream(
  url: string,
  signal: AbortSignal,
  invalidStreamMessage: string,
  onData: (data: string) => boolean | void,
): Promise<boolean> {
  const response = await fetch(url, {
    signal,
    headers: { Accept: 'text/event-stream' },
  })
  if (!response.ok) throw await readRequestError(response)
  if (!response.body || !response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
    throw new ProtocolError(invalidStreamMessage)
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const lineParts: string[] = []
  let data: string[] = []
  let done = false
  try {
    while (!signal.aborted && !done) {
      const chunk = await reader.read()
      if (chunk.done) break
      // Full-history snapshots have no fixed frame limit. Join a long line once,
      // rather than copying it again for every network chunk.
      const text = decoder.decode(chunk.value, { stream: true })
      let start = 0
      let newline: number
      while ((newline = text.indexOf('\n', start)) !== -1) {
        lineParts.push(text.slice(start, newline))
        const line = lineParts.join('').replace(/\r$/, '')
        lineParts.length = 0
        start = newline + 1
        if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
        if (line === '' && data.length) {
          const payload = data.join('\n')
          data = []
          if (onData(payload)) {
            done = true
            break
          }
        }
      }
      if (!done && start < text.length) lineParts.push(text.slice(start))
    }
    return done
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

// Every connection starts with an authoritative snapshot, so reconnects need no delta replay.
export async function readRunEvents(
  runId: string,
  signal: AbortSignal,
  onEvent: (event: RunEvent) => void,
): Promise<boolean> {
  let conversationId: string | undefined
  return readSseStream(
    `${apiBase}/runs/${encodeURIComponent(runId)}/events`,
    signal,
    '服务端回复流格式不兼容，请刷新页面。',
    (payload) => {
      const event = parseRunEvent(payload)
      if (
        event.runId !== runId ||
        (conversationId && event.conversationId !== conversationId) ||
        (!conversationId && event.type !== 'snapshot')
      ) {
        throw new ProtocolError('服务端回复流与当前任务不匹配，请刷新页面。')
      }
      conversationId = event.conversationId
      onEvent(event)
      return event.type === 'snapshot'
        ? event.snapshot.run?.id !== runId || !isActiveRun(event.snapshot.run)
        : event.type === 'run.updated' && !isActiveRun(event.run)
    },
  )
}

export function reconnectDelay(signal: AbortSignal, milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, milliseconds)
    signal.addEventListener('abort', finish, { once: true })
    if (signal.aborted) finish()
  })
}

export async function listenRunEvents(
  runId: string,
  signal: AbortSignal,
  listener: {
    onEvent: (event: RunEvent) => void
    onReconnect: () => void
    onError: (error: ApiRequestError | ProtocolError) => void
  },
): Promise<void> {
  let retries = 0
  while (!signal.aborted) {
    try {
      const terminal = await readRunEvents(runId, signal, (event) => {
        if (!signal.aborted) listener.onEvent(event)
      })
      if (terminal || signal.aborted) return
    } catch (cause) {
      if (signal.aborted) return
      if (
        cause instanceof ProtocolError ||
        (cause instanceof ApiRequestError && !cause.retryable)
      ) {
        listener.onError(cause)
        return
      }
    }
    if (signal.aborted) return
    listener.onReconnect()
    await reconnectDelay(signal, Math.min(500 * 2 ** retries++, 5000))
  }
}
