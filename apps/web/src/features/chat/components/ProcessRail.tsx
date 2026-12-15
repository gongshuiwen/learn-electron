import { useEffect, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import type { ProcessEntry, Run } from '@/api'
import { Spinner } from '@/components'
import { cn } from '@/lib'
import type { ApprovalDecision, SessionArtifact, ToolStep } from '@/features/workbench'
import {
  activeDraftEntry,
  activeThinkingEntry,
  extractThinkingHeadline,
  formatDuration,
  formatStepDuration,
  formatThinkingDuration,
  resolveProcessEntries,
  summarizeWorkflowDurationMs,
  type NoteProcessEntry,
  type ThinkingProcessEntry,
} from '../state/process'
import {
  buildNarrativeProjection,
  isSingleDraftOnly,
  isSingleThinkingOnly,
  sliceLiveNarrativeWindow,
  type NarrativeChapterBeat,
} from '../state/process-narrative'
import { useLiveElapsedMs, useLiveNowMs } from '../state/use-live-elapsed'
import {
  ActiveRoundNode,
  HistoryBundleNode,
  LiveThinkingWhisper,
  PastRoundNode,
  SteerBeatBar,
  ThinkingText,
  type BeatRenderContext,
} from './ProcessBeatNode'
import {
  ProcessCollapsibleShell,
  ProcessThinkingIcon,
  ProcessWorkflowIcon,
} from './ProcessPrimitives'
import { processHeaderClass, processThinkingBodyClass } from './process-styles'
import {
  CollapsedSteerPreviewList,
  ProcessSettledRounds,
  ProcessSummaryHeader,
  type ProcessSummaryTone,
} from './ProcessSettledView'

function toggleSetValue<T>(previous: ReadonlySet<T>, key: T): ReadonlySet<T> {
  const next = new Set(previous)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

function resolveSummaryLabel({
  isLiveMode,
  recovering,
  hasWaitingApproval,
  stepProgressLabel,
  stepCount,
  hasInterruptedStep,
}: {
  isLiveMode: boolean
  recovering?: Run['status'] | undefined
  hasWaitingApproval: boolean
  stepProgressLabel?: string | undefined
  stepCount: number
  hasInterruptedStep: boolean
}): string {
  if (!isLiveMode) {
    if (stepCount <= 0) return '执行过程'
    return hasInterruptedStep ? `已执行 ${stepCount} 个步骤` : `已完成 ${stepCount} 个步骤`
  }
  if (recovering) {
    if (hasWaitingApproval) return '正在重连 · 审批已暂停'
    return stepProgressLabel ? `正在重连 · ${stepProgressLabel}` : '正在重连…'
  }
  const prefix = hasWaitingApproval ? '等待确认' : '正在执行'
  return stepProgressLabel ? `${prefix} · ${stepProgressLabel}` : prefix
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

function SingleDraftRail({ entry }: { entry: NoteProcessEntry }) {
  const [open, setOpen] = useState(true)
  const [whisperExpanded, setWhisperExpanded] = useState(false)
  const elapsedLabel = formatDuration(useLiveElapsedMs(entry.startedAt, true))

  return (
    <ProcessCollapsibleShell
      open={open}
      onOpenChange={setOpen}
      active
      iconClassName="text-primary-text"
      icon={<span className="process-live-ring" />}
      main={<span className="process-live-label">正在生成</span>}
      duration={elapsedLabel}
    >
      <LiveThinkingWhisper
        text={entry.text}
        expanded={whisperExpanded}
        onToggleExpand={() => setWhisperExpanded((value) => !value)}
        ariaLabel="正在生成的内容"
        jumpLabel="回到最新内容"
      />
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
  activeDraft,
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
  activeDraft?: NoteProcessEntry | undefined
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  inspectorFocusedPending: boolean
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const [settledOpen, setSettledOpen] = useState(false)
  const [liveOpen, setLiveOpen] = useState(true)
  const [expandedRounds, setExpandedRounds] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedReads, setExpandedReads] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedBundles, setExpandedBundles] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedCommands, setExpandedCommands] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  )

  const pendingIndex = steps?.findIndex((step) => step.status === 'waiting_approval') ?? -1
  const pendingApprovalKey =
    pendingIndex >= 0 ? `${pendingIndex}:${steps?.[pendingIndex]?.approval?.id ?? ''}` : undefined
  const hasWaitingApproval = pendingApprovalKey !== undefined
  const [lastPendingApprovalKey, setLastPendingApprovalKey] = useState<string | undefined>(
    pendingApprovalKey,
  )
  // Auto-unfold when a new blocking approval arrives so users never miss a required decision after folding a long run.
  if (pendingApprovalKey !== lastPendingApprovalKey) {
    setLastPendingApprovalKey(pendingApprovalKey)
    if (pendingApprovalKey) {
      setLiveOpen(true)
    }
  }

  const hasActiveProcess = Boolean(
    activeThinking ||
    activeDraft ||
    steps?.some(
      (step) =>
        step.status === 'waiting_approval' ||
        step.status === 'running' ||
        step.status === 'applying',
    ),
  )

  // Live vs. Settled: stay in Live mode while any thinking, live draft, or tool step is active;
  // fold into Settled summary only once final prose streams and no process work remains active.
  const isLiveMode = Boolean(streaming && (!hasContent || hasActiveProcess))

  useEffect(() => {
    if (!onPendingApprovalVisibilityChange) return
    if (!isLiveMode || !hasWaitingApproval || liveOpen) return
    onPendingApprovalVisibilityChange(false)
    return () => onPendingApprovalVisibilityChange(true)
  }, [hasWaitingApproval, isLiveMode, liveOpen, onPendingApprovalVisibilityChange])

  const activeThinkingElapsedMs = useLiveElapsedMs(
    activeThinking?.startedAt,
    Boolean(activeThinking && isLiveMode && !recovering),
  )
  const activeDraftElapsedMs = useLiveElapsedMs(
    activeDraft?.startedAt,
    Boolean(activeDraft && isLiveMode && !recovering),
  )
  const hasInFlightTool = Boolean(
    isLiveMode &&
    !recovering &&
    steps?.some(
      (step) =>
        step.durationMs === undefined &&
        Boolean(step.startedAt) &&
        (step.status === 'running' || step.status === 'applying'),
    ),
  )
  const liveToolNowMs = useLiveNowMs(hasInFlightTool)
  const isDurationLive = Boolean(
    isLiveMode &&
    !recovering &&
    (Boolean(activeThinking?.startedAt) || Boolean(activeDraft?.startedAt) || hasInFlightTool),
  )
  const totalDurationLabel = formatStepDuration(
    summarizeWorkflowDurationMs(
      entries,
      steps,
      activeThinkingElapsedMs,
      liveToolNowMs,
      activeDraftElapsedMs,
    ),
    isDurationLive ? { live: true } : undefined,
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

  const stepCount = projection.chapterCount
  const liveWindow = isLiveMode ? sliceLiveNarrativeWindow(projection.beats) : undefined
  const activeChapter =
    liveWindow?.activeBeat?.kind === 'chapter' ? liveWindow.activeBeat : undefined
  const currentStepNumber = activeChapter?.stepNumber ?? stepCount
  const stepProgressLabel =
    stepCount > 0
      ? currentStepNumber !== stepCount
        ? `第 ${currentStepNumber}/${stepCount} 步`
        : `第 ${currentStepNumber} 步`
      : undefined

  const headerOpen = isLiveMode ? liveOpen : settledOpen
  const handleToggleHeader = () => {
    if (isLiveMode) setLiveOpen((open) => !open)
    else setSettledOpen((open) => !open)
  }
  const handleExpandHeader = () => {
    if (isLiveMode) setLiveOpen(true)
    else setSettledOpen(true)
  }

  const headerTone: ProcessSummaryTone = isLiveMode
    ? recovering || hasWaitingApproval
      ? 'warning'
      : 'active'
    : projection.hasUnresolvedArtifactFailure
      ? 'danger'
      : projection.hasInterruptedStep
        ? 'warning'
        : 'neutral'

  const summaryLabel = resolveSummaryLabel({
    isLiveMode,
    recovering,
    hasWaitingApproval,
    stepProgressLabel,
    stepCount,
    hasInterruptedStep: projection.hasInterruptedStep,
  })

  const headerIcon = isLiveMode ? (
    recovering ? (
      <Spinner className="size-3.5 shrink-0 text-warning-text" />
    ) : (
      <span className="process-live-ring" data-tone={hasWaitingApproval ? 'warning' : undefined} />
    )
  ) : headerTone === 'danger' ? (
    <CircleAlert className="size-3.5 shrink-0" />
  ) : (
    <ProcessWorkflowIcon className="size-3.5 shrink-0" />
  )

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
      data-active={isLiveMode ? 'true' : undefined}
      className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5 last:mb-0"
      aria-label={isLiveMode ? '执行过程' : undefined}
    >
      <ProcessSummaryHeader
        open={headerOpen}
        onToggle={handleToggleHeader}
        active={isLiveMode}
        tone={headerTone}
        icon={headerIcon}
        label={summaryLabel}
        detail={isLiveMode && !headerOpen ? activeChapter?.title : undefined}
        errorCount={projection.unresolvedErrorCount}
        durationLabel={totalDurationLabel}
        durationLive={isDurationLive}
      />

      {!headerOpen ? (
        <CollapsedSteerPreviewList
          steerBeats={projection.steerBeats}
          onExpand={handleExpandHeader}
        />
      ) : isLiveMode && liveWindow ? (
        <div
          data-slot="process-live-rounds"
          className="process-rounds-tree grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px"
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
              <SteerBeatBar
                key={`steer-${liveWindow.activeBeat.id}`}
                beat={liveWindow.activeBeat}
              />
            ) : (
              <ActiveRoundNode
                key={liveWindow.activeBeat.id}
                beat={liveWindow.activeBeat}
                context={beatContext}
                onPendingApprovalVisibilityChange={onPendingApprovalVisibilityChange}
              />
            )
          ) : null}
        </div>
      ) : (
        <ProcessSettledRounds
          beats={projection.beats}
          beatContext={beatContext}
          expandedRounds={expandedRounds}
          onToggleRound={toggleRound}
        />
      )}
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

  const singleDraft = streaming ? isSingleDraftOnly(entries, steps) : undefined
  if (singleDraft) {
    return <SingleDraftRail key={messageId} entry={singleDraft} />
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
      activeDraft={activeDraftEntry(messageView)}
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
