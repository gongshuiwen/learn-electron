import { API_VERSION, type Run, type RunEvent } from '../contracts/index.ts'

export interface RunObserver {
  event(event: RunEvent): void
  close(error?: Error): void
}

export function isActiveRun(run: Run | null | undefined): boolean {
  return run?.status === 'running' || run?.status === 'cancelling'
}

export function eventBase(run: Run, sequence: number) {
  return { apiVersion: API_VERSION, conversationId: run.conversationId, runId: run.id, sequence }
}

export class RunSubscriptions {
  private readonly subscribers = new Map<string, Set<RunObserver>>()

  add(runId: string, observer: RunObserver): () => void {
    const clients = this.subscribers.get(runId) ?? new Set<RunObserver>()
    clients.add(observer)
    this.subscribers.set(runId, clients)
    return () => {
      clients.delete(observer)
      if (!clients.size && this.subscribers.get(runId) === clients) this.subscribers.delete(runId)
    }
  }

  publish(event: RunEvent): void {
    const clients = this.subscribers.get(event.runId)
    for (const observer of clients ?? []) {
      try {
        observer.event(event)
      } catch {
        clients?.delete(observer)
        this.closeObserver(observer, new Error('聊天订阅处理失败'))
      }
    }
    if (!clients?.size && this.subscribers.get(event.runId) === clients)
      this.subscribers.delete(event.runId)
    if (event.type === 'run.updated' && !isActiveRun(event.run)) this.closeRun(event.runId)
  }

  closeRun(runId: string, error?: Error): void {
    const clients = this.subscribers.get(runId)
    this.subscribers.delete(runId)
    for (const observer of clients ?? []) this.closeObserver(observer, error)
  }

  closeAll(): void {
    for (const id of this.subscribers.keys()) this.closeRun(id)
  }

  private closeObserver(observer: RunObserver, error?: Error): void {
    try {
      observer.close(error)
    } catch {
      console.error('聊天订阅关闭失败')
    }
  }
}
