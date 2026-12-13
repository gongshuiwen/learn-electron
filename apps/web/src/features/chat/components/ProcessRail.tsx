import { useState } from 'react'
import type { ProcessEntry, Run } from '@/api'
import { cn } from '@/lib'
import type { ApprovalDecision, SessionArtifact, ToolStep } from '@/features/workbench'
import {
  activeThinkingEntry,
  extractThinkingHeadline,
  formatDuration,
  formatStepDuration,
  formatThinkingDuration,
  resolveProcessEntries,
  summarizeWorkflowDurationMs,
  type ThinkingProcessEntry,
} from '../state/process'
import {
  buildNarrativeProjection,
  isSingleThinkingOnly,
  sliceLiveNarrativeWindow,
  type NarrativeChapterBeat,
} from '../state/process-narrative'
import { useLiveElapsedMs } from '../state/use-live-elapsed'
import {
  ActiveRoundCard,
  HistoryBundleNode,
  LiveThinkingWhisper,
  PastRoundNode,
  SteerBeatBar,
  ThinkingText,
  type BeatRenderContext,
} from './ProcessBeatNode'
import { ProcessCollapsibleShell, ProcessThinkingIcon } from './ProcessPrimitives'
import { processHeaderClass, processThinkingBodyClass } from './process-styles'
import { ProcessSettledView } from './ProcessSettledView'

function toggleSetValue<T>(previous: ReadonlySet<T>, key: T): ReadonlySet<T> {
  const next = new Set(previous)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

function SingleThinkingRail({
  entry,
  streaming,
  hasContent,
  interrupted,
}: {
  entry: ThinkingProcessEntry
  streaming: boolean
  hasContent: boolean
  interrupted: boolean
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const [whisperExpanded, setWhisperExpanded] = useState(false)

  const thinkingActive = Boolean(streaming && entry.active && !hasContent)
  const open = manualOpen ?? thinkingActive
  const elapsedLabel = formatDuration(useLiveElapsedMs(entry.startedAt, thinkingActive))
  const settledDuration = formatThinkingDuration(entry.durationMs)
  const headline = extractThinkingHeadline(entry.text, thinkingActive ? 'latest' : 'first')

  const settledLabel =
    interrupted && !hasContent
      ? '思考过程（未完成）'
      : settledDuration
        ? `已思考 ${settledDuration}`
        : '思考过程'

  return (
    <ProcessCollapsibleShell
      open={open}
      onOpenChange={(next) => setManualOpen(next)}
      active={thinkingActive}
      iconClassName={thinkingActive ? 'text-primary-text' : 'text-muted-foreground'}
      icon={
        thinkingActive ? (
          <span className="process-live-ring" />
        ) : (
          <ProcessThinkingIcon className="size-4 shrink-0" />
        )
      }
      main={
        thinkingActive ? (
          <>
            <span className="process-live-label">正在思考</span>
            {headline ? (
              <span className="min-w-0 truncate text-xs text-muted-foreground">{headline}</span>
            ) : null}
          </>
        ) : (
          <>
            <span className="shrink-0 font-medium text-muted-foreground tabular-nums group-hover/hdr:text-foreground">
              {settledLabel}
            </span>
            {!open && headline ? (
              <span className="min-w-0 truncate text-xs text-muted-foreground">{headline}</span>
            ) : null}
          </>
        )
      }
      duration={thinkingActive ? elapsedLabel : undefined}
    >
      {thinkingActive ? (
        <LiveThinkingWhisper
          text={entry.text}
          expanded={whisperExpanded}
          onToggleExpand={() => setWhisperExpanded((value) => !value)}
        />
      ) : (
        <div className="process-thinking-stream relative ms-[9px] ps-[19px]" data-settled="true">
          <div
            className={cn(processThinkingBodyClass, 'max-h-[min(360px,45dvh)]')}
            role="region"
            aria-label="思考过程内容"
          >
            <ThinkingText text={entry.text} />
          </div>
        </div>
      )}
    </ProcessCollapsibleShell>
  )
}

function WorkflowProcessRail({
  messageId,
  entries,
  steps,
  streaming,
  hasContent,
  activeThinking,
  recovering,
  artifactsById,
  selectedArtifactId,
  inspectorFocusedPending,
  decideApproval,
  onInspectArtifact,
  onPendingApprovalVisibilityChange,
}: {
  messageId: string
  entries: readonly ProcessEntry[]
  steps?: readonly ToolStep[] | undefined
  streaming: boolean
  hasContent: boolean
  activeThinking?: ThinkingProcessEntry | undefined
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  inspectorFocusedPending: boolean
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const [settledOpen, setSettledOpen] = useState(false)
  const [expandedRounds, setExpandedRounds] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedReads, setExpandedReads] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedBundles, setExpandedBundles] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedCommands, setExpandedCommands] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  )

  const hasWaitingApproval = Boolean(steps?.some((step) => step.status === 'waiting_approval'))
  // Live vs. Settled: once final prose begins streaming (and no approval blocks), fold into Settled summary.
  const isLiveMode = Boolean(streaming && (!hasContent || hasWaitingApproval))

  const activeThinkingElapsedMs = useLiveElapsedMs(
    activeThinking?.startedAt,
    Boolean(activeThinking && isLiveMode),
  )
  const totalDurationLabel = formatStepDuration(
    summarizeWorkflowDurationMs(entries, steps, activeThinkingElapsedMs),
  )

  const projection = buildNarrativeProjection({
    messageId,
    entries,
    steps,
    streaming,
    recovering,
    artifactsById,
  })

  const toggleRound = (id: string) => setExpandedRounds((previous) => toggleSetValue(previous, id))

  const beatContext: BeatRenderContext = {
    streaming,
    recovering,
    artifactsById,
    selectedArtifactId,
    inspectorFocusedPending,
    expandedReads,
    expandedCommands,
    onToggleRead: (key) => setExpandedReads((previous) => toggleSetValue(previous, key)),
    onToggleCommand: (key, defaultOpen) =>
      setExpandedCommands((previous) => {
        const next = new Map(previous)
        const current = next.get(key) ?? defaultOpen
        next.set(key, !current)
        return next
      }),
    decideApproval,
    onInspectArtifact,
  }

  if (!isLiveMode) {
    return (
      <ProcessSettledView
        open={settledOpen}
        onOpenChange={setSettledOpen}
        totalDurationLabel={totalDurationLabel}
        projection={projection}
        beatContext={beatContext}
        expandedRounds={expandedRounds}
        onToggleRound={toggleRound}
      />
    )
  }

  const liveWindow = sliceLiveNarrativeWindow(projection.beats)
  const renderPastBeat = (beat: NarrativeChapterBeat) => (
    <PastRoundNode
      key={beat.id}
      beat={beat}
      expanded={expandedRounds.has(beat.id)}
      onToggle={() => toggleRound(beat.id)}
      context={beatContext}
    />
  )

  return (
    <div
      data-slot="process-rail"
      data-active="true"
      className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5 last:mb-0"
      aria-label="执行过程"
    >
      {liveWindow.historySegments.map((segment) => {
        if (segment.kind === 'bundle') {
          return (
            <HistoryBundleNode
              key={segment.id}
              bundle={segment}
              expanded={expandedBundles.has(segment.id)}
              onToggle={() =>
                setExpandedBundles((previous) => toggleSetValue(previous, segment.id))
              }
              renderBeat={renderPastBeat}
            />
          )
        }
        if (segment.beat.kind === 'steer') {
          return <SteerBeatBar key={`steer-${segment.beat.id}`} beat={segment.beat} />
        }
        return renderPastBeat(segment.beat)
      })}

      {liveWindow.activeBeat ? (
        liveWindow.activeBeat.kind === 'steer' ? (
          <SteerBeatBar key={`steer-${liveWindow.activeBeat.id}`} beat={liveWindow.activeBeat} />
        ) : (
          <ActiveRoundCard
            beat={liveWindow.activeBeat}
            context={beatContext}
            onPendingApprovalVisibilityChange={onPendingApprovalVisibilityChange}
          />
        )
      ) : null}
    </div>
  )
}

export function ProcessRail({
  messageId,
  thinking,
  steps,
  process,
  streaming,
  hasContent,
  interrupted,
  waitingFirstToken = false,
  recovering,
  artifactsById,
  selectedArtifactId,
  inspectorFocusedPending = false,
  decideApproval,
  onInspectArtifact,
  onPendingApprovalVisibilityChange,
}: {
  messageId: string
  thinking?: string | undefined
  steps?: readonly ToolStep[] | undefined
  process?: readonly ProcessEntry[] | undefined
  streaming: boolean
  hasContent: boolean
  interrupted: boolean
  waitingFirstToken?: boolean | undefined
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  inspectorFocusedPending?: boolean | undefined
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const messageView = {
    ...(thinking ? { thinking } : {}),
    ...(steps ? { toolSteps: [...steps] } : {}),
    ...(process ? { process: [...process] } : {}),
    status: streaming
      ? ('streaming' as const)
      : interrupted
        ? ('interrupted' as const)
        : ('complete' as const),
    content: hasContent ? 'x' : '',
  }
  const entries = resolveProcessEntries(messageView)

  if (!entries.length) {
    if (!waitingFirstToken) return null
    return (
      <div
        data-slot="process-rail"
        className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 last:mb-0"
        data-active="true"
      >
        <div
          data-slot="process-header"
          className={cn(
            processHeaderClass,
            'cursor-default hover:bg-transparent hover:text-muted-foreground',
          )}
          data-active="true"
          role="status"
        >
          <span
            className="grid size-5 shrink-0 place-items-center text-primary-text"
            aria-hidden="true"
          >
            <span className="process-live-ring" />
          </span>
          <span
            data-slot="process-header-main"
            className="flex min-w-0 flex-1 items-baseline gap-2"
          >
            <span className="process-live-label">正在思考…</span>
          </span>
        </div>
      </div>
    )
  }

  const singleThinking = isSingleThinkingOnly(entries, steps)
  if (singleThinking) {
    return (
      <SingleThinkingRail
        key={messageId}
        entry={singleThinking}
        streaming={streaming}
        hasContent={hasContent}
        interrupted={interrupted}
      />
    )
  }

  return (
    <WorkflowProcessRail
      key={messageId}
      messageId={messageId}
      entries={entries}
      steps={steps}
      streaming={streaming}
      hasContent={hasContent}
      activeThinking={activeThinkingEntry(messageView)}
      recovering={recovering}
      artifactsById={artifactsById}
      selectedArtifactId={selectedArtifactId}
      inspectorFocusedPending={inspectorFocusedPending}
      decideApproval={decideApproval}
      onInspectArtifact={onInspectArtifact}
      onPendingApprovalVisibilityChange={onPendingApprovalVisibilityChange}
    />
  )
}
