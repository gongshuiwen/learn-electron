import { useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { cn } from '@/lib'
import {
  matchesNarrativeFilter,
  type NarrativeFilter,
  type NarrativeProjection,
} from '../state/process-narrative'
import { ChapterBeatNode, SteerBeatNode, type BeatRenderContext } from './ProcessBeatNode'
import { ProcessCollapsibleShell, ProcessWorkflowIcon, SteerQuoteStrip } from './ProcessPrimitives'

const filterDefinitions: Array<{ key: NarrativeFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'steers', label: '插话与转向' },
  { key: 'files', label: '文件改动' },
  { key: 'commands', label: '命令验证' },
  { key: 'recovery', label: '恢复与取代' },
]

export function ProcessSettledView({
  open,
  onOpenChange,
  receiptText,
  totalDurationLabel,
  projection,
  beatContext,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  receiptText: string
  totalDurationLabel?: string | undefined
  projection: NarrativeProjection
  beatContext: BeatRenderContext
}) {
  const [filter, setFilter] = useState<NarrativeFilter>('all')

  const headerTone: 'neutral' | 'warning' | 'danger' = projection.hasUnresolvedArtifactFailure
    ? 'danger'
    : projection.hasInterruptedStep
      ? 'warning'
      : 'neutral'

  const receiptLabelClass = cn(
    'shrink-0 font-medium tabular-nums',
    headerTone === 'danger'
      ? 'text-destructive-text'
      : headerTone === 'warning'
        ? 'text-warning-text'
        : 'text-muted-foreground group-hover/hdr:text-foreground',
  )

  const visibleFilters = projection.shouldShowFilterBar
    ? filterDefinitions.filter(
        (item) => item.key === 'all' || projection.filterCounts[item.key] > 0,
      )
    : []
  const activeFilter = visibleFilters.some((item) => item.key === filter) ? filter : 'all'
  const filteredBeats = projection.beats.filter((beat) =>
    matchesNarrativeFilter(beat, activeFilter),
  )

  return (
    <ProcessCollapsibleShell
      open={open}
      onOpenChange={onOpenChange}
      tone={headerTone}
      iconClassName={
        headerTone === 'danger'
          ? 'text-destructive-text'
          : headerTone === 'warning'
            ? 'text-warning'
            : 'text-muted-foreground'
      }
      icon={
        headerTone === 'danger' ? (
          <CircleAlert className="size-4 shrink-0" />
        ) : (
          <ProcessWorkflowIcon className="size-4 shrink-0" />
        )
      }
      main={
        receiptText ? (
          <>
            <span className="sr-only">过程 </span>
            <span className={cn(receiptLabelClass, 'min-w-0 shrink truncate')}>{receiptText}</span>
          </>
        ) : (
          <span className={receiptLabelClass}>过程</span>
        )
      }
      duration={totalDurationLabel}
      afterHeader={
        !open && projection.steerBeats.length > 0 ? (
          <div className="grid min-w-0 gap-1">
            {projection.steerBeats.map((steer) => (
              <SteerQuoteStrip key={steer.id} text={steer.text} delivery={steer.delivery} />
            ))}
          </div>
        ) : null
      }
    >
      <div className="grid min-w-0 gap-1.5">
        {visibleFilters.length > 1 ? (
          <div
            data-slot="process-filter-bar"
            className="flex flex-wrap items-center gap-1 ps-1"
            role="group"
            aria-label="筛选过程步骤"
          >
            {visibleFilters.map((item) => {
              const pressed = activeFilter === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={pressed}
                  className={cn(
                    'inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs transition-colors duration-100 tabular-nums',
                    pressed
                      ? 'border-primary-text/30 bg-primary-soft font-medium text-primary-text'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                  onClick={() => setFilter(item.key)}
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[11px] opacity-75">
                    {projection.filterCounts[item.key]}
                  </span>
                </button>
              )
            })}
          </div>
        ) : null}

        <ol
          data-slot="process-settled-list"
          data-scrollable={projection.shouldShowFilterBar || undefined}
          className={cn(
            'm-0 grid min-w-0 list-none gap-0 py-0.5 ps-0',
            projection.shouldShowFilterBar &&
              'thin-scroll max-h-[min(420px,52dvh)] overflow-y-auto pe-1 [scrollbar-gutter:stable]',
          )}
          aria-label="工具步骤"
        >
          {filteredBeats.map((beat) =>
            beat.kind === 'steer' ? (
              <SteerBeatNode key={`steer-${beat.id}`} beat={beat} />
            ) : (
              <ChapterBeatNode key={beat.id} beat={beat} liveMode={false} context={beatContext} />
            ),
          )}
        </ol>
      </div>
    </ProcessCollapsibleShell>
  )
}
