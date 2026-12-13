import { ChevronRight, CircleAlert, Paperclip } from 'lucide-react'
import { cn } from '@/lib'
import type { NarrativeProjection } from '../state/process-narrative'
import { PastRoundNode, SteerBeatBar, type BeatRenderContext } from './ProcessBeatNode'
import { ProcessSteerIcon, ProcessWorkflowIcon } from './ProcessPrimitives'

export function ProcessSettledView({
  open,
  onOpenChange,
  totalDurationLabel,
  projection,
  beatContext,
  expandedRounds,
  onToggleRound,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  totalDurationLabel?: string | undefined
  projection: NarrativeProjection
  beatContext: BeatRenderContext
  expandedRounds: ReadonlySet<string>
  onToggleRound: (id: string) => void
}) {
  const headerTone: 'neutral' | 'warning' | 'danger' = projection.hasUnresolvedArtifactFailure
    ? 'danger'
    : projection.hasInterruptedStep
      ? 'warning'
      : 'neutral'

  const stepCount = projection.chapterCount
  const summaryLabel =
    stepCount > 0
      ? projection.hasInterruptedStep
        ? `已执行 ${stepCount} 个步骤`
        : `已完成 ${stepCount} 个步骤`
      : '执行过程'

  return (
    <div
      data-slot="process-rail"
      className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 last:mb-0"
    >
      <button
        type="button"
        data-slot="process-header"
        data-tone={headerTone}
        aria-expanded={open}
        className="process-settled-head"
        onClick={() => onOpenChange(!open)}
      >
        <span data-slot="process-header-main" className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={cn(
              'grid size-[18px] shrink-0 place-items-center',
              headerTone === 'danger'
                ? 'text-destructive-text'
                : headerTone === 'warning'
                  ? 'text-warning-text'
                  : 'text-muted-foreground',
            )}
            aria-hidden="true"
          >
            {headerTone === 'danger' ? (
              <CircleAlert className="size-3.5 shrink-0" />
            ) : (
              <ProcessWorkflowIcon className="size-3.5 shrink-0" />
            )}
          </span>
          <span
            className={cn(
              'min-w-0 truncate font-medium tabular-nums',
              headerTone === 'danger'
                ? 'text-destructive-text'
                : headerTone === 'warning'
                  ? 'text-warning-text'
                  : 'text-muted-foreground',
            )}
          >
            {summaryLabel}
          </span>
          {!open && projection.unresolvedErrorCount > 0 ? (
            <span className="shrink-0 text-xs whitespace-nowrap text-destructive-text">
              {projection.unresolvedErrorCount} 处报错
            </span>
          ) : null}
        </span>

        <span className="flex shrink-0 items-center gap-[7px]">
          {totalDurationLabel ? (
            <span data-slot="process-duration" className="process-time">
              {totalDurationLabel}
            </span>
          ) : null}
          <ChevronRight className="process-chev" aria-hidden="true" />
        </span>
      </button>

      {!open && projection.steerBeats.length > 0 ? (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
          {projection.steerBeats.map((steer) => (
            <button
              key={steer.id}
              type="button"
              data-slot="process-settled-steer"
              className="process-settled-steer"
              title={steer.text}
              onClick={() => onOpenChange(true)}
            >
              <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                <ProcessSteerIcon className="size-3" />
              </span>
              <span className="min-w-0 flex-[0_1_auto] truncate">{steer.text}</span>
              {steer.attachments?.length ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-muted-foreground/75 tabular-nums">
                  <Paperclip className="size-3 shrink-0" aria-hidden="true" />
                  <span>{steer.attachments.length}</span>
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {open ? (
        <div
          data-slot="process-settled-rounds"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5"
        >
          {projection.beats.map((beat) =>
            beat.kind === 'steer' ? (
              <SteerBeatBar key={`steer-${beat.id}`} beat={beat} />
            ) : (
              <PastRoundNode
                key={beat.id}
                beat={beat}
                expanded={expandedRounds.has(beat.id)}
                onToggle={() => onToggleRound(beat.id)}
                context={beatContext}
              />
            ),
          )}
        </div>
      ) : null}
    </div>
  )
}
