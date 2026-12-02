import { ChevronRight, FileDiff, LoaderCircle, Search, Terminal } from 'lucide-react'
import type { Run } from '@/api'
import {
  artifactId,
  isArtifactTool,
  resolveStepStatus,
  stepDescription,
  toolLabels,
  type SessionArtifact,
  type ToolStep,
} from '../state/artifacts'
import { ThinkingDisclosure } from './ThinkingDisclosure'

type RailEntry =
  | { kind: 'read-group'; steps: Array<{ step: ToolStep; index: number }> }
  | { kind: 'artifact'; step: ToolStep; index: number }

function groupRailEntries(steps: readonly ToolStep[]): RailEntry[] {
  const entries: RailEntry[] = []
  steps.forEach((step, index) => {
    if (isArtifactTool(step.tool)) {
      entries.push({ kind: 'artifact', step, index })
      return
    }
    const previous = entries.at(-1)
    if (previous?.kind === 'read-group') previous.steps.push({ step, index })
    else entries.push({ kind: 'read-group', steps: [{ step, index }] })
  })
  return entries
}

export function ProcessRail({
  messageId,
  thinking,
  steps,
  streaming,
  hasContent,
  interrupted,
  recovering,
  artifactsById,
  selectedArtifactId,
  onInspectArtifact,
}: {
  messageId: string
  thinking?: string | undefined
  steps?: readonly ToolStep[] | undefined
  streaming: boolean
  hasContent: boolean
  interrupted: boolean
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const hasSteps = Boolean(steps?.length)
  if (!thinking && !hasSteps) return null
  const entries = steps?.length ? groupRailEntries(steps) : []

  return (
    <div className="process-rail">
      <ThinkingDisclosure
        thinking={thinking}
        streaming={streaming}
        hasContent={hasContent}
        hasToolSteps={hasSteps}
        interrupted={interrupted}
      />
      {entries.length ? (
        <ol className="process-timeline" aria-label="工具步骤">
          {entries.map((entry, entryIndex) => {
            if (entry.kind === 'read-group') {
              const lastItem = entry.steps.at(-1)!
              const isLastOverall = lastItem.index === (steps?.length ?? 0) - 1
              const runningRead = lastItem.step.status === 'running'
              const readSummary = runningRead
                ? `正在${toolLabels[lastItem.step.tool]}${lastItem.step.path ? ' ' + lastItem.step.path : ''}…`
                : entry.steps.length === 1
                  ? stepDescription(lastItem.step, isLastOverall ? recovering : undefined)
                  : `已查阅 ${entry.steps.length} 处上下文`
              return (
                <li
                  key={`read-${entryIndex}`}
                  className="process-node"
                  data-tone={runningRead ? 'active' : 'neutral'}
                >
                  <span className="process-node-dot" aria-hidden="true" />
                  <details className="process-read-group">
                    <summary>
                      <ChevronRight className="process-chevron" aria-hidden="true" />
                      {runningRead ? (
                        <LoaderCircle className="process-icon status-spinner" aria-hidden="true" />
                      ) : (
                        <Search className="process-icon" aria-hidden="true" />
                      )}
                      <span className="process-read-summary">{readSummary}</span>
                    </summary>
                    <ul className="process-read-list">
                      {entry.steps.map(({ step, index }) => (
                        <li key={index}>
                          {stepDescription(
                            step,
                            index === (steps?.length ?? 0) - 1 ? recovering : undefined,
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              )
            }

            const { step, index } = entry
            const isLastOverall = index === (steps?.length ?? 0) - 1
            const stepRecovering = isLastOverall ? recovering : undefined
            const status = resolveStepStatus(step, stepRecovering)
            const id = artifactId(messageId, index)
            const artifact = artifactsById?.get(id)
            const selected = selectedArtifactId === id
            const isCommand = step.tool === 'run_command'
            const inFlight =
              (step.status === 'applying' || step.status === 'running') && !stepRecovering
            const stats = artifact?.kind === 'diff' ? artifact.diffStats : undefined
            const diffTruncated = Boolean(
              artifact?.kind === 'diff' ? artifact.diffTruncated : step.diffTruncated,
            )
            const labelText = isCommand
              ? (artifact?.title ?? '执行命令')
              : (step.path ?? toolLabels[step.tool])
            const targetTitle =
              step.path ?? (artifact?.kind === 'command' ? artifact.command?.program : undefined)
            const showSummary =
              Boolean(step.summary) &&
              !inFlight &&
              !stepRecovering &&
              (step.status === 'completed' || step.status === 'failed')

            return (
              <li
                key={id}
                className="process-node"
                data-tone={status.tone}
                data-pulse={step.status === 'waiting_approval' || inFlight ? 'true' : undefined}
              >
                <span className="process-node-dot" aria-hidden="true" />
                <button
                  type="button"
                  className="process-artifact-chip"
                  data-tone={status.tone}
                  data-selected={selected || undefined}
                  aria-pressed={onInspectArtifact ? selected : undefined}
                  onClick={() => onInspectArtifact?.(id)}
                >
                  {inFlight ? (
                    <LoaderCircle className="process-icon status-spinner" aria-hidden="true" />
                  ) : isCommand ? (
                    <Terminal className="process-icon" aria-hidden="true" />
                  ) : (
                    <FileDiff className="process-icon" aria-hidden="true" />
                  )}
                  <span className="process-chip-target" title={targetTitle}>
                    {labelText}
                  </span>
                  {stats ? (
                    <span
                      className="process-chip-stats"
                      aria-hidden="true"
                      title={diffTruncated ? '补丁预览已截断' : undefined}
                    >
                      {stats.added > 0 ? (
                        <span className="process-stat-add">
                          +{stats.added}
                          {diffTruncated ? '…' : ''}
                        </span>
                      ) : null}
                      {stats.removed > 0 ? (
                        <span className="process-stat-del">
                          -{stats.removed}
                          {diffTruncated ? '…' : ''}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                  <span className="process-chip-status" role="status" data-tone={status.tone}>
                    {status.label}
                    {showSummary ? ` · ${step.summary}` : ''}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      ) : null}
    </div>
  )
}
