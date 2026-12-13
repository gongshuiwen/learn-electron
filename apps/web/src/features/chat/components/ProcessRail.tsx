import { useEffect, useState } from 'react'
import type { PendingSteer, ProcessEntry, Run } from '@/api'
import { Spinner } from '@/components'
import { cn } from '@/lib'
import {
  artifactId,
  isArtifactTool,
  toolLabels,
  type ApprovalDecision,
  type SessionArtifact,
  type ToolStep,
} from '../state/artifacts'
import {
  activeThinkingEntry,
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatDuration,
  formatStepTarget,
  formatThinkingDuration,
  resolveProcessEntries,
  summarizeProcessReceipt,
  summarizeWorkflowDurationMs,
  type ThinkingProcessEntry,
} from '../state/process'
import {
  buildNarrativeProjection,
  isSingleThinkingOnly,
  sliceLiveNarrativeWindow,
  type NarrativeChapterBeat,
} from '../state/process-narrative'
import {
  ChapterBeatNode,
  HistoryBundleNode,
  LiveThinkingWhisper,
  SteerBeatNode,
  ThinkingText,
  type BeatRenderContext,
} from './ProcessBeatNode'
import { ProcessPendingSteer } from './ProcessPendingSteer'
import { ProcessCollapsibleShell, ProcessThinkingIcon } from './ProcessPrimitives'
import { processHeaderClass, processThinkingBodyClass } from './process-styles'
import { ProcessSettledView } from './ProcessSettledView'

function toggleSetValue<T>(previous: ReadonlySet<T>, key: T): ReadonlySet<T> {
  const next = new Set(previous)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

function useElapsedMs(startedAt: string | undefined, active: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active || !startedAt) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active, startedAt])

  if (!active || !startedAt) return undefined
  const started = Date.parse(startedAt)
  if (!Number.isFinite(started)) return undefined
  return Math.max(0, now - started)
}

function resolveLiveHeader({
  messageId,
  entries,
  steps,
  activeThinking,
  recovering,
  artifactsById,
  receiptText,
}: {
  messageId: string
  entries: readonly ProcessEntry[]
  steps?: readonly ToolStep[] | undefined
  activeThinking?: ThinkingProcessEntry | undefined
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  receiptText: string
}): {
  tone: 'active' | 'warning'
  icon: 'ring' | 'spinner'
  label: string
  meta?: string | undefined
  shimmer?: boolean
} {
  const stepMetaOf = (step: ToolStep, stepIndex: number): string | undefined =>
    step.tool === 'run_command'
      ? formatCommandChipLabel(step, artifactsById?.get(artifactId(messageId, stepIndex))).label
      : (formatStepTarget(step) ?? toolLabels[step.tool])

  const waitingIndex = steps?.findIndex((step) => step.status === 'waiting_approval') ?? -1
  if (waitingIndex >= 0) {
    return {
      tone: 'warning',
      icon: 'ring',
      label: recovering ? '正在重连… 审批已暂停' : '等待审批',
      meta: stepMetaOf(steps![waitingIndex]!, waitingIndex),
    }
  }

  const activeEntries = (steps ?? [])
    .map((step, stepIndex) => ({ step, stepIndex }))
    .filter(({ step }) => step.status === 'applying' || step.status === 'running')

  if (activeEntries.length === 1) {
    const { step, stepIndex } = activeEntries[0]!
    return {
      tone: 'active',
      icon: 'spinner',
      label:
        step.tool === 'run_command'
          ? '正在执行命令'
          : step.tool === 'mcp_tool' || step.tool === 'acp_tool'
            ? '正在调用工具'
            : isArtifactTool(step.tool)
              ? `正在${toolLabels[step.tool]}`
              : '正在查阅工作区',
      meta: stepMetaOf(step, stepIndex),
    }
  }

  if (activeEntries.length > 1) {
    const allWorkspaceReads = activeEntries.every(({ step }) => !isArtifactTool(step.tool))
    const previewTargets = activeEntries
      .map(({ step, stepIndex }) => stepMetaOf(step, stepIndex))
      .filter((target): target is string => Boolean(target))
      .slice(0, 2)
      .join('、')
    return {
      tone: 'active',
      icon: 'spinner',
      label: allWorkspaceReads
        ? `正在并行查阅 ${activeEntries.length} 处工作区`
        : `正在并行调用 ${activeEntries.length} 项工具`,
      meta: previewTargets || undefined,
    }
  }

  if (activeThinking) {
    const thinkingRounds = entries.filter((entry) => entry.kind === 'thinking').length
    return {
      tone: 'active',
      icon: 'ring',
      label: thinkingRounds > 1 ? `正在思考（第 ${thinkingRounds} 轮）` : '正在思考',
      meta: extractThinkingHeadline(activeThinking.text, 'latest'),
      shimmer: true,
    }
  }

  return {
    tone: 'active',
    icon: 'spinner',
    label: '正在处理',
    meta: receiptText || undefined,
  }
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
  const elapsedLabel = formatDuration(useElapsedMs(entry.startedAt, thinkingActive))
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
          <div className={processThinkingBodyClass} role="region" aria-label="思考过程内容">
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
  pendingSteers,
  decideApproval,
  onInspectArtifact,
  onPendingApprovalVisibilityChange,
  onEditPendingSteer,
  onWithdrawPendingSteer,
  onCommitPendingSteers,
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
  pendingSteers?: readonly PendingSteer[] | undefined
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
  onEditPendingSteer?: ((steerId: string, nextText: string) => Promise<boolean>) | undefined
  onWithdrawPendingSteer?: ((steerId: string) => Promise<boolean>) | undefined
  onCommitPendingSteers?: ((steerId?: string) => Promise<boolean>) | undefined
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const [expandedReads, setExpandedReads] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedThinking, setExpandedThinking] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedBundles, setExpandedBundles] = useState<ReadonlySet<string>>(() => new Set())
  const [whisperExpanded, setWhisperExpanded] = useState(false)

  const hasWaitingApproval = Boolean(steps?.some((step) => step.status === 'waiting_approval'))
  // Strict Live vs. Settled separation: once final prose begins streaming (and no approval blocks), fold into Settled mode.
  const isLiveMode = Boolean(streaming && (!hasContent || hasWaitingApproval))
  const open = manualOpen ?? isLiveMode

  const activeThinkingElapsedMs = useElapsedMs(
    activeThinking?.startedAt,
    Boolean(activeThinking && isLiveMode),
  )
  const totalDurationLabel = formatDuration(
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
  const receiptText = summarizeProcessReceipt(entries, steps, {
    hasUnresolvedFailure: projection.hasUnresolvedArtifactFailure,
  })

  const beatContext: BeatRenderContext = {
    streaming,
    recovering,
    artifactsById,
    selectedArtifactId,
    inspectorFocusedPending,
    expandedReads,
    expandedThinking,
    onToggleRead: (key) => setExpandedReads((previous) => toggleSetValue(previous, key)),
    onToggleThinking: (id) => setExpandedThinking((previous) => toggleSetValue(previous, id)),
    decideApproval,
    onInspectArtifact,
  }

  if (!isLiveMode) {
    return (
      <ProcessSettledView
        open={open}
        onOpenChange={(next) => setManualOpen(next)}
        receiptText={receiptText}
        totalDurationLabel={totalDurationLabel}
        projection={projection}
        beatContext={beatContext}
      />
    )
  }

  const liveHeader = resolveLiveHeader({
    messageId,
    entries,
    steps,
    activeThinking,
    recovering,
    artifactsById,
    receiptText,
  })
  const liveWindow = sliceLiveNarrativeWindow(projection.beats)
  const renderChapterBeat = (beat: NarrativeChapterBeat, isFocusBeat: boolean) => (
    <ChapterBeatNode
      key={beat.id}
      beat={beat}
      liveMode={isFocusBeat}
      context={beatContext}
      whisperExpanded={whisperExpanded}
      onToggleWhisper={isFocusBeat ? () => setWhisperExpanded((value) => !value) : undefined}
      onPendingApprovalVisibilityChange={
        isFocusBeat ? onPendingApprovalVisibilityChange : undefined
      }
    />
  )

  return (
    <ProcessCollapsibleShell
      open={open}
      onOpenChange={(next) => setManualOpen(next)}
      active
      tone={liveHeader.tone}
      iconClassName={liveHeader.tone === 'warning' ? 'text-warning' : 'text-primary-text'}
      icon={
        liveHeader.icon === 'spinner' ? (
          <Spinner className="shrink-0" aria-hidden="true" />
        ) : (
          <span className="process-live-ring" data-tone={liveHeader.tone} />
        )
      }
      main={
        <>
          <span
            className={
              liveHeader.shimmer
                ? 'process-live-label'
                : cn(
                    'shrink-0 font-medium tabular-nums',
                    liveHeader.tone === 'warning' ? 'text-warning-text' : 'text-foreground',
                  )
            }
          >
            {liveHeader.label}
          </span>
          {liveHeader.meta ? (
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {liveHeader.meta}
            </span>
          ) : null}
        </>
      }
      duration={totalDurationLabel}
    >
      <ol className="m-0 grid min-w-0 list-none gap-0 py-0.5 ps-0" aria-label="工具步骤">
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
                renderBeat={(beat) => renderChapterBeat(beat, false)}
              />
            )
          }
          if (segment.beat.kind === 'steer') {
            return <SteerBeatNode key={`steer-${segment.beat.id}`} beat={segment.beat} />
          }
          return renderChapterBeat(segment.beat, false)
        })}
        {liveWindow.activeBeat ? (
          liveWindow.activeBeat.kind === 'steer' ? (
            <SteerBeatNode key={`steer-${liveWindow.activeBeat.id}`} beat={liveWindow.activeBeat} />
          ) : (
            renderChapterBeat(liveWindow.activeBeat, true)
          )
        ) : null}
        {pendingSteers?.length ? (
          <ProcessPendingSteer
            steers={pendingSteers}
            onEdit={onEditPendingSteer}
            onWithdraw={onWithdrawPendingSteer}
            onCommit={onCommitPendingSteers}
          />
        ) : null}
      </ol>
    </ProcessCollapsibleShell>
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
  pendingSteers,
  decideApproval,
  onInspectArtifact,
  onPendingApprovalVisibilityChange,
  onEditPendingSteer,
  onWithdrawPendingSteer,
  onCommitPendingSteers,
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
  pendingSteers?: readonly PendingSteer[] | undefined
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
  onEditPendingSteer?: ((steerId: string, nextText: string) => Promise<boolean>) | undefined
  onWithdrawPendingSteer?: ((steerId: string) => Promise<boolean>) | undefined
  onCommitPendingSteers?: ((steerId?: string) => Promise<boolean>) | undefined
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
      pendingSteers={pendingSteers}
      decideApproval={decideApproval}
      onInspectArtifact={onInspectArtifact}
      onPendingApprovalVisibilityChange={onPendingApprovalVisibilityChange}
      onEditPendingSteer={onEditPendingSteer}
      onWithdrawPendingSteer={onWithdrawPendingSteer}
      onCommitPendingSteers={onCommitPendingSteers}
    />
  )
}
