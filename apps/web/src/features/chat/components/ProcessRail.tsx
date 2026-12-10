import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  FileText,
  FolderSearch,
  LoaderCircle,
} from 'lucide-react'
import type { ProcessEntry, Run } from '@/api'
import { cn } from '@/lib'
import {
  artifactId,
  isArtifactTool,
  isFileMutationTool,
  resolveStepStatus,
  toolLabels,
  type SessionArtifact,
  type ToolStep,
} from '../state/artifacts'
import {
  activeThinkingEntry,
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatDuration,
  formatReadGroupSummary,
  formatStepTarget,
  formatThinkingDuration,
  groupProcessTimeline,
  resolveProcessEntries,
  summarizeProcessReceipt,
  summarizeWorkflowDurationMs,
  type ThinkingProcessEntry,
} from '../state/process'
import {
  CollapsibleDisclosure,
  DiffStatsBadges,
  FileActionIcon,
  ProcessCommandIcon,
  ProcessMcpIcon,
  ProcessNoteIcon,
  ProcessReadIcon,
  ProcessThinkingIcon,
  ProcessWorkflowIcon,
  SmartPath,
} from './ProcessPrimitives'
import { processChipStatusClass, processDurationClass } from './process-styles'

const processHeaderClass =
  'group/hdr -ms-1.5 flex min-h-[30px] w-[calc(100%+6px)] max-w-[calc(100%+6px)] min-w-0 items-center gap-2.5 rounded-lg py-[3px] ps-1.5 pe-2 text-start text-sm text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground max-[600px]:min-h-9'

const processSubToggleClass =
  'group/sub -ms-1.5 flex min-h-[26px] w-[calc(100%+6px)] max-w-[calc(100%+6px)] min-w-0 items-center gap-[7px] rounded-md py-0.5 ps-1.5 pe-2 text-start text-sm text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground max-[600px]:min-h-9'

const processThinkingBodyClass =
  'thinking-markdown thin-scroll max-h-[min(360px,45dvh)] overflow-y-auto py-0.5 pe-1 text-sm leading-[1.62] text-muted-foreground wrap-anywhere'

const processHeaderChevronClass =
  'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none group-aria-expanded/hdr:rotate-90'

const processSubChevronClass =
  'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none group-aria-expanded/sub:rotate-90'

const processNodeClass =
  'process-node group/node relative grid min-w-0 grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 py-[3px]'

const processAxisBaseClass =
  'relative z-(--z-base) mt-1 grid h-[18px] w-5 place-items-center rounded-full bg-background'

function processAxisToneClass(
  tone: 'neutral' | 'active' | 'warning' | 'success' | 'danger',
  readGroup = false,
): string {
  if (tone === 'active') return 'text-primary-text'
  if (tone === 'warning') return 'text-warning'
  if (tone === 'success') return 'text-success'
  if (tone === 'danger') {
    return readGroup
      ? 'text-[color-mix(in_oklab,var(--destructive-text)_72%,var(--muted-foreground))]'
      : 'text-destructive-text'
  }
  return 'text-muted-foreground'
}

const ThinkingMarkdown = lazy(() =>
  import('./MarkdownContent').then((module) => ({ default: module.ThinkingMarkdown })),
)

function ThinkingText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
      <ThinkingMarkdown content={text} streaming={streaming} />
    </Suspense>
  )
}

function ArtifactToolIcon({
  tool,
  className,
  inFlight = false,
}: {
  tool: ToolStep['tool']
  className: string
  inFlight?: boolean
}) {
  const commandToneClass =
    'text-muted-foreground group-data-[tone=active]/node:text-current group-data-[tone=warning]/node:text-current group-data-[tone=danger]/node:text-current'
  if (inFlight) {
    return (
      <LoaderCircle
        data-slot="process-axis-icon"
        className={cn(className, 'motion-safe:animate-spin')}
        aria-hidden="true"
      />
    )
  }
  if (tool === 'run_command') {
    return (
      <ProcessCommandIcon
        data-slot="process-axis-icon"
        className={cn(className, commandToneClass)}
        data-kind="command"
      />
    )
  }
  if (tool === 'mcp_tool') {
    return (
      <ProcessMcpIcon
        data-slot="process-axis-icon"
        className={cn(className, commandToneClass)}
        data-kind="command"
      />
    )
  }
  if (isFileMutationTool(tool)) {
    return <FileActionIcon action={tool} data-slot="process-axis-icon" className={className} />
  }
  return <FileText data-slot="process-axis-icon" className={className} aria-hidden="true" />
}

function compactChipStatusLabel(
  step: ToolStep,
  status: ReturnType<typeof resolveStepStatus>,
  recovering?: Run['status'],
): string | undefined {
  // 成功态静默展示（文件由左轴图标区分动作，命令/工具详情点行进审阅台查看）
  if (step.status === 'completed') return undefined
  if (step.status === 'failed') return '失败'
  if (step.status === 'waiting_approval') return '待审批'
  if (step.status === 'rejected') return '已拒绝'
  if (step.status === 'superseded') return '已取代'
  if (step.status === 'applying' || step.status === 'running') {
    if (recovering) return status.label
    return isFileMutationTool(step.tool) ? '写入中' : '进行中'
  }
  // 中断时若存在副作用未确认警示（warning）保留明确提示，其余收敛为「已中断」
  return status.tone === 'warning' ? status.label : '已中断'
}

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

function ReadToolIcon({ tool }: { tool: ToolStep['tool'] }) {
  const iconClass = 'size-3.5 shrink-0 opacity-75'
  if (tool === 'search_text') return <ProcessReadIcon className={iconClass} />
  if (tool === 'read_file') return <FileText className={iconClass} aria-hidden="true" />
  return <FolderSearch className={iconClass} aria-hidden="true" />
}

function LiveThinkingPeephole({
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
    const hasOverflow = element.scrollHeight > element.clientHeight + 8
    const nearBottom = element.scrollHeight - element.clientHeight - element.scrollTop <= 20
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
      className={cn(
        'process-thinking-stream relative',
        embedded ? 'ms-0 mt-0.5 ps-3' : 'ms-[9px] ps-[19px]',
      )}
      data-embedded={embedded || undefined}
      data-fade-top={scrollState.fadeTop ? 'true' : undefined}
    >
      <div
        ref={scrollRef}
        className="thinking-peephole thinking-markdown thin-scroll overflow-y-auto py-0.5 pe-1 text-sm leading-[1.62] text-muted-foreground wrap-anywhere"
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
        <button
          type="button"
          className="absolute end-2 bottom-7 z-(--z-sticky) inline-flex items-center gap-1 rounded-full border border-primary-text/25 bg-card px-2 py-0.5 text-xs font-medium text-primary-text shadow-sm transition-colors duration-100 hover:bg-accent"
          onClick={resumeFollow}
        >
          <ArrowDown className="size-3 shrink-0" aria-hidden="true" />
          <span>回到最新思考</span>
        </button>
      ) : null}
      {scrollState.hasOverflow || expanded ? (
        <div className="mt-1 flex min-h-5 items-center gap-2">
          <button
            type="button"
            className="-ms-1.5 inline-flex shrink-0 items-center rounded-sm px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
            onClick={() => {
              autoFollowRef.current = true
              onToggleExpand()
            }}
          >
            {expanded ? '收起预览' : '展开全文'}
          </button>
        </div>
      ) : null}
    </div>
  )
}

function ArtifactChip({
  id,
  step,
  status,
  inFlight,
  recovering,
  artifact,
  selected,
  onInspectArtifact,
}: {
  id: string
  step: ToolStep
  status: ReturnType<typeof resolveStepStatus>
  inFlight: boolean
  recovering?: Run['status'] | undefined
  artifact?: SessionArtifact | undefined
  selected: boolean
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const isCommand = step.tool === 'run_command'
  const isMcp = step.tool === 'mcp_tool'
  const stats = artifact?.kind === 'diff' ? artifact.diffStats : undefined
  const diffTruncated = Boolean(
    artifact?.kind === 'diff' ? artifact.diffTruncated : step.diffTruncated,
  )
  const commandLabel = isCommand ? formatCommandChipLabel(step, artifact) : undefined
  const mcpLabel = isMcp && step.mcp ? `${step.mcp.serverName} / ${step.mcp.toolName}` : undefined
  const labelText = commandLabel
    ? commandLabel.label
    : (mcpLabel ?? step.path ?? toolLabels[step.tool])
  const targetTitle = commandLabel ? commandLabel.title : (mcpLabel ?? step.path)
  const compactStatus = compactChipStatusLabel(step, status, recovering)
  const duration = !inFlight ? formatDuration(step.durationMs) : undefined

  return (
    <button
      type="button"
      data-slot="process-artifact-chip"
      className={cn(
        'group -ms-1.5 flex min-h-[26px] w-[calc(100%+6px)] max-w-[calc(100%+6px)] min-w-0 items-center gap-2 overflow-hidden rounded-md border border-transparent py-0.5 ps-[5px] pe-[7px] text-start text-xs text-foreground transition-[background-color,border-color] duration-100 hover:border-border hover:bg-accent max-[600px]:min-h-9',
        status.tone === 'warning' && 'border-warning-border bg-warning-soft',
        selected && 'border-primary-text/25 bg-primary-soft',
      )}
      data-tone={status.tone}
      data-selected={selected || undefined}
      aria-pressed={onInspectArtifact ? selected : undefined}
      onClick={() => onInspectArtifact?.(id)}
    >
      {step.status === 'completed' && isFileMutationTool(step.tool) ? (
        <span className="sr-only">{status.label} </span>
      ) : null}
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {!isCommand && !isMcp && step.path ? (
          <SmartPath
            path={step.path}
            className="max-w-full min-w-0 truncate font-mono text-xs font-medium text-foreground"
          />
        ) : (
          <span
            className="max-w-full min-w-0 truncate font-mono text-xs font-medium text-foreground"
            title={targetTitle}
          >
            {labelText}
          </span>
        )}
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-1.5">
        <DiffStatsBadges stats={stats} truncated={diffTruncated} />
        {compactStatus ? (
          <span
            className={processChipStatusClass(status.tone)}
            role="status"
            data-tone={status.tone}
          >
            {status.tone === 'warning' ? (
              <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
            ) : null}
            {compactStatus}
          </span>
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
  )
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
  const [peepholeExpanded, setPeepholeExpanded] = useState(false)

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
    <div
      data-slot="process-rail"
      className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 last:mb-0"
      data-active={thinkingActive || undefined}
      data-open={open || undefined}
    >
      <button
        type="button"
        data-slot="process-header"
        className={processHeaderClass}
        aria-expanded={open}
        data-active={thinkingActive || undefined}
        onClick={() => setManualOpen(!open)}
      >
        <span
          className={cn(
            'grid size-5 shrink-0 place-items-center',
            thinkingActive ? 'text-primary-text' : 'text-muted-foreground',
          )}
          aria-hidden="true"
        >
          {thinkingActive ? (
            <span className="process-live-ring" />
          ) : (
            <ProcessThinkingIcon className="size-4 shrink-0" />
          )}
        </span>
        <span data-slot="process-header-main" className="flex min-w-0 flex-1 items-baseline gap-2">
          {thinkingActive ? (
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
          )}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {thinkingActive && elapsedLabel ? (
            <span
              data-slot="process-duration"
              className={cn(processDurationClass, 'min-w-[2.6ch] text-end')}
            >
              {elapsedLabel}
            </span>
          ) : null}
          <ChevronRight className={processHeaderChevronClass} aria-hidden="true" />
        </span>
      </button>
      <CollapsibleDisclosure open={open}>
        {thinkingActive ? (
          <LiveThinkingPeephole
            text={entry.text}
            expanded={peepholeExpanded}
            onToggleExpand={() => setPeepholeExpanded((value) => !value)}
          />
        ) : (
          <div className="process-thinking-stream relative ms-[9px] ps-[19px]" data-settled="true">
            <div className={processThinkingBodyClass} role="region" aria-label="思考过程内容">
              <ThinkingText text={entry.text} />
            </div>
          </div>
        )}
      </CollapsibleDisclosure>
    </div>
  )
}

function ReadGroupNode({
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
    <li className={processNodeClass} data-tone={group.tone}>
      <span
        className={cn(processAxisBaseClass, processAxisToneClass(group.tone, true))}
        aria-hidden="true"
      >
        {group.running ? (
          <LoaderCircle className="size-[15px] shrink-0 motion-safe:animate-spin" />
        ) : (
          <ProcessReadIcon className="size-[15px] shrink-0" />
        )}
      </span>
      <div className="min-w-0 text-sm text-muted-foreground">
        <button
          type="button"
          data-slot="process-sub-toggle"
          className={processSubToggleClass}
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className="min-w-0 flex-1 truncate tabular-nums">{group.summary}</span>
          <span className="ms-auto flex shrink-0 items-center gap-1.5">
            {group.failedRows.length ? (
              <span className={processChipStatusClass('danger')} data-tone="danger">
                {group.failedRows.length} 项失败
              </span>
            ) : null}
            {groupDuration ? (
              <span data-slot="process-duration" className={processDurationClass}>
                {groupDuration}
              </span>
            ) : null}
            <ChevronRight className={processSubChevronClass} aria-hidden="true" />
          </span>
        </button>

        <CollapsibleDisclosure open={expanded}>
          <ul
            data-slot="process-read-list"
            className="mt-1 mb-0.5 grid min-w-0 gap-1 rounded-lg border border-border bg-muted px-2.5 py-1.5 text-xs leading-5 text-muted-foreground wrap-anywhere"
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
        </CollapsibleDisclosure>
      </div>
    </li>
  )
}

function WorkflowProcessRail({
  messageId,
  entries,
  steps,
  streaming,
  activeThinking,
  recovering,
  artifactsById,
  selectedArtifactId,
  onInspectArtifact,
}: {
  messageId: string
  entries: readonly ProcessEntry[]
  steps?: readonly ToolStep[] | undefined
  streaming: boolean
  activeThinking?: ThinkingProcessEntry | undefined
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const [expandedThinking, setExpandedThinking] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedReads, setExpandedReads] = useState<ReadonlySet<number>>(() => new Set())
  const [peepholeExpanded, setPeepholeExpanded] = useState(false)

  const open = manualOpen ?? streaming
  const activeThinkingElapsedMs = useElapsedMs(activeThinking?.startedAt, Boolean(activeThinking))
  const totalDurationLabel = formatDuration(
    summarizeWorkflowDurationMs(entries, steps, activeThinkingElapsedMs),
  )

  const nodes = groupProcessTimeline(entries, steps)
  const hasArtifactError = Boolean(
    steps?.some((step) => isArtifactTool(step.tool) && step.status === 'failed'),
  )
  const hasAnyWarning =
    !hasArtifactError && Boolean(steps?.some((step) => step.status === 'interrupted'))
  const receiptText = summarizeProcessReceipt(entries, steps)

  let liveHeader: {
    tone: 'active' | 'warning'
    icon: 'ring' | 'spinner'
    label: string
    meta?: string | undefined
    shimmer?: boolean
  } | null = null

  if (streaming) {
    const stepMetaOf = (step: ToolStep, stepIndex: number): string | undefined =>
      step.tool === 'run_command'
        ? formatCommandChipLabel(step, artifactsById?.get(artifactId(messageId, stepIndex))).label
        : (formatStepTarget(step) ?? toolLabels[step.tool])
    const waitingIndex = steps?.findIndex((step) => step.status === 'waiting_approval') ?? -1
    const activeEntries = (steps ?? [])
      .map((step, stepIndex) => ({ step, stepIndex }))
      .filter(({ step }) => step.status === 'applying' || step.status === 'running')

    if (waitingIndex >= 0) {
      const waitingStep = steps![waitingIndex]!
      liveHeader = {
        tone: 'warning',
        icon: 'ring',
        label: recovering ? '正在重连… 审批已暂停' : '等待审批',
        meta: stepMetaOf(waitingStep, waitingIndex),
      }
    } else if (activeEntries.length === 1) {
      const { step: activeStep, stepIndex } = activeEntries[0]!
      liveHeader = {
        tone: 'active',
        icon: 'spinner',
        label:
          activeStep.tool === 'run_command'
            ? '正在执行命令'
            : activeStep.tool === 'mcp_tool'
              ? '正在调用工具'
              : isArtifactTool(activeStep.tool)
                ? `正在${toolLabels[activeStep.tool]}`
                : '正在查阅工作区',
        meta: stepMetaOf(activeStep, stepIndex),
      }
    } else if (activeEntries.length > 1) {
      const allWorkspaceReads = activeEntries.every(({ step }) => !isArtifactTool(step.tool))
      const previewTargets = activeEntries
        .map(({ step, stepIndex }) => stepMetaOf(step, stepIndex))
        .filter((target): target is string => Boolean(target))
        .slice(0, 2)
        .join('、')
      liveHeader = {
        tone: 'active',
        icon: 'spinner',
        label: allWorkspaceReads
          ? `正在并行查阅 ${activeEntries.length} 处工作区`
          : `正在并行调用 ${activeEntries.length} 项工具`,
        meta: previewTargets || undefined,
      }
    } else if (activeThinking) {
      const activeNode = nodes.find(
        (node) => node.kind === 'thinking' && node.entry.id === activeThinking.id,
      )
      const roundSuffix =
        activeNode?.kind === 'thinking' && activeNode.roundIndex > 1
          ? `（第 ${activeNode.roundIndex} 轮）`
          : ''
      liveHeader = {
        tone: 'active',
        icon: 'ring',
        label: `正在思考${roundSuffix}`,
        meta: extractThinkingHeadline(activeThinking.text, 'latest'),
        shimmer: true,
      }
    } else {
      liveHeader = {
        tone: 'active',
        icon: 'spinner',
        label: '正在处理',
        meta: receiptText || undefined,
      }
    }
  }

  const headerTone =
    liveHeader?.tone ?? (hasArtifactError ? 'danger' : hasAnyWarning ? 'warning' : 'neutral')
  const receiptLabelClass = cn(
    'shrink-0 font-medium tabular-nums',
    headerTone === 'danger'
      ? 'text-destructive-text'
      : headerTone === 'warning'
        ? 'text-warning-text'
        : streaming
          ? 'text-foreground'
          : 'text-muted-foreground group-hover/hdr:text-foreground',
  )

  return (
    <div
      data-slot="process-rail"
      className="mb-2.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 last:mb-0"
      data-active={streaming || undefined}
      data-open={open || undefined}
    >
      <button
        type="button"
        data-slot="process-header"
        className={processHeaderClass}
        aria-expanded={open}
        data-active={streaming || undefined}
        data-tone={headerTone}
        onClick={() => setManualOpen(!open)}
      >
        <span
          className={cn(
            'grid size-5 shrink-0 place-items-center',
            headerTone === 'danger'
              ? 'text-destructive-text'
              : headerTone === 'warning'
                ? 'text-warning'
                : streaming
                  ? 'text-primary-text'
                  : 'text-muted-foreground',
          )}
          aria-hidden="true"
        >
          {liveHeader ? (
            liveHeader.icon === 'spinner' ? (
              <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" />
            ) : (
              <span className="process-live-ring" data-tone={liveHeader.tone} />
            )
          ) : hasArtifactError ? (
            <CircleAlert className="size-4 shrink-0" />
          ) : (
            <ProcessWorkflowIcon className="size-4 shrink-0" />
          )}
        </span>

        <span data-slot="process-header-main" className="flex min-w-0 flex-1 items-baseline gap-2">
          {liveHeader ? (
            <>
              <span className={liveHeader.shimmer ? 'process-live-label' : receiptLabelClass}>
                {liveHeader.label}
              </span>
              {liveHeader.meta ? (
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {liveHeader.meta}
                </span>
              ) : null}
            </>
          ) : receiptText ? (
            <>
              <span className="sr-only">过程 </span>
              <span className={cn(receiptLabelClass, 'min-w-0 shrink truncate')}>
                {receiptText}
              </span>
            </>
          ) : (
            <span className={receiptLabelClass}>过程</span>
          )}
        </span>

        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {totalDurationLabel ? (
            <span
              data-slot="process-duration"
              className={cn(processDurationClass, 'min-w-[2.6ch] text-end')}
            >
              {totalDurationLabel}
            </span>
          ) : null}
          <ChevronRight className={processHeaderChevronClass} aria-hidden="true" />
        </span>
      </button>

      <CollapsibleDisclosure open={open}>
        <ol className="m-0 grid min-w-0 list-none gap-0 py-0.5 ps-0" aria-label="工具步骤">
          {nodes.map((node, nodeIndex) => {
            if (node.kind === 'thinking') {
              const isLive = Boolean(streaming && node.entry.active)
              const isNodeOpen = expandedThinking.has(node.entry.id)
              const duration = formatDuration(node.entry.durationMs)
              const headline = extractThinkingHeadline(node.entry.text, isLive ? 'latest' : 'first')
              return (
                <li
                  key={`thinking-${node.entry.id}`}
                  className={processNodeClass}
                  data-tone={isLive ? 'active' : 'neutral'}
                >
                  <span
                    className={cn(
                      processAxisBaseClass,
                      processAxisToneClass(isLive ? 'active' : 'neutral'),
                    )}
                    aria-hidden="true"
                  >
                    {isLive ? (
                      <span className="process-live-ring" />
                    ) : (
                      <ProcessThinkingIcon className="size-[15px] shrink-0" />
                    )}
                  </span>
                  <div className="min-w-0">
                    {isLive ? (
                      <LiveThinkingPeephole
                        text={node.entry.text}
                        expanded={peepholeExpanded}
                        onToggleExpand={() => setPeepholeExpanded((value) => !value)}
                        embedded
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          data-slot="process-sub-toggle"
                          className={processSubToggleClass}
                          aria-expanded={isNodeOpen}
                          onClick={() =>
                            setExpandedThinking((previous) =>
                              toggleSetValue(previous, node.entry.id),
                            )
                          }
                        >
                          <span className="shrink-0 font-medium text-foreground">思考</span>
                          {headline ? (
                            <span className="min-w-0 truncate text-xs text-muted-foreground">
                              {headline}
                            </span>
                          ) : null}
                          <span className="ms-auto flex shrink-0 items-center gap-1.5">
                            {duration ? (
                              <span data-slot="process-duration" className={processDurationClass}>
                                {duration}
                              </span>
                            ) : null}
                            <ChevronRight className={processSubChevronClass} aria-hidden="true" />
                          </span>
                        </button>
                        <CollapsibleDisclosure open={isNodeOpen}>
                          <div
                            className="process-thinking-stream relative ms-0 mt-0.5 ps-3"
                            data-settled="true"
                            data-embedded="true"
                          >
                            <div className={processThinkingBodyClass}>
                              <ThinkingText text={node.entry.text} />
                            </div>
                          </div>
                        </CollapsibleDisclosure>
                      </>
                    )}
                  </div>
                </li>
              )
            }

            if (node.kind === 'note') {
              return (
                <li key={`note-${node.entry.id}`} className={processNodeClass} data-tone="neutral">
                  <span
                    className={cn(processAxisBaseClass, 'text-muted-foreground')}
                    aria-hidden="true"
                  >
                    <ProcessNoteIcon className="size-[15px] shrink-0 opacity-80" />
                  </span>
                  <div className="min-w-0">
                    <div className="thinking-markdown py-0.5 text-sm leading-[1.58] text-muted-foreground">
                      <ThinkingText text={node.entry.text} />
                    </div>
                  </div>
                </li>
              )
            }

            if (node.kind === 'read-group') {
              return (
                <ReadGroupNode
                  key={`read-${nodeIndex}`}
                  steps={node.steps}
                  recovering={recovering}
                  expanded={expandedReads.has(nodeIndex)}
                  onToggle={() =>
                    setExpandedReads((previous) => toggleSetValue(previous, nodeIndex))
                  }
                />
              )
            }

            const { step, index } = node
            const stepRecovering =
              step.status === 'applying' || step.status === 'running' ? recovering : undefined
            const status = resolveStepStatus(step, stepRecovering)
            const id = artifactId(messageId, index)
            const inFlight =
              (step.status === 'applying' || step.status === 'running') && !stepRecovering

            return (
              <li key={id} className={processNodeClass} data-tone={status.tone}>
                <span
                  className={cn(processAxisBaseClass, processAxisToneClass(status.tone))}
                  aria-hidden="true"
                >
                  <ArtifactToolIcon
                    tool={step.tool}
                    className="size-[15px] shrink-0"
                    inFlight={inFlight}
                  />
                </span>
                <div className="min-w-0">
                  <ArtifactChip
                    id={id}
                    step={step}
                    status={status}
                    inFlight={inFlight}
                    recovering={stepRecovering}
                    artifact={artifactsById?.get(id)}
                    selected={selectedArtifactId === id}
                    onInspectArtifact={onInspectArtifact}
                  />
                </div>
              </li>
            )
          })}
        </ol>
      </CollapsibleDisclosure>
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
  onInspectArtifact,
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
  onInspectArtifact?: ((id: string) => void) | undefined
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

  if (entries.length === 1 && entries[0]!.kind === 'thinking' && !steps?.length) {
    return (
      <SingleThinkingRail
        key={messageId}
        entry={entries[0] as ThinkingProcessEntry}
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
      activeThinking={activeThinkingEntry(messageView)}
      recovering={recovering}
      artifactsById={artifactsById}
      selectedArtifactId={selectedArtifactId}
      onInspectArtifact={onInspectArtifact}
    />
  )
}
