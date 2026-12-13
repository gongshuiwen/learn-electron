import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ArrowDown,
  ArrowUpRight,
  ChevronRight,
  Image as ImageIcon,
  MoreHorizontal,
} from 'lucide-react'
import type { Run } from '@/api'
import { Button, loadMarkdownContent, Spinner } from '@/components'
import { cn } from '@/lib'
import {
  fileChangeVerb,
  type ApprovalDecision,
  type SessionArtifact,
  type StepStatusTone,
  type ToolStep,
} from '@/features/workbench'
import {
  formatReadGroupSummary,
  formatStepDuration,
  type ThinkingProcessEntry,
} from '../state/process'
import {
  formatActionLabel,
  isErrorLogLine,
  resolveActionPresentation,
  type LiveHistorySegment,
  type NarrativeAction,
  type NarrativeChapterBeat,
  type NarrativeSteerBeat,
} from '../state/process-narrative'
import { useLiveElapsedMs } from '../state/use-live-elapsed'
import { formatAttachmentSize } from '../storage/attachments'
import { FileTypeIcon } from './FileTypeIcon'
import { ProcessApprovalFooter, ProcessApprovalPreview } from './ProcessInlineApproval'
import {
  DiffStatsBadges,
  ProcessCommandIcon,
  ProcessMcpIcon,
  ProcessReadIcon,
  ProcessSteerIcon,
  SmartPath,
} from './ProcessPrimitives'
import { processThinkingBodyClass } from './process-styles'

const MarkdownContent = lazy(loadMarkdownContent)

const maxVisibleSteerAttachments = 3

export interface BeatRenderContext {
  streaming: boolean
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  inspectorFocusedPending: boolean
  expandedReads: ReadonlySet<string>
  expandedCommands: ReadonlyMap<string, boolean>
  onToggleRead: (key: string) => void
  onToggleCommand: (key: string, defaultOpen: boolean) => void
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}

function formatStepIndex(stepNumber: number): string {
  return String(stepNumber).padStart(2, '0')
}

export function ThinkingText({ text }: { text: string }) {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
      <MarkdownContent content={text} />
    </Suspense>
  )
}

export function LiveThinkingWhisper({
  text,
  expanded,
  onToggleExpand,
}: {
  text: string
  expanded: boolean
  onToggleExpand: () => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const autoFollowRef = useRef(true)
  const [overflows, setOverflows] = useState(false)
  const [scrolledDown, setScrolledDown] = useState(false)
  const [paused, setPaused] = useState(false)

  const syncMetrics = useCallback(() => {
    const element = boxRef.current
    if (!element) return
    const nextOverflows = element.scrollHeight > element.clientHeight + 2
    setOverflows((previous) => (previous === nextOverflows ? previous : nextOverflows))
    const nextScrolledDown = element.scrollTop > 4
    setScrolledDown((previous) => (previous === nextScrolledDown ? previous : nextScrolledDown))
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 10
    if (nearBottom) {
      autoFollowRef.current = true
      setPaused(false)
    }
  }, [])

  useLayoutEffect(() => {
    const element = boxRef.current
    if (!element) return
    if (autoFollowRef.current) {
      element.scrollTop = element.scrollHeight
    }
    syncMetrics()
  }, [text, expanded, syncMetrics])

  useEffect(() => {
    const element = boxRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncMetrics)
    observer.observe(element)
    return () => observer.disconnect()
  }, [syncMetrics])

  const handleScroll = () => {
    const element = boxRef.current
    if (!element) return
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight
    const nearBottom = distanceFromBottom <= 10
    autoFollowRef.current = nearBottom
    setPaused(!nearBottom && element.scrollHeight > element.clientHeight + 4)
    setScrolledDown(element.scrollTop > 4)
  }

  const jumpToLatest = () => {
    const element = boxRef.current
    if (!element) return
    autoFollowRef.current = true
    setPaused(false)
    element.scrollTop = element.scrollHeight
    syncMetrics()
  }

  return (
    <div
      className="process-thinking-stream relative ms-[9px] ps-[19px]"
      data-fade-top={overflows && scrolledDown ? 'true' : undefined}
    >
      <div
        ref={boxRef}
        className={cn(processThinkingBodyClass, 'thinking-peephole')}
        data-whisper="true"
        data-expanded={expanded || undefined}
        role="region"
        aria-label="思考过程内容"
        onScroll={handleScroll}
      >
        <ThinkingText text={text} />
      </div>
      {overflows || expanded ? (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          {paused && !expanded ? (
            <Button
              variant="ghost"
              size="xs"
              className="h-5 gap-1 rounded-full bg-accent px-2 text-xs text-primary-text hover:bg-selected hover:text-primary-text"
              onClick={jumpToLatest}
            >
              <ArrowDown className="size-3 shrink-0" aria-hidden="true" />
              <span>回到最新思考</span>
            </Button>
          ) : (
            <span aria-hidden="true" />
          )}
          <button
            type="button"
            className="ms-auto rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
            aria-expanded={expanded}
            onClick={onToggleExpand}
          >
            {expanded ? '收起预览' : '展开全文'}
          </button>
        </div>
      ) : null}
    </div>
  )
}

function useOverflowClamped(
  text: string,
  open: boolean,
): {
  ref: React.RefObject<HTMLSpanElement | null>
  clamped: boolean
} {
  const ref = useRef<HTMLSpanElement>(null)
  const [clamped, setClamped] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (open) return
    const check = () => {
      const next = el.scrollHeight > el.clientHeight + 1
      setClamped((previous) => (previous === next ? previous : next))
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text, open])

  return { ref, clamped: open ? true : clamped }
}

function RoundThinkingSummary({ thinkings }: { thinkings: readonly ThinkingProcessEntry[] }) {
  const [open, setOpen] = useState(false)
  const text = thinkings
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join('\n\n')
  const { ref, clamped } = useOverflowClamped(text, open)

  if (!text) return null

  return (
    <button
      type="button"
      data-slot="round-thinking-summary"
      className="process-think-summary"
      data-open={open ? 'true' : undefined}
      data-clamped={clamped ? 'true' : undefined}
      aria-expanded={clamped ? open : undefined}
      disabled={!clamped}
      onClick={() => {
        if (clamped) setOpen((value) => !value)
      }}
    >
      <span ref={ref} className="process-think-clamp">
        {text}
      </span>
      <span className="process-think-cue">{open ? '收起' : '展开'}</span>
    </button>
  )
}

function ReadsGroupRow({
  readKey,
  readSteps,
  context,
}: {
  readKey: string
  readSteps: readonly { step: ToolStep; index: number }[]
  context: BeatRenderContext
}) {
  const hasSteps = readSteps.length > 0
  const runningStartedAt = hasSteps
    ? readSteps.find(({ step }) => step.status === 'running')?.step.startedAt
    : undefined
  const liveElapsedMs = useLiveElapsedMs(runningStartedAt, Boolean(runningStartedAt))

  if (!hasSteps) return null

  const group = formatReadGroupSummary(readSteps, context.recovering)
  const expanded =
    group.failedRows.length > 0
      ? !context.expandedReads.has(readKey)
      : context.expandedReads.has(readKey)
  const durationLabel = group.running
    ? formatStepDuration(liveElapsedMs, { live: true })
    : formatStepDuration(group.totalDurationMs)
  const hasAnyRowDuration = group.rows.some((row) => Boolean(row.duration))

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]" data-slot="process-reads-group">
      <button
        type="button"
        className="process-item-row"
        data-fail={group.failedRows.length > 0 ? 'true' : undefined}
        aria-expanded={expanded}
        onClick={() => context.onToggleRead(readKey)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="process-item-icon" aria-hidden="true">
            {group.running ? (
              <Spinner className="size-3.5 shrink-0 text-primary-text" />
            ) : (
              <ProcessReadIcon className="size-3.5" />
            )}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{group.summary}</span>
          {!expanded && group.failedRows.length > 0 ? (
            <span className="shrink-0 text-[11.5px] font-medium text-destructive-text">
              {group.failedRows.length} 处失败
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-[7px]">
          {durationLabel ? (
            <span className="process-time" data-live={group.running ? 'true' : undefined}>
              {durationLabel}
            </span>
          ) : null}
          <ChevronRight className="process-chev" aria-hidden="true" />
        </span>
      </button>

      {expanded ? (
        <ul className="process-reads-detail" aria-label="查阅明细" data-slot="process-reads-detail">
          {group.rows.map((row) => {
            const isPathRow = row.tool === 'read_file' || row.tool === 'list_files'
            const splitMeta = !row.failed && !isPathRow && Boolean(row.detail && row.summary)
            const metaText = row.failed
              ? (row.summary ?? row.statusLabel)
              : splitMeta
                ? row.summary
                : (row.detail ?? row.summary)
            return (
              <li
                key={row.index}
                className="process-read-entry"
                data-fail={row.failed ? 'true' : undefined}
              >
                <span
                  className={cn(
                    'flex min-w-0 flex-1 gap-[7px]',
                    row.failed ? 'items-start' : 'items-center',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-[15px] shrink-0 place-items-center text-muted-foreground',
                      row.failed && 'mt-0.5 text-destructive-text',
                    )}
                    aria-hidden="true"
                  >
                    {isPathRow ? (
                      <FileTypeIcon
                        path={row.primary}
                        isFolder={row.tool === 'list_files'}
                        className="size-[13.5px]"
                      />
                    ) : (
                      <ProcessReadIcon className="size-[13px]" />
                    )}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{row.verb}</span>
                  <span
                    className={cn(
                      'grid min-w-0 flex-1 gap-2',
                      metaText
                        ? 'grid-cols-[minmax(0,max-content)_minmax(0,max-content)] justify-between'
                        : 'grid-cols-[minmax(0,1fr)]',
                      row.failed ? 'items-start' : 'items-baseline',
                    )}
                  >
                    {isPathRow && !row.failed ? (
                      <SmartPath path={row.primary} className="text-[11.5px]" />
                    ) : (
                      <span
                        className={cn(
                          'min-w-0 font-mono text-[11.5px]',
                          row.failed
                            ? 'text-destructive-text wrap-anywhere'
                            : 'truncate text-foreground',
                        )}
                        title={row.primary}
                      >
                        {row.primary}
                      </span>
                    )}
                    {splitMeta ? (
                      <span
                        data-slot="process-read-meta"
                        className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,max-content)] items-baseline gap-1.5 font-mono text-[11px] text-muted-foreground/75 tabular-nums"
                      >
                        <span className="min-w-0 truncate" title={row.detail}>
                          {row.detail}
                        </span>
                        <span className="text-muted-foreground/50" aria-hidden="true">
                          ·
                        </span>
                        <span className="min-w-0 truncate" title={metaText}>
                          {metaText}
                        </span>
                      </span>
                    ) : metaText ? (
                      <span
                        data-slot="process-read-meta"
                        className={cn(
                          'min-w-0 font-mono text-[11px] tabular-nums',
                          row.failed
                            ? 'text-end text-destructive-text wrap-anywhere'
                            : 'truncate text-muted-foreground/75',
                        )}
                        title={metaText}
                      >
                        {metaText}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-[7px]">
                  {hasAnyRowDuration ? (
                    <span className="process-time" aria-hidden={!row.duration || undefined}>
                      {row.duration ?? ''}
                    </span>
                  ) : null}
                  <span className="w-[13px] shrink-0" aria-hidden="true" />
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

function actionBadgeToneClass(tone: StepStatusTone): string {
  if (tone === 'danger') return 'font-medium text-destructive-text'
  if (tone === 'warning') return 'font-medium text-warning-text'
  return 'text-muted-foreground'
}

function CommandActionRow({
  action,
  context,
}: {
  action: NarrativeAction
  context: BeatRenderContext
}) {
  const { step } = action
  const artifact = context.artifactsById?.get(action.artifactId)
  const { label, title } = formatActionLabel(action, artifact)
  const presentation = resolveActionPresentation(action, context.recovering)
  const isRunning = step.status === 'applying' || step.status === 'running'
  const isUnresolvedFail = step.status === 'failed' && !presentation.recovered
  const defaultOpen = isRunning || isUnresolvedFail
  const open = context.expandedCommands.get(action.artifactId) ?? defaultOpen
  const liveElapsedMs = useLiveElapsedMs(step.startedAt, isRunning)
  const durationLabel = isRunning
    ? formatStepDuration(liveElapsedMs, { live: true })
    : formatStepDuration(step.durationMs)
  const selected = Boolean(
    context.selectedArtifactId && context.selectedArtifactId === action.artifactId,
  )
  const lines = action.outputPreviewLines ?? []
  const showStatusTag = Boolean((!open || Boolean(context.recovering)) && presentation.badge)

  return (
    <div
      className="process-enter-subtle grid min-w-0 grid-cols-[minmax(0,1fr)]"
      data-slot="process-cmd-item"
      data-fail={isUnresolvedFail ? 'true' : undefined}
    >
      <button
        type="button"
        className={cn('process-item-row', selected && 'bg-selected hover:bg-selected')}
        data-fail={isUnresolvedFail ? 'true' : undefined}
        aria-expanded={open}
        onClick={() => context.onToggleCommand(action.artifactId, defaultOpen)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={cn('process-item-icon', isUnresolvedFail && 'text-destructive-text')}
            aria-hidden="true"
          >
            {isRunning ? (
              <Spinner className="size-3.5 shrink-0 text-primary-text" />
            ) : (
              <ProcessCommandIcon className="size-3.5" />
            )}
          </span>
          <span className="shrink-0 text-foreground">运行</span>
          <code className="min-w-0 truncate font-mono text-xs text-foreground" title={title}>
            {label}
          </code>
          {showStatusTag && presentation.badge ? (
            <span
              className={cn(
                'shrink-0 text-[11.5px] whitespace-nowrap',
                actionBadgeToneClass(presentation.badge.tone),
              )}
            >
              {presentation.badge.label}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-[7px]">
          {durationLabel ? (
            <span className="process-time" data-live={isRunning ? 'true' : undefined}>
              {durationLabel}
            </span>
          ) : null}
          <ChevronRight className="process-chev" aria-hidden="true" />
        </span>
      </button>

      {open ? (
        <div
          className="process-cmd-log-panel"
          data-slot="process-cmd-log"
          data-fail={isUnresolvedFail ? 'true' : undefined}
        >
          {context.onInspectArtifact ? (
            <button
              type="button"
              className="process-cmd-log-float-btn"
              onClick={() => context.onInspectArtifact?.(action.artifactId)}
            >
              <span>完整日志</span>
              <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
          <div className="process-cmd-log" data-live={isRunning ? 'true' : undefined}>
            {lines.length > 0 ? (
              lines.map((line, index) => {
                const isErr = isUnresolvedFail && isErrorLogLine(line)
                return (
                  <div
                    key={index}
                    className="process-cmd-log-line"
                    data-err={isErr ? 'true' : undefined}
                  >
                    {line}
                  </div>
                )
              })
            ) : (
              <div className="process-cmd-log-line text-muted-foreground/75">
                {isRunning
                  ? context.recovering
                    ? '正在重连，等待确认命令状态…'
                    : '正在执行命令…'
                  : step.status === 'interrupted'
                    ? (step.summary ?? '命令已中止')
                    : step.status === 'rejected'
                      ? '已拒绝执行'
                      : step.status === 'superseded'
                        ? '已被插话取代'
                        : '无额外输出'}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function FileOrToolActionRow({
  action,
  context,
}: {
  action: NarrativeAction
  context: BeatRenderContext
}) {
  const { step } = action
  const artifact = context.artifactsById?.get(action.artifactId)
  const { label, title, isFilePath } = formatActionLabel(action, artifact)
  const presentation = resolveActionPresentation(action, context.recovering)
  const isRunning = step.status === 'applying' || step.status === 'running'
  const isUnresolvedFail = step.status === 'failed' && !presentation.recovered
  const liveElapsedMs = useLiveElapsedMs(step.startedAt, isRunning)
  const durationLabel = isRunning
    ? formatStepDuration(liveElapsedMs, { live: true })
    : formatStepDuration(step.durationMs)
  const diffStats =
    artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
      ? artifact.diffStats
      : undefined
  const diffTruncated = Boolean(
    artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
      ? artifact.diffTruncated
      : step.diffTruncated,
  )
  const selected = Boolean(
    context.selectedArtifactId && context.selectedArtifactId === action.artifactId,
  )
  const verb = action.kind === 'file' ? fileChangeVerb(step.tool, artifact) : '调用'

  return (
    <button
      type="button"
      data-slot="process-action-row"
      data-fail={isUnresolvedFail ? 'true' : undefined}
      className={cn(
        'process-item-row process-enter-subtle',
        selected && 'bg-selected hover:bg-selected',
      )}
      disabled={!context.onInspectArtifact}
      onClick={() => context.onInspectArtifact?.(action.artifactId)}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="process-item-icon" aria-hidden="true">
          {isRunning ? (
            <Spinner className="size-3.5 shrink-0 text-primary-text" />
          ) : action.kind === 'file' ? (
            <FileTypeIcon path={label} />
          ) : (
            <ProcessMcpIcon className="size-3.5" />
          )}
        </span>
        <span className="shrink-0 text-foreground">{verb}</span>
        {isFilePath ? (
          <SmartPath path={label} className="min-w-0 flex-1" />
        ) : (
          <code className="min-w-0 truncate font-mono text-xs text-foreground" title={title}>
            {label}
          </code>
        )}
        {presentation.badge ? (
          <span
            className={cn(
              'shrink-0 text-[11.5px] whitespace-nowrap',
              actionBadgeToneClass(presentation.badge.tone),
            )}
          >
            {presentation.badge.label}
          </span>
        ) : null}
      </span>

      <span className="flex shrink-0 items-center gap-[7px]">
        {action.kind === 'file' ? (
          <DiffStatsBadges stats={diffStats} truncated={diffTruncated} />
        ) : null}
        {durationLabel ? (
          <span className="process-time" data-live={isRunning ? 'true' : undefined}>
            {durationLabel}
          </span>
        ) : null}
        {context.onInspectArtifact ? (
          <ArrowUpRight className="process-inspect-icon" aria-hidden="true" />
        ) : (
          <span className="w-[13px] shrink-0" aria-hidden="true" />
        )}
      </span>
    </button>
  )
}

function ActionItemRow({
  action,
  context,
}: {
  action: NarrativeAction
  context: BeatRenderContext
}) {
  if (action.kind === 'command') {
    return <CommandActionRow action={action} context={context} />
  }
  return <FileOrToolActionRow action={action} context={context} />
}

export function SteerBeatBar({ beat }: { beat: NarrativeSteerBeat }) {
  const [textOpen, setTextOpen] = useState(false)
  const [attsExpanded, setAttsExpanded] = useState(false)
  const { ref, clamped } = useOverflowClamped(beat.text, textOpen)
  const attachments = beat.attachments ?? []
  const hiddenAttCount =
    attachments.length > maxVisibleSteerAttachments && !attsExpanded
      ? attachments.length - maxVisibleSteerAttachments
      : 0
  const visibleAtts =
    hiddenAttCount > 0 ? attachments.slice(0, maxVisibleSteerAttachments) : attachments

  return (
    <div
      data-slot="process-steer-bar"
      className="process-interjection process-enter-subtle"
      role="note"
      aria-label="用户插话"
    >
      <span
        className="mt-px grid size-[18px] shrink-0 place-items-center text-muted-foreground"
        aria-hidden="true"
      >
        <ProcessSteerIcon className="size-3.5" />
      </span>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <button
          type="button"
          className="process-interjection-text-btn"
          data-open={textOpen ? 'true' : undefined}
          data-clamped={clamped ? 'true' : undefined}
          aria-expanded={clamped ? textOpen : undefined}
          disabled={!clamped}
          onClick={() => {
            if (clamped) setTextOpen((value) => !value)
          }}
        >
          <span ref={ref} className="process-interjection-text">
            {beat.text}
          </span>
          <span className="process-think-cue">{textOpen ? '收起' : '展开'}</span>
        </button>

        {visibleAtts.length > 0 ? (
          <div className="flex min-w-0 flex-wrap items-center gap-[5px]">
            {visibleAtts.map((att, index) => {
              const isImage = att.mimeType !== 'text/plain'
              return (
                <span
                  key={`${index}:${att.name}`}
                  className="inline-flex h-7 max-w-[210px] min-w-0 items-center gap-1.5 rounded-[7px] border border-border bg-card ps-1 pe-2 text-[11.5px] text-foreground"
                  title={att.name}
                >
                  <span
                    className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-sm border border-border bg-muted"
                    aria-hidden="true"
                  >
                    {isImage && att.previewSrc ? (
                      <img src={att.previewSrc} alt="" className="block size-full object-cover" />
                    ) : isImage ? (
                      <ImageIcon className="size-3 text-muted-foreground" />
                    ) : (
                      <FileTypeIcon path={att.name} className="size-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 truncate font-mono text-[11px]">{att.name}</span>
                  <span className="shrink-0 font-mono text-[10px] whitespace-nowrap text-muted-foreground/75 tabular-nums">
                    {formatAttachmentSize(att.size)}
                  </span>
                </span>
              )
            })}
            {hiddenAttCount > 0 ? (
              <button
                type="button"
                className="h-7 rounded-[7px] border border-dashed border-input px-2 text-[11px] whitespace-nowrap text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
                onClick={() => setAttsExpanded(true)}
              >
                +{hiddenAttCount} 个附件
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function roundIdxState(
  beat: NarrativeChapterBeat,
): 'ok' | 'fail' | 'active' | 'waiting' | 'stopped' {
  if (beat.status === 'waiting_approval') return 'waiting'
  if (beat.status === 'active') return 'active'
  if (beat.unresolvedErrorCount > 0) return 'fail'
  if (beat.status === 'interrupted' || beat.status === 'superseded') return 'stopped'
  return 'ok'
}

export function PastRoundNode({
  beat,
  expanded,
  onToggle,
  context,
}: {
  beat: NarrativeChapterBeat
  expanded: boolean
  onToggle: () => void
  context: BeatRenderContext
}) {
  const idxState = roundIdxState(beat)
  const durationLabel = formatStepDuration(beat.durationMs)
  const showFailTag = !expanded && beat.unresolvedErrorCount > 0
  const showStoppedTag =
    !expanded && !showFailTag && (beat.status === 'interrupted' || beat.status === 'superseded')

  return (
    <div className="process-round-past" data-slot="process-round-past" data-state={idxState}>
      <button
        type="button"
        className="process-round-past-btn"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="process-round-idx" data-state={idxState}>
            {formatStepIndex(beat.stepNumber)}
          </span>
          <span
            className={cn(
              'min-w-0 truncate',
              idxState === 'stopped' ? 'text-muted-foreground' : 'text-foreground',
            )}
          >
            {beat.title}
          </span>
          {showFailTag ? (
            <span className="shrink-0 text-xs whitespace-nowrap text-destructive-text">
              {beat.unresolvedErrorCount} 处报错
            </span>
          ) : null}
          {showStoppedTag ? (
            <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
              {beat.status === 'superseded' ? '已取代' : '已中止'}
            </span>
          ) : null}
        </span>

        <span className="flex shrink-0 items-center gap-[7px]">
          {durationLabel ? <span className="process-time">{durationLabel}</span> : null}
          <ChevronRight className="process-chev" aria-hidden="true" />
        </span>
      </button>

      {expanded ? (
        <div className="process-round-past-body" data-slot="process-round-past-body">
          <RoundThinkingSummary thinkings={beat.thinkings} />
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px">
            <ReadsGroupRow
              readKey={`reads:${beat.id}`}
              readSteps={beat.readSteps}
              context={context}
            />
            {beat.actions.map((action) => (
              <ActionItemRow key={action.artifactId} action={action} context={context} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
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
  renderBeat: (beat: NarrativeChapterBeat) => ReactNode
}) {
  const durationLabel = formatStepDuration(bundle.totalDurationMs)

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]" data-slot="process-history-bundle">
      <button
        type="button"
        className="process-earlier-btn"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="process-round-idx" aria-hidden="true">
            <MoreHorizontal className="size-3.5" />
          </span>
          <span className="min-w-0 truncate">{bundle.summary}</span>
          {!expanded && bundle.errorCount > 0 ? (
            <span className="shrink-0 text-xs whitespace-nowrap text-destructive-text">
              {bundle.errorCount} 处报错
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-[7px]">
          {durationLabel ? <span className="process-time">{durationLabel}</span> : null}
          <ChevronRight className="process-chev" aria-hidden="true" />
        </span>
      </button>

      {expanded ? (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5">
          {bundle.beats.map((beat) => renderBeat(beat))}
        </div>
      ) : null}
    </div>
  )
}

export function ActiveRoundCard({
  beat,
  context,
  onPendingApprovalVisibilityChange,
}: {
  beat: NarrativeChapterBeat
  context: BeatRenderContext
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const autoFollowRef = useRef(true)
  const [scrolledTop, setScrolledTop] = useState(false)
  const [hasBelow, setHasBelow] = useState(false)
  const [pausedFollow, setPausedFollow] = useState(false)

  const pendingAction = beat.actions.find((action) => action.step.status === 'waiting_approval')
  const settledActions = pendingAction
    ? beat.actions.filter((action) => action !== pendingAction)
    : beat.actions
  const isWaiting = Boolean(pendingAction)
  const isActivelyRunning = beat.status === 'active' && context.streaming && !isWaiting
  const isThinkingOnly =
    isActivelyRunning &&
    Boolean(beat.activeThinking) &&
    beat.readSteps.length === 0 &&
    beat.actions.length === 0

  const liveElapsedMs = useLiveElapsedMs(beat.liveStartedAt ?? beat.startedAt, isActivelyRunning)
  const effectiveElapsedMs =
    isActivelyRunning && liveElapsedMs !== undefined
      ? beat.liveStartedAt
        ? (beat.durationMs ?? 0) + liveElapsedMs
        : Math.max(beat.durationMs ?? 0, liveElapsedMs)
      : beat.durationMs
  const durationLabel = isActivelyRunning
    ? formatStepDuration(effectiveElapsedMs, { live: true })
    : formatStepDuration(beat.durationMs)

  const syncScrollMetrics = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const sb = Math.max(0, el.offsetWidth - el.clientWidth)
    el.style.setProperty('--active-sb', `${sb}px`)
    const nextTop = el.scrollTop > 2
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const nextBelow = distance > 14
    setScrolledTop((prev) => (prev === nextTop ? prev : nextTop))
    setHasBelow((prev) => (prev === nextBelow ? prev : nextBelow))
    if (distance <= 18) {
      autoFollowRef.current = true
      setPausedFollow(false)
    }
  }, [])

  const contentSignature = `${beat.id}:${beat.thinkings.map((t) => t.text.length).join(',')}:${beat.readSteps.length}:${beat.actions.map((a) => `${a.step.status}:${a.outputPreviewLines?.length ?? 0}`).join(',')}`

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (autoFollowRef.current) {
      el.scrollTop = el.scrollHeight
    }
    syncScrollMetrics()
  }, [contentSignature, syncScrollMetrics])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncScrollMetrics)
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncScrollMetrics])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distance <= 18
    autoFollowRef.current = nearBottom
    setPausedFollow(!nearBottom && el.scrollHeight > el.clientHeight + 8)
    setScrolledTop(el.scrollTop > 2)
    setHasBelow(distance > 14)
  }

  const jumpToLatest = () => {
    const el = scrollRef.current
    if (!el) return
    autoFollowRef.current = true
    setPausedFollow(false)
    el.scrollTop = el.scrollHeight
    syncScrollMetrics()
  }

  const pendingArtifact = pendingAction
    ? context.artifactsById?.get(pendingAction.artifactId)
    : undefined

  return (
    <div
      data-slot="process-active-round"
      data-waiting={isWaiting ? 'true' : undefined}
      className="process-round-active shadow-xs"
    >
      <div className="process-active-scroll-wrap" data-has-below={hasBelow ? 'true' : undefined}>
        <div ref={scrollRef} className="process-active-scroll thin-scroll" onScroll={handleScroll}>
          <div
            className="process-active-head"
            data-slot="process-header"
            data-scrolled={scrolledTop ? 'true' : undefined}
          >
            <span
              data-slot="process-header-main"
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <span className="process-round-idx" data-state={isWaiting ? 'waiting' : 'active'}>
                {formatStepIndex(beat.stepNumber)}
              </span>
              <span
                className={cn(
                  'min-w-0 truncate text-[13px] font-medium text-foreground',
                  isThinkingOnly && 'process-live-label',
                )}
              >
                {beat.title}
              </span>
            </span>
            {durationLabel ? (
              <span
                data-slot="process-duration"
                className="process-time"
                data-live={isActivelyRunning ? 'true' : undefined}
              >
                {durationLabel}
              </span>
            ) : null}
          </div>

          <div className="process-active-body">
            <RoundThinkingSummary thinkings={beat.thinkings} />
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px">
              <ReadsGroupRow
                readKey={`reads:${beat.id}`}
                readSteps={beat.readSteps}
                context={context}
              />
              {settledActions.map((action) => (
                <ActionItemRow key={action.artifactId} action={action} context={context} />
              ))}
              {pendingAction ? (
                <ProcessApprovalPreview
                  artifactId={pendingAction.artifactId}
                  step={pendingAction.step}
                  artifact={pendingArtifact}
                  onInspectArtifact={context.onInspectArtifact}
                />
              ) : null}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="process-jump-latest shadow-xs"
          data-show={pausedFollow && hasBelow ? 'true' : undefined}
          aria-hidden={!(pausedFollow && hasBelow) || undefined}
          tabIndex={pausedFollow && hasBelow ? 0 : -1}
          onClick={jumpToLatest}
        >
          <span>回到最新</span>
          <ArrowDown className="size-3 shrink-0" aria-hidden="true" />
        </button>
      </div>

      {pendingAction ? (
        <ProcessApprovalFooter
          step={pendingAction.step}
          artifact={pendingArtifact}
          inspectorFocused={context.inspectorFocusedPending}
          recovering={context.recovering}
          decideApproval={context.decideApproval}
          onVisibilityChange={onPendingApprovalVisibilityChange}
        />
      ) : null}
    </div>
  )
}
