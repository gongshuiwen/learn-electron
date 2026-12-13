import type { ReactNode } from 'react'
import { ChevronRight, Paperclip } from 'lucide-react'
import { cn } from '@/lib'
import type { NarrativeBeat, NarrativeSteerBeat } from '../state/process-narrative'
import { PastRoundNode, SteerBeatBar, type BeatRenderContext } from './ProcessBeatNode'
import { ProcessSteerIcon } from './ProcessPrimitives'

export type ProcessSummaryTone = 'active' | 'neutral' | 'warning' | 'danger'

export function ProcessSummaryHeader({
  open,
  onToggle,
  active,
  tone,
  icon,
  label,
  detail,
  errorCount = 0,
  durationLabel,
  durationLive,
}: {
  open: boolean
  onToggle: () => void
  active?: boolean | undefined
  tone: ProcessSummaryTone
  icon: ReactNode
  label: string
  detail?: string | undefined
  errorCount?: number | undefined
  durationLabel?: string | undefined
  durationLive?: boolean | undefined
}) {
  return (
    <button
      type="button"
      data-slot="process-header"
      data-active={active ? 'true' : undefined}
      data-tone={tone}
      aria-expanded={open}
      className="process-summary-head"
      onClick={onToggle}
    >
      <span data-slot="process-header-main" className="flex min-w-0 flex-1 items-center gap-1.5">
        <span
          className={cn(
            'grid size-4 shrink-0 place-items-center',
            tone === 'danger'
              ? 'text-destructive-text'
              : tone === 'warning'
                ? 'text-warning-text'
                : 'text-muted-foreground',
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span
          className={cn(
            detail ? 'shrink-0' : 'min-w-0 truncate',
            'font-medium tabular-nums',
            tone === 'active'
              ? 'process-live-label'
              : tone === 'danger'
                ? 'text-destructive-text'
                : tone === 'warning'
                  ? 'text-warning-text'
                  : 'text-muted-foreground',
          )}
        >
          {label}
        </span>
        {detail ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground">{detail}</span>
        ) : null}
        {errorCount > 0 ? (
          <span className="shrink-0 text-xs whitespace-nowrap text-destructive-text tabular-nums">
            {errorCount} 处报错
          </span>
        ) : null}
      </span>

      <span className="flex shrink-0 items-center gap-[7px]">
        {durationLabel ? (
          <span
            data-slot="process-duration"
            className="process-time"
            data-live={durationLive ? 'true' : undefined}
          >
            {durationLabel}
          </span>
        ) : null}
        <ChevronRight className="process-chev" aria-hidden="true" />
      </span>
    </button>
  )
}

export function CollapsedSteerPreviewList({
  steerBeats,
  onExpand,
}: {
  steerBeats: readonly NarrativeSteerBeat[]
  onExpand: () => void
}) {
  if (!steerBeats.length) return null
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
      {steerBeats.map((steer) => (
        <button
          key={steer.id}
          type="button"
          data-slot="process-settled-steer"
          className="process-settled-steer"
          title={steer.text}
          onClick={onExpand}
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
  )
}

export function ProcessSettledRounds({
  beats,
  beatContext,
  expandedRounds,
  onToggleRound,
}: {
  beats: readonly NarrativeBeat[]
  beatContext: BeatRenderContext
  expandedRounds: ReadonlySet<string>
  onToggleRound: (id: string) => void
}) {
  return (
    <div
      data-slot="process-settled-rounds"
      className="process-rounds-tree grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px"
    >
      {beats.map((beat) =>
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
  )
}
