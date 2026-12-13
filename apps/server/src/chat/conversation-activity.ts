import { basename } from 'node:path'
import {
  API_VERSION,
  type ConversationActivity,
  type ConversationActivityEvent,
  type Run,
  type ToolSteps,
} from '../contracts/index.ts'

type ToolStep = ToolSteps[number]

const MAX_ACTIVITY_SUMMARY_LENGTH = 120

export interface ConversationActivityObserver {
  event(event: ConversationActivityEvent): void
  close(error?: Error): void
}

function clampSummary(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  return trimmed.length <= MAX_ACTIVITY_SUMMARY_LENGTH
    ? trimmed
    : `${trimmed.slice(0, MAX_ACTIVITY_SUMMARY_LENGTH - 1)}…`
}

function safeBasename(value: string | undefined): string | undefined {
  if (!value) return undefined
  const normalized = value.replace(/[\\/]+$/u, '')
  if (!normalized) return undefined
  return clampSummary(basename(normalized))
}

export function extractToolActivitySummary(step: ToolStep): string | undefined {
  if (step.tool === 'mcp_tool') {
    return step.mcp ? clampSummary(`${step.mcp.serverName}/${step.mcp.toolName}`) : undefined
  }
  if (step.tool === 'acp_tool') {
    return (
      clampSummary(step.acp?.title) ?? clampSummary(step.acp?.toolName) ?? safeBasename(step.path)
    )
  }
  if (step.tool === 'run_command') {
    const program =
      step.command?.program ??
      (step.approval && 'program' in step.approval ? step.approval.program : undefined)
    return safeBasename(program) ?? safeBasename(step.path)
  }
  return safeBasename(step.path)
}

export function activityFromToolSteps(
  run: Run,
  toolSteps: readonly ToolStep[],
): ConversationActivity {
  const waitingStep = toolSteps.find((step) => step.status === 'waiting_approval')
  if (waitingStep) {
    const summary = extractToolActivitySummary(waitingStep)
    return {
      status: 'waiting_approval',
      runId: run.id,
      updatedAt: new Date().toISOString(),
      tool: waitingStep.tool,
      ...(summary ? { summary } : {}),
    }
  }
  if (run.status === 'cancelling') {
    return {
      status: 'cancelling',
      runId: run.id,
      updatedAt: run.updatedAt,
    }
  }
  const activeStep = [...toolSteps]
    .reverse()
    .find((step) => step.status === 'running' || step.status === 'applying')
  const summary = activeStep ? extractToolActivitySummary(activeStep) : undefined
  return {
    status: 'running',
    runId: run.id,
    updatedAt: run.updatedAt,
    ...(activeStep ? { tool: activeStep.tool } : {}),
    ...(summary ? { summary } : {}),
  }
}

export function terminalConversationActivity(run: Run): ConversationActivity | null {
  if (run.status === 'cancelled') return null
  return {
    status: run.status,
    runId: run.id,
    updatedAt: run.updatedAt,
  }
}

export function sameConversationActivity(
  left: ConversationActivity | null | undefined,
  right: ConversationActivity | null | undefined,
): boolean {
  if (left === right) return true
  if (!left || !right) return false
  return (
    left.status === right.status &&
    left.runId === right.runId &&
    left.tool === right.tool &&
    left.summary === right.summary
  )
}

export class ConversationActivityHub {
  private readonly observers = new Set<ConversationActivityObserver>()

  add(observer: ConversationActivityObserver): () => void {
    this.observers.add(observer)
    return () => {
      this.observers.delete(observer)
    }
  }

  publish(conversationId: string, activity: ConversationActivity | null): void {
    if (!this.observers.size) return
    const event: ConversationActivityEvent = {
      apiVersion: API_VERSION,
      type: 'activity.updated',
      conversationId,
      activity,
    }
    for (const observer of [...this.observers]) {
      try {
        observer.event(event)
      } catch {
        this.observers.delete(observer)
        this.closeObserver(observer, new Error('会话状态订阅处理失败'))
      }
    }
  }

  closeAll(): void {
    const clients = [...this.observers]
    this.observers.clear()
    for (const observer of clients) this.closeObserver(observer)
  }

  private closeObserver(observer: ConversationActivityObserver, error?: Error): void {
    try {
      observer.close(error)
    } catch {
      console.error('会话状态订阅关闭失败')
    }
  }
}
