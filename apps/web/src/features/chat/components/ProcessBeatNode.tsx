import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronRight,
  FileText,
  FolderSearch,
  Layers,
  RotateCcw,
} from 'lucide-react'
import type { Run } from '@/api'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Spinner,
  StatusBadge,
  StatusDot,
} from '@/components'
import { cn } from '@/lib'
import {
  isFileChangeArtifact,
  isFileMutationTool,
  type ApprovalDecision,
  type SessionArtifact,
  type StepStatusTone,
  type ToolStep,
} from '../state/artifacts'
import {
  extractThinkingHeadline,
  formatDuration,
  formatReadGroupSummary,
  type ThinkingProcessEntry,
} from '../state/process'
import {
  formatActionLabel,
  resolveActionPresentation,
  type LiveHistorySegment,
  type NarrativeAction,
  type NarrativeChapterBeat,
  type NarrativeSteerBeat,
} from '../state/process-narrative'
import { ProcessInlineApproval } from './ProcessInlineApproval'
import {
  CommandTailPreview,
  DiffStatsBadges,
  FileActionIcon,
  ProcessCommandIcon,
  ProcessMcpIcon,
  ProcessNoteIcon,
  ProcessReadIcon,
  ProcessSteerIcon,
  ProcessThinkingIcon,
  SmartPath,
} from './ProcessPrimitives'
import {
  processCollapsibleContentClass,
  processDurationClass,
  processThinkingBodyClass,
} from './process-styles'

export interface BeatRenderContext {
  streaming: boolean
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  inspectorFocusedPending: boolean
  expandedReads: ReadonlySet<string>
  expandedThinking: ReadonlySet<string>
  onToggleRead: (key: string) => void
  onToggleThinking: (id: string) => void
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}

const ThinkingMarkdown = lazy(() =>
  import('./MarkdownContent').then((module) => ({ default: module.ThinkingMarkdown })),
)

export function ThinkingText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
      <ThinkingMarkdown content={text} streaming={streaming} />
    </Suspense>
  )
}

const processNodeClass =
  'process-node group/node relative grid min-w-0 grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 py-[3px]'

const processAxisBaseClass =
  'relative z-(--z-base) mt-1 grid h-[18px] w-5 place-items-center rounded-full bg-background'

const processSubToggleClass =
  'group/sub -ms-1.5 flex min-h-[26px] w-[calc(100%+6px)] max-w-[calc(100%+6px)] min-w-0 items-center gap-[7px] rounded-md py-0.5 ps-1.5 pe-2 text-start text-sm text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground pointer-coarse:min-h-9'

const processSubChevronClass =
  'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none group-aria-expanded/sub:rotate-90'

function processAxisToneClass(tone: StepStatusTone, mutedDanger = false): string {
  if (tone === 'active') return 'text-primary-text'
  if (tone === 'warning') return 'text-warning'
  if (tone === 'success') return 'text-success'
  if (tone === 'danger') {
    return mutedDanger
      ? 'text-[color-mix(in_oklab,var(--destructive-text)_72%,var(--muted-foreground))]'
      : 'text-destructive-text'
  }
  return 'text-muted-foreground'
}

function ReadToolIcon({ tool }: { tool: ToolStep['tool'] }) {
  const iconClass = 'size-3.5 shrink-0 opacity-75'
  if (tool === 'search_text') return <ProcessReadIcon className={iconClass} />
  if (tool === 'read_file') return <FileText className={iconClass} aria-hidden="true" />
  return <FolderSearch className={iconClass} aria-hidden="true" />
}

function ActionLeadingIcon({
  tool,
  artifact,
  inFlight,
}: {
  tool: ToolStep['tool']
  artifact?: SessionArtifact | undefined
  inFlight: boolean
}) {
  const cls = 'size-[14px] shrink-0'
  if (inFlight) return <Spinner data-slot="process-axis-icon" className={cls} aria-hidden="true" />
  if (isFileChangeArtifact(artifact)) {
    return (
      <FileActionIcon
        action={artifact.fileChangeKind}
        data-slot="process-axis-icon"
        className={cls}
      />
    )
  }
  if (tool === 'run_command') {
    return <ProcessCommandIcon data-slot="process-axis-icon" className={cls} data-kind="command" />
  }
  if (tool === 'mcp_tool' || tool === 'acp_tool') {
    return <ProcessMcpIcon data-slot="process-axis-icon" className={cls} data-kind="command" />
  }
  if (isFileMutationTool(tool)) {
    return <FileActionIcon action={tool} data-slot="process-axis-icon" className={cls} />
  }
  return <FileText data-slot="process-axis-icon" className={cls} aria-hidden="true" />
}

export function LiveThinkingWhisper({
  text,
  expanded,
  onToggleExpand,
  embedded = false,
}: {
  text: string
  expanded: boolean
  onToggleExpand: () => void
  embedded?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const autoFollowRef = useRef(true)
  const [scrollState, setScrollState] = useState({
    hasOverflow: false,
    fadeTop: false,
    paused: false,
  })

  const syncScrollMetrics = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    const hasOverflow = element.scrollHeight > element.clientHeight + 6
    const nearBottom = element.scrollHeight - element.clientHeight - element.scrollTop <= 18
    const fadeTop = !expanded && hasOverflow && element.scrollTop > 4
    const paused = !expanded && hasOverflow && !nearBottom
    autoFollowRef.current = !paused
    setScrollState((previous) =>
      previous.hasOverflow === hasOverflow &&
      previous.fadeTop === fadeTop &&
      previous.paused === paused
        ? previous
        : { hasOverflow, fadeTop, paused },
    )
  }, [expanded])

  const followAndSync = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    if (autoFollowRef.current) element.scrollTop = element.scrollHeight
    syncScrollMetrics()
  }, [syncScrollMetrics])

  useLayoutEffect(() => {
    followAndSync()
  }, [text, expanded, followAndSync])

  useEffect(() => {
    const element = scrollRef.current
    const content = contentRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(followAndSync)
    observer.observe(element)
    if (content) observer.observe(content)
    return () => observer.disconnect()
  }, [followAndSync])

  const resumeFollow = () => {
    autoFollowRef.current = true
    followAndSync()
  }

  return (
    <div
      data-slot="process-thinking-whisper"
      className={cn(
        'process-thinking-stream relative',
        embedded ? 'ms-0 mt-1 ps-3' : 'ms-[9px] ps-[19px]',
      )}
      data-embedded={embedded || undefined}
      data-fade-top={scrollState.fadeTop ? 'true' : undefined}
    >
      <div
        ref={scrollRef}
        className="thinking-peephole thinking-markdown thin-scroll overflow-y-auto py-0.5 pe-1 text-xs leading-[1.58] text-muted-foreground wrap-anywhere"
        data-whisper="true"
        data-expanded={expanded || undefined}
        role="region"
        aria-label="思考过程内容"
        onScroll={syncScrollMetrics}
      >
        <div ref={contentRef}>
          <ThinkingText text={text} streaming />
        </div>
      </div>
      {scrollState.paused && !expanded ? (
        <Button
          variant="outline"
          size="xs"
          className="absolute end-2 bottom-6 z-(--z-sticky) h-auto rounded-full border-primary-text/25 py-0.5 text-primary-text shadow-sm hover:text-primary-text"
          onClick={resumeFollow}
        >
          <ArrowDown className="size-3 shrink-0" aria-hidden="true" />
          <span>回到最新思考</span>
        </Button>
      ) : null}
      {scrollState.hasOverflow || expanded ? (
        <div className="mt-0.5 flex min-h-5 items-center gap-2">
          <Button
            variant="ghost"
            size="xs"
            className="-ms-1.5 h-auto rounded-sm px-1.5 py-0.5 text-muted-foreground hover:text-foreground"
            onClick={() => {
              autoFollowRef.current = true
              onToggleExpand()
            }}
          >
            {expanded ? '收起预览' : '展开全文'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function ReadFootnote({
  steps,
  recovering,
  expanded,
  onToggle,
}: {
  steps: readonly { step: ToolStep; index: number }[]
  recovering?: Run['status'] | undefined
  expanded: boolean
  onToggle: () => void
}) {
  const group = formatReadGroupSummary(steps, recovering)
  const groupDuration = !group.running ? formatDuration(group.totalDurationMs) : undefined
  const orderedRows = group.failedRows.length
    ? [...group.failedRows, ...group.rows.filter((row) => !row.failed)]
    : group.rows

  return (
    <Collapsible
      open={expanded}
      onOpenChange={onToggle}
      className="min-w-0 text-xs text-muted-foreground"
    >
      <CollapsibleTrigger
        data-slot="process-sub-toggle"
        className={cn(processSubToggleClass, 'text-xs')}
      >
        {group.running ? (
          <Spinner className="size-3.5 shrink-0 text-primary-text" aria-hidden="true" />
        ) : (
          <ProcessReadIcon className="size-3.5 shrink-0 opacity-75" />
        )}
        <span className="min-w-0 flex-1 truncate tabular-nums">{group.summary}</span>
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {group.failedRows.length ? (
            <StatusBadge tone="danger" compact>
              {group.failedRows.length} 项失败
            </StatusBadge>
          ) : null}
          {groupDuration ? (
            <span data-slot="process-duration" className={processDurationClass}>
              {groupDuration}
            </span>
          ) : null}
          <ChevronRight className={processSubChevronClass} aria-hidden="true" />
        </span>
      </CollapsibleTrigger>

      <CollapsibleContent className={processCollapsibleContentClass}>
        <ul
          data-slot="process-read-list"
          className="mt-1 mb-0.5 grid min-w-0 gap-1 rounded-lg bg-muted px-2.5 py-1.5 text-xs leading-5 text-muted-foreground wrap-anywhere"
        >
          {orderedRows.map((row, rowIndex) => {
            const statusText = row.summary ?? row.statusLabel
            const isFilePath = row.tool === 'read_file' || row.tool === 'list_files'
            const isSectionStart =
              group.failedRows.length > 0 && rowIndex === group.failedRows.length
            return (
              <li
                key={row.index}
                data-slot="process-read-row"
                className={cn(
                  'flex min-w-0 items-center justify-between gap-2.5 py-0.5',
                  isSectionStart && 'mt-1 border-t border-dashed border-border pt-1.5',
                )}
                data-tone={row.tone}
                data-section-start={isSectionStart ? 'true' : undefined}
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <ReadToolIcon tool={row.tool} />
                  <span className="shrink-0 font-medium text-muted-foreground">{row.verb}</span>
                  {isFilePath ? (
                    <SmartPath
                      path={row.primary}
                      className="min-w-0 truncate font-mono text-foreground"
                    />
                  ) : (
                    <code
                      className="min-w-0 truncate font-mono text-foreground"
                      title={row.primary}
                    >
                      {row.primary}
                    </code>
                  )}
                  {row.detail ? (
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      {row.detail}
                    </span>
                  ) : null}
                </span>
                <span className="flex max-w-[46%] min-w-0 shrink-0 items-center gap-2 text-end tabular-nums">
                  <span
                    className={cn(
                      'min-w-0 truncate',
                      row.tone === 'danger' && 'font-medium text-destructive-text',
                      row.tone === 'warning' && 'text-warning-text',
                    )}
                    title={statusText}
                  >
                    {statusText}
                  </span>
                  {row.duration ? (
                    <span className={processDurationClass}>{row.duration}</span>
                  ) : null}
                </span>
              </li>
            )
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function ActionRow({
  action,
  context,
  showInlineIcon,
  onPendingApprovalVisibilityChange,
}: {
  action: NarrativeAction
  context: BeatRenderContext
  showInlineIcon: boolean
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const { step } = action
  const artifact = context.artifactsById?.get(action.artifactId)
  const selected = context.selectedArtifactId === action.artifactId

  if (step.status === 'waiting_approval' && step.approval && context.streaming) {
    return (
      <ProcessInlineApproval
        artifactId={action.artifactId}
        step={step}
        artifact={artifact}
        inspectorFocused={context.inspectorFocusedPending}
        recovering={context.recovering}
        decideApproval={context.decideApproval}
        onInspectArtifact={context.onInspectArtifact}
        onVisibilityChange={onPendingApprovalVisibilityChange}
      />
    )
  }

  const stepRecovering =
    step.status === 'applying' || step.status === 'running' ? context.recovering : undefined
  const presentation = resolveActionPresentation(action, stepRecovering)
  const inFlight = (step.status === 'applying' || step.status === 'running') && !stepRecovering
  const isSuperseded = step.status === 'superseded'
  const formatted = formatActionLabel(action, artifact)
  const isFileChange = isFileChangeArtifact(artifact)
  const stats = isFileChange ? artifact.diffStats : undefined
  const diffTruncated = Boolean(isFileChange ? artifact.diffTruncated : step.diffTruncated)
  const duration = !inFlight ? formatDuration(step.durationMs) : undefined

  return (
    <div className="min-w-0">
      <button
        type="button"
        data-slot="process-artifact-chip"
        className={cn(
          'group -ms-1.5 flex min-h-[26px] w-[calc(100%+6px)] max-w-[calc(100%+6px)] min-w-0 items-center gap-2 overflow-hidden rounded-md border border-transparent py-0.5 ps-[5px] pe-[7px] text-start text-xs text-foreground transition-[background-color,border-color] duration-100 hover:border-border hover:bg-accent pointer-coarse:min-h-9',
          presentation.tone === 'warning' && 'border-warning-border bg-warning-soft',
          selected && 'border-input bg-selected',
          isSuperseded && 'opacity-70',
        )}
        data-tone={presentation.tone}
        data-selected={selected || undefined}
        data-superseded={isSuperseded || undefined}
        aria-pressed={context.onInspectArtifact ? selected : undefined}
        onClick={() => context.onInspectArtifact?.(action.artifactId)}
      >
        {showInlineIcon ? (
          <span
            className={cn(
              'inline-grid size-4 shrink-0 place-items-center',
              processAxisToneClass(presentation.tone),
            )}
            aria-hidden="true"
          >
            <ActionLeadingIcon tool={step.tool} artifact={artifact} inFlight={inFlight} />
          </span>
        ) : null}
        <span
          className={cn('flex min-w-0 flex-1 items-center gap-1.5', isSuperseded && 'line-through')}
        >
          {formatted.isFilePath ? (
            <SmartPath
              path={formatted.label}
              className="max-w-full min-w-0 truncate font-mono text-xs font-medium text-foreground"
            />
          ) : (
            <span
              className="max-w-full min-w-0 truncate font-mono text-xs font-medium text-foreground"
              title={formatted.title}
            >
              {formatted.label}
            </span>
          )}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {!isSuperseded ? <DiffStatsBadges stats={stats} truncated={diffTruncated} /> : null}
          {presentation.badge ? (
            <StatusBadge tone={presentation.badge.tone} compact role="status">
              {presentation.badge.tone === 'warning' ? <StatusDot kind="warn" /> : null}
              {presentation.recoveryPass ? (
                <Check className="size-3 shrink-0" aria-hidden="true" />
              ) : null}
              {presentation.recovered ? (
                <RotateCcw className="size-3 shrink-0" aria-hidden="true" />
              ) : null}
              {presentation.badge.label}
            </StatusBadge>
          ) : null}
          {duration ? (
            <span data-slot="process-duration" className={processDurationClass} aria-hidden="true">
              {duration}
            </span>
          ) : null}
          <span
            className="inline-flex shrink-0 items-center text-muted-foreground opacity-50 transition-[opacity,color] duration-100 group-hover:text-primary-text group-hover:opacity-100 group-data-[selected=true]:text-primary-text group-data-[selected=true]:opacity-100"
            aria-hidden="true"
          >
            <ArrowUpRight className="size-3.5 shrink-0" />
          </span>
        </span>
      </button>
      {action.outputPreviewLines?.length && !presentation.recovered ? (
        <CommandTailPreview
          lines={action.outputPreviewLines}
          failed={step.status === 'failed' && action.recoveredByStepIndex === undefined}
        />
      ) : null}
    </div>
  )
}

function SettledThinkingRow({
  entry,
  expanded,
  onToggle,
}: {
  entry: ThinkingProcessEntry
  expanded: boolean
  onToggle: () => void
}) {
  const headline = extractThinkingHeadline(entry.text, 'first')
  const duration = formatDuration(entry.durationMs)
  return (
    <Collapsible open={expanded} onOpenChange={onToggle} className="min-w-0">
      <CollapsibleTrigger
        data-slot="process-sub-toggle"
        className={cn(processSubToggleClass, 'text-xs')}
      >
        <ProcessThinkingIcon className="size-3.5 shrink-0 opacity-75" />
        <span className="shrink-0 font-medium text-muted-foreground">思考</span>
        {headline ? (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{headline}</span>
        ) : null}
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {duration ? (
            <span data-slot="process-duration" className={processDurationClass}>
              {duration}
            </span>
          ) : null}
          <ChevronRight className={processSubChevronClass} aria-hidden="true" />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className={processCollapsibleContentClass}>
        <div
          className="process-thinking-stream relative ms-0 mt-0.5 ps-3"
          data-settled="true"
          data-embedded="true"
        >
          <div className={processThinkingBodyClass} role="region" aria-label="思考过程内容">
            <ThinkingText text={entry.text} />
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function SteerBeatNode({ beat }: { beat: NarrativeSteerBeat }) {
  const deliveryLabel =
    beat.delivery === 'approval_override'
      ? '途中插话 · 取代待审批'
      : beat.delivery === 'queued'
        ? '排队插话 · 已切入'
        : '途中插话 · 同轮转向'
  return (
    <li
      data-slot="process-steer-node"
      data-kind="steer"
      data-tone="active"
      className={processNodeClass}
    >
      <span
        className={cn(processAxisBaseClass, 'bg-primary-soft text-primary-text')}
        aria-hidden="true"
      >
        <ProcessSteerIcon className="size-[13px] shrink-0" />
      </span>
      <div className="my-0.5 min-w-0 rounded-lg border border-primary-text/25 bg-primary-soft/75 px-2.5 py-1.5 text-xs">
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-primary-text">
          <span>{deliveryLabel}</span>
        </div>
        <p className="mt-0.5 text-sm leading-[1.5] text-foreground wrap-anywhere">{beat.text}</p>
      </div>
    </li>
  )
}

export function ChapterBeatNode({
  beat,
  liveMode,
  context,
  whisperExpanded = false,
  onToggleWhisper,
  onPendingApprovalVisibilityChange,
}: {
  beat: NarrativeChapterBeat
  liveMode: boolean
  context: BeatRenderContext
  whisperExpanded?: boolean | undefined
  onToggleWhisper?: (() => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const isChapterLive = liveMode && (beat.status === 'active' || beat.status === 'waiting_approval')
  const showExplicitHeading =
    beat.explicitTitle ||
    (beat.actions.length > 0 && beat.readSteps.length > 0) ||
    beat.actions.length > 1 ||
    (beat.actions.length === 0 && beat.readSteps.length === 0 && Boolean(beat.activeThinking))

  // When a chapter has only 1 read group and no explicit title/actions, avoid duplicating the read summary as a heading.
  const durationLabel = !isChapterLive ? formatDuration(beat.durationMs) : undefined
  const activeThinking = liveMode ? beat.activeThinking : undefined
  const settledThinkings = beat.thinkings.filter((entry) => entry !== activeThinking)

  // Determine the single optical axis icon for this chapter node.
  const onlyAction = !showExplicitHeading && beat.actions.length === 1 ? beat.actions[0] : undefined
  const onlyRead = !showExplicitHeading && beat.actions.length === 0 && beat.readSteps.length > 0

  return (
    <li
      data-slot="process-beat-node"
      data-kind="chapter"
      data-tone={beat.tone}
      className={processNodeClass}
    >
      <span
        className={cn(
          processAxisBaseClass,
          processAxisToneClass(beat.tone, beat.actions.length === 0),
        )}
        aria-hidden="true"
      >
        {beat.status === 'waiting_approval' ? (
          <span className="process-live-ring" data-tone="warning" />
        ) : beat.status === 'active' ? (
          beat.activeThinking && !beat.actions.length && !beat.readSteps.length ? (
            <span className="process-live-ring" />
          ) : (
            <Spinner className="size-[15px] shrink-0" aria-hidden="true" />
          )
        ) : onlyAction ? (
          <ActionLeadingIcon
            tool={onlyAction.step.tool}
            artifact={context.artifactsById?.get(onlyAction.artifactId)}
            inFlight={false}
          />
        ) : onlyRead ? (
          <ProcessReadIcon className="size-[15px] shrink-0" />
        ) : beat.thinkings.length > 0 &&
          beat.actions.length === 0 &&
          beat.readSteps.length === 0 ? (
          <ProcessThinkingIcon className="size-[15px] shrink-0" />
        ) : (
          <ProcessNoteIcon className="size-[15px] shrink-0 opacity-80" />
        )}
      </span>

      <div className="grid min-w-0 gap-1">
        {showExplicitHeading ? (
          <div className="flex min-h-[24px] min-w-0 items-baseline justify-between gap-2 pe-2">
            <div
              className={cn(
                'min-w-0 flex-1 text-sm leading-[1.52] wrap-anywhere',
                isChapterLive ? 'font-medium text-foreground' : 'text-foreground/90',
              )}
            >
              {beat.explicitTitle ? <ThinkingText text={beat.title} /> : <span>{beat.title}</span>}
            </div>
            {durationLabel ? (
              <span data-slot="process-duration" className={processDurationClass}>
                {durationLabel}
              </span>
            ) : null}
          </div>
        ) : null}

        {beat.readSteps.length > 0 ? (
          <ReadFootnote
            steps={beat.readSteps}
            recovering={context.recovering}
            expanded={context.expandedReads.has(beat.id)}
            onToggle={() => context.onToggleRead(beat.id)}
          />
        ) : null}

        {beat.actions.length > 0 ? (
          <div className="grid min-w-0 gap-1">
            {beat.actions.map((action) => (
              <ActionRow
                key={action.artifactId}
                action={action}
                context={context}
                showInlineIcon={!onlyAction}
                onPendingApprovalVisibilityChange={onPendingApprovalVisibilityChange}
              />
            ))}
          </div>
        ) : null}

        {activeThinking && onToggleWhisper ? (
          <LiveThinkingWhisper
            text={activeThinking.text}
            expanded={whisperExpanded}
            onToggleExpand={onToggleWhisper}
            embedded
          />
        ) : null}

        {!liveMode && settledThinkings.length > 0
          ? settledThinkings.map((thinkingEntry) => (
              <SettledThinkingRow
                key={thinkingEntry.id}
                entry={thinkingEntry}
                expanded={context.expandedThinking.has(thinkingEntry.id)}
                onToggle={() => context.onToggleThinking(thinkingEntry.id)}
              />
            ))
          : null}
      </div>
    </li>
  )
}

export function HistoryBundleNode({
  bundle,
  expanded,
  onToggle,
  renderBeat,
}: {
  bundle: Extract<LiveHistorySegment, { kind: 'bundle' }>
  expanded: boolean
  onToggle: () => void
  renderBeat: (beat: NarrativeChapterBeat) => React.ReactNode
}) {
  return (
    <>
      <li
        data-slot="process-history-bundle"
        data-kind="bundle"
        data-tone="neutral"
        className={processNodeClass}
      >
        <span className={cn(processAxisBaseClass, 'text-muted-foreground')} aria-hidden="true">
          <Layers className="size-3.5 shrink-0 opacity-75" />
        </span>
        <button
          type="button"
          className={cn(processSubToggleClass, 'text-xs')}
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className="min-w-0 flex-1 truncate tabular-nums">{bundle.summary}</span>
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none',
              expanded && 'rotate-90',
            )}
            aria-hidden="true"
          />
        </button>
      </li>
      {expanded ? bundle.beats.map((beat) => renderBeat(beat)) : null}
    </>
  )
}
