export interface ConcurrencyLimiter {
  run<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T>
}

export function createSemaphore(limit: number): ConcurrencyLimiter {
  const capacity = Math.max(1, Math.floor(limit))
  let active = 0
  const queue: Array<() => void> = []

  function acquire(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    if (active < capacity) {
      active++
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const index = queue.indexOf(grant)
        if (index >= 0) queue.splice(index, 1)
        const reason: unknown = signal.reason
        reject(
          reason instanceof Error
            ? reason
            : new DOMException('The operation was aborted', 'AbortError'),
        )
      }
      const grant = () => {
        signal.removeEventListener('abort', onAbort)
        active++
        resolve()
      }
      signal.addEventListener('abort', onAbort, { once: true })
      queue.push(grant)
    })
  }

  function release(): void {
    active--
    queue.shift()?.()
  }

  return {
    async run(signal, task) {
      await acquire(signal)
      try {
        signal.throwIfAborted()
        return await task()
      } finally {
        release()
      }
    },
  }
}
