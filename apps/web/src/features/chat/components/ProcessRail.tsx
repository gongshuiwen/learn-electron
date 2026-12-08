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
  CircleAlert,
  FileDiff,
  FileText,
  FolderSearch,
  Lightbulb,
  ListTree,
  LoaderCircle,
  MessageSquare,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react'
import type { ProcessEntry, Run } from '@/api'
import {
  artifactId,
  isArtifactTool,
  resolveStepStatus,
  toolLabels,
  type SessionArtifact,
  type ToolStep,
} from '../state/artifacts'
import {
  activeThinkingEntry,
  dedupeArtifactSummary,
  extractCommandTailLines,
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatDuration,
  formatReadGroupSummary,
  formatStepTarget,
  formatThinkingDuration,
  groupProcessTimeline,
  resolveProcessEntries,
  splitDisplayPath,
  summarizeProcessReceipt,
  summarizeWorkflowDurationMs,
  type ThinkingProcessEntry,
} from '../state/process'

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

function SmartPath({ path, className }: { path: string; className?: string }) {
  const { dir, sep, file } = splitDisplayPath(path)
  return (
    <span
      className={className ? `process-smart-path ${className}` : 'process-smart-path'}
      title={path}
    >
      {dir ? (
        <>
          <span className="sr-only">{path}</span>
          <span className="process-smart-path-dir" aria-hidden="true">
            {dir}
          </span>
          <span className="process-smart-path-sep" aria-hidden="true">
            {sep}
          </span>
        </>
      ) : null}
      <span className="process-smart-path-file" aria-hidden={dir ? true : undefined}>
        {file}
      </span>
    </span>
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
  if (inFlight) return <LoaderCircle className={`${className} status-spinner`} aria-hidden="true" />
  if (tool === 'run_command') {
    return <Terminal className={className} data-kind="command" aria-hidden="true" />
  }
  if (tool === 'mcp_tool') {
    return <Wrench className={className} data-kind="command" aria-hidden="true" />
  }
  return <FileDiff className={className} data-kind="file" aria-hidden="true" />
}

function DiffStatsBadges({
  stats,
  truncated = false,
}: {
  stats: { added: number; removed: number } | undefined
  truncated?: boolean
}) {
  if (!stats) return null
  return (
    <span
      className="process-chip-stats"
      aria-hidden="true"
      title={truncated ? '补丁预览已截断' : undefined}
    >
      {stats.added > 0 ? (
        <span className="process-stat-add">
          +{stats.added}
          {truncated ? '…' : ''}
        </span>
      ) : null}
      {stats.removed > 0 ? (
        <span className="process-stat-del">
          -{stats.removed}
          {truncated ? '…' : ''}
        </span>
      ) : null}
    </span>
  )
}

function toggleSetValue<T>(previous: ReadonlySet<T>, key: T): ReadonlySet<T> {
  const next = new Set(previous)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

function useDisclosureMounted(open: boolean): boolean {
  const [state, setState] = useState({ open, closing: false })

  if (state.open !== open) {
    setState({ open, closing: !open })
  }

  useEffect(() => {
    if (!state.closing) return
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(
      () => {
        setState((current) => (current.closing ? { ...current, closing: false } : current))
      },
      reducedMotion ? 0 : 210,
    )
    return () => window.clearTimeout(timer)
  }, [state.closing])

  return open || state.closing
}

function DisclosureFrame({
  open,
  mounted,
  children,
}: {
  open: boolean
  mounted: boolean
  children: ReactNode
}) {
  if (!mounted) return null
  return (
    <div
      className="process-disclosure"
      data-open={open}
      aria-hidden={!open || undefined}
      inert={!open}
    >
      <div className="process-disclosure-inner">{children}</div>
    </div>
  )
}

function CollapsibleDisclosure({ open, children }: { open: boolean; children: ReactNode }) {
  const mounted = useDisclosureMounted(open)
  return (
    <DisclosureFrame open={open} mounted={mounted}>
      {children}
    </DisclosureFrame>
  )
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
  if (tool === 'search_text') return <Search className="process-read-row-icon" aria-hidden="true" />
  if (tool === 'read_file') return <FileText className="process-read-row-icon" aria-hidden="true" />
  return <FolderSearch className="process-read-row-icon" aria-hidden="true" />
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
      className="process-thinking-stream"
      data-embedded={embedded || undefined}
      data-fade-top={scrollState.fadeTop ? 'true' : undefined}
    >
      <div
        ref={scrollRef}
        className="thinking-peephole thinking-markdown thin-scroll"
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
        <button type="button" className="thinking-follow-pill" onClick={resumeFollow}>
          <ArrowDown className="size-3 shrink-0" aria-hidden="true" />
          <span>回到最新思考</span>
        </button>
      ) : null}
      {scrollState.hasOverflow || expanded ? (
        <div className="thinking-peephole-actions">
          <button
            type="button"
            className="thinking-peephole-toggle"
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
  const summary =
    !inFlight && !recovering && (step.status === 'completed' || step.status === 'failed')
      ? dedupeArtifactSummary(step, status.label)
      : undefined
  const duration = !inFlight ? formatDuration(step.durationMs) : undefined
  const rawOutput = artifact?.kind === 'command' ? (artifact.output ?? step.output) : step.output
  const tailLines =
    isCommand && (step.status === 'failed' || inFlight) ? extractCommandTailLines(rawOutput, 3) : []
  const tailLineNodes = tailLines.map((line, lineIndex) => (
    <span key={lineIndex} className="process-cmd-tail-line">
      {line}
    </span>
  ))

  return (
    <div className="process-artifact-stack">
      <button
        type="button"
        className="process-artifact-chip"
        data-tone={status.tone}
        data-selected={selected || undefined}
        aria-pressed={onInspectArtifact ? selected : undefined}
        onClick={() => onInspectArtifact?.(id)}
      >
        <span className="process-chip-main">
          {!isCommand && !isMcp && step.path ? (
            <SmartPath path={step.path} className="process-chip-target" />
          ) : (
            <span className="process-chip-target" title={targetTitle}>
              {labelText}
            </span>
          )}
        </span>
        <span className="process-chip-trailing">
          <DiffStatsBadges stats={stats} truncated={diffTruncated} />
          <span className="process-chip-status" role="status" data-tone={status.tone}>
            {status.tone === 'warning' ? (
              <span className="process-chip-status-dot" aria-hidden="true" />
            ) : null}
            {status.label}
            {summary ? ` · ${summary}` : ''}
          </span>
          {duration ? (
            <span className="process-duration" aria-hidden="true">
              {duration}
            </span>
          ) : null}
          <span className="process-chip-open" aria-hidden="true">
            <span className="process-chip-open-label">审阅</span>
            <ArrowUpRight className="process-chip-open-icon" />
          </span>
        </span>
      </button>

      {tailLines.length > 0 ? (
        onInspectArtifact ? (
          <button
            type="button"
            className="process-cmd-tail"
            data-tone={status.tone}
            aria-label={`查看 ${labelText} 完整命令输出`}
            title="点击在审阅台查看完整输出"
            onClick={() => onInspectArtifact(id)}
          >
            {tailLineNodes}
          </button>
        ) : (
          <div className="process-cmd-tail" data-tone={status.tone}>
            {tailLineNodes}
          </div>
        )
      ) : null}
    </div>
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
      className="process-rail process-rail-thinking"
      data-active={thinkingActive || undefined}
      data-open={open || undefined}
    >
      <button
        type="button"
        className="process-header"
        aria-expanded={open}
        data-active={thinkingActive || undefined}
        onClick={() => setManualOpen(!open)}
      >
        <span className="process-state-slot" aria-hidden="true">
          {thinkingActive ? (
            <span className="process-live-ring" />
          ) : (
            <Lightbulb className="process-icon" />
          )}
        </span>
        <span className="process-header-main">
          {thinkingActive ? (
            <>
              <span className="process-live-label">正在思考</span>
              {headline ? <span className="process-header-meta">{headline}</span> : null}
            </>
          ) : (
            <>
              <span className="process-receipt-label">{settledLabel}</span>
              {!open && headline ? <span className="process-header-meta">{headline}</span> : null}
            </>
          )}
        </span>
        <span className="process-header-trailing">
          {thinkingActive && elapsedLabel ? (
            <span className="process-duration process-header-duration">{elapsedLabel}</span>
          ) : null}
          <ChevronRight className="process-chevron" aria-hidden="true" />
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
          <div className="process-thinking-stream" data-settled="true">
            <div
              className="process-thinking-body thinking-markdown thin-scroll"
              role="region"
              aria-label="思考过程内容"
            >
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
  lastOverallIndex,
  recovering,
  expanded,
  onToggle,
}: {
  steps: readonly { step: ToolStep; index: number }[]
  lastOverallIndex: number
  recovering?: Run['status'] | undefined
  expanded: boolean
  onToggle: () => void
}) {
  const group = formatReadGroupSummary(steps, lastOverallIndex, recovering)
  const listMounted = useDisclosureMounted(expanded)
  const groupDuration = !group.running ? formatDuration(group.totalDurationMs) : undefined
  const orderedRows = group.failedRows.length
    ? [...group.failedRows, ...group.rows.filter((row) => !row.failed)]
    : group.rows

  return (
    <li className="process-node process-node-read-group" data-tone={group.tone}>
      <span className="process-node-axis" aria-hidden="true">
        {group.running ? (
          <LoaderCircle className="process-axis-icon status-spinner" />
        ) : (
          <Search className="process-axis-icon" />
        )}
      </span>
      <div className="process-node-body process-read-group">
        <button
          type="button"
          className="process-sub-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className="process-read-summary">{group.summary}</span>
          <span className="process-header-trailing">
            {group.failedRows.length ? (
              <span className="process-chip-status" data-tone="danger">
                {group.failedRows.length} 项失败
              </span>
            ) : null}
            {groupDuration ? <span className="process-duration">{groupDuration}</span> : null}
            <ChevronRight className="process-chevron" aria-hidden="true" />
          </span>
        </button>

        <DisclosureFrame open={expanded} mounted={listMounted}>
          <ul className="process-read-list">
            {orderedRows.map((row, rowIndex) => {
              const statusText = row.summary ?? row.statusLabel
              const isFilePath = row.tool === 'read_file' || row.tool === 'list_files'
              return (
                <li
                  key={row.index}
                  className="process-read-row"
                  data-tone={row.tone}
                  data-section-start={
                    group.failedRows.length > 0 && rowIndex === group.failedRows.length
                      ? 'true'
                      : undefined
                  }
                >
                  <span className="process-read-row-main">
                    <ReadToolIcon tool={row.tool} />
                    <span className="process-read-row-verb">{row.verb}</span>
                    {isFilePath ? (
                      <SmartPath path={row.primary} className="process-read-row-primary" />
                    ) : (
                      <code className="process-read-row-primary" title={row.primary}>
                        {row.primary}
                      </code>
                    )}
                    {row.detail ? (
                      <span className="process-read-row-detail">{row.detail}</span>
                    ) : null}
                  </span>
                  <span className="process-read-row-meta">
                    <span className="process-read-row-status" title={statusText}>
                      {statusText}
                    </span>
                    {row.duration ? <span className="process-duration">{row.duration}</span> : null}
                  </span>
                </li>
              )
            })}
          </ul>
        </DisclosureFrame>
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
  const lastOverallIndex = (steps?.length ?? 0) - 1
  const hasArtifactError = Boolean(
    steps?.some((step) => isArtifactTool(step.tool) && step.status === 'failed'),
  )
  const hasAnyWarning =
    !hasArtifactError && Boolean(steps?.some((step) => step.status === 'interrupted'))
  const receiptText = summarizeProcessReceipt(entries, steps)
  const settledArtifacts =
    !streaming && !open && onInspectArtifact && artifactsById && steps?.length
      ? steps.flatMap((step, index) => {
          if (
            !isArtifactTool(step.tool) ||
            (step.status !== 'completed' &&
              step.status !== 'failed' &&
              step.status !== 'waiting_approval')
          ) {
            return []
          }
          const id = artifactId(messageId, index)
          const artifact = artifactsById.get(id)
          return artifact ? [{ id, step, artifact, index }] : []
        })
      : []
  const maxSettledPills = 4
  const visibleSettled = settledArtifacts.slice(0, maxSettledPills)
  const hiddenSettledCount = Math.max(0, settledArtifacts.length - visibleSettled.length)

  let liveHeader: {
    tone: 'active' | 'warning'
    icon: 'ring' | 'spinner'
    label: string
    meta?: string | undefined
    shimmer?: boolean
  } | null = null

  if (streaming) {
    const latestStep = steps?.at(-1)
    const stepMeta =
      latestStep?.tool === 'run_command'
        ? formatCommandChipLabel(
            latestStep,
            artifactsById?.get(artifactId(messageId, lastOverallIndex)),
          ).label
        : latestStep
          ? (formatStepTarget(latestStep) ?? toolLabels[latestStep.tool])
          : undefined
    if (latestStep?.status === 'waiting_approval') {
      liveHeader = {
        tone: 'warning',
        icon: 'ring',
        label: recovering ? '正在重连… 审批已暂停' : '等待审批',
        meta: stepMeta,
      }
    } else if (
      latestStep &&
      (latestStep.status === 'applying' || latestStep.status === 'running')
    ) {
      liveHeader = {
        tone: 'active',
        icon: 'spinner',
        label:
          latestStep.tool === 'run_command'
            ? '正在执行命令'
            : latestStep.tool === 'mcp_tool'
              ? '正在调用工具'
              : isArtifactTool(latestStep.tool)
                ? `正在${toolLabels[latestStep.tool]}`
                : '正在查阅工作区',
        meta: stepMeta,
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

  return (
    <div
      className="process-rail"
      data-active={streaming || undefined}
      data-open={open || undefined}
    >
      <button
        type="button"
        className="process-header"
        aria-expanded={open}
        data-active={streaming || undefined}
        data-tone={
          liveHeader?.tone ?? (hasArtifactError ? 'danger' : hasAnyWarning ? 'warning' : 'neutral')
        }
        onClick={() => setManualOpen(!open)}
      >
        <span className="process-state-slot" aria-hidden="true">
          {liveHeader ? (
            liveHeader.icon === 'spinner' ? (
              <LoaderCircle className="process-icon status-spinner" />
            ) : (
              <span className="process-live-ring" data-tone={liveHeader.tone} />
            )
          ) : hasArtifactError ? (
            <CircleAlert className="process-icon" />
          ) : (
            <ListTree className="process-icon" />
          )}
        </span>

        <span className="process-header-main">
          {liveHeader ? (
            <>
              <span className={liveHeader.shimmer ? 'process-live-label' : 'process-receipt-label'}>
                {liveHeader.label}
              </span>
              {liveHeader.meta ? (
                <span className="process-header-meta">{liveHeader.meta}</span>
              ) : null}
            </>
          ) : receiptText ? (
            <>
              <span className="sr-only">过程 </span>
              <span className="process-receipt-label min-w-0 truncate">{receiptText}</span>
            </>
          ) : (
            <span className="process-receipt-label">过程</span>
          )}
        </span>

        <span className="process-header-trailing">
          {totalDurationLabel ? (
            <span className="process-duration process-header-duration">{totalDurationLabel}</span>
          ) : null}
          <ChevronRight className="process-chevron" aria-hidden="true" />
        </span>
      </button>

      {visibleSettled.length > 0 ? (
        <div className="process-settled-strip" aria-label="本轮产物">
          {visibleSettled.map(({ id, step, artifact, index }) => {
            const commandLabel =
              step.tool === 'run_command' ? formatCommandChipLabel(step, artifact) : undefined
            const labelText = commandLabel ? commandLabel.label : artifact.title
            const titleText = commandLabel ? commandLabel.title : artifact.path
            const stats = artifact.kind === 'diff' ? artifact.diffStats : undefined
            const diffTruncated = Boolean(
              artifact.kind === 'diff' ? artifact.diffTruncated : step.diffTruncated,
            )
            const status = resolveStepStatus(
              step,
              index === lastOverallIndex ? recovering : undefined,
            )
            const selected = selectedArtifactId === id
            const showStatusTag = step.status === 'failed' || step.status === 'waiting_approval'
            return (
              <button
                key={id}
                type="button"
                className="process-settled-pill"
                data-tone={status.tone}
                data-selected={selected || undefined}
                aria-pressed={selected}
                title={titleText}
                onClick={() => onInspectArtifact?.(id)}
              >
                <ArtifactToolIcon tool={step.tool} className="process-settled-pill-icon" />
                <span className="process-settled-pill-label">{labelText}</span>
                <DiffStatsBadges stats={stats} truncated={diffTruncated} />
                {showStatusTag ? (
                  <span className="process-chip-status" data-tone={status.tone}>
                    {step.status === 'failed' ? '失败' : '待审批'}
                  </span>
                ) : null}
                <ArrowUpRight className="process-settled-pill-open" aria-hidden="true" />
              </button>
            )
          })}
          {hiddenSettledCount > 0 ? (
            <button
              type="button"
              className="process-settled-more"
              aria-label={`展开其余 ${hiddenSettledCount} 项产物`}
              onClick={() => setManualOpen(true)}
            >
              +{hiddenSettledCount}
            </button>
          ) : null}
        </div>
      ) : null}

      <CollapsibleDisclosure open={open}>
        <ol className="process-timeline" aria-label="工具步骤">
          {nodes.map((node, nodeIndex) => {
            if (node.kind === 'thinking') {
              const isLive = Boolean(streaming && node.entry.active)
              const isNodeOpen = expandedThinking.has(node.entry.id)
              const duration = formatDuration(node.entry.durationMs)
              const headline = extractThinkingHeadline(node.entry.text, isLive ? 'latest' : 'first')
              return (
                <li
                  key={`thinking-${node.entry.id}`}
                  className="process-node"
                  data-tone={isLive ? 'active' : 'neutral'}
                >
                  <span className="process-node-axis" aria-hidden="true">
                    {isLive ? (
                      <span className="process-live-ring" />
                    ) : (
                      <Lightbulb className="process-axis-icon" />
                    )}
                  </span>
                  <div className="process-node-body">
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
                          className="process-sub-toggle"
                          aria-expanded={isNodeOpen}
                          onClick={() =>
                            setExpandedThinking((previous) =>
                              toggleSetValue(previous, node.entry.id),
                            )
                          }
                        >
                          <span className="process-sub-label">思考</span>
                          {headline ? (
                            <span className="process-header-meta">{headline}</span>
                          ) : null}
                          <span className="process-header-trailing">
                            {duration ? <span className="process-duration">{duration}</span> : null}
                            <ChevronRight className="process-chevron" aria-hidden="true" />
                          </span>
                        </button>
                        <CollapsibleDisclosure open={isNodeOpen}>
                          <div
                            className="process-thinking-stream"
                            data-settled="true"
                            data-embedded="true"
                          >
                            <div className="process-thinking-body thinking-markdown thin-scroll">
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
                <li key={`note-${node.entry.id}`} className="process-node" data-tone="neutral">
                  <span className="process-node-axis" aria-hidden="true">
                    <MessageSquare className="process-axis-icon process-axis-icon-subtle" />
                  </span>
                  <div className="process-node-body">
                    <div className="process-note thinking-markdown">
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
                  lastOverallIndex={lastOverallIndex}
                  recovering={recovering}
                  expanded={expandedReads.has(nodeIndex)}
                  onToggle={() =>
                    setExpandedReads((previous) => toggleSetValue(previous, nodeIndex))
                  }
                />
              )
            }

            const { step, index } = node
            const stepRecovering = index === lastOverallIndex ? recovering : undefined
            const status = resolveStepStatus(step, stepRecovering)
            const id = artifactId(messageId, index)
            const inFlight =
              (step.status === 'applying' || step.status === 'running') && !stepRecovering

            return (
              <li key={id} className="process-node" data-tone={status.tone}>
                <span className="process-node-axis" aria-hidden="true">
                  <ArtifactToolIcon
                    tool={step.tool}
                    className="process-axis-icon"
                    inFlight={inFlight}
                  />
                </span>
                <div className="process-node-body">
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
      <div className="process-rail process-rail-thinking" data-active="true">
        <div className="process-header process-header-static" data-active="true" role="status">
          <span className="process-state-slot" aria-hidden="true">
            <span className="process-live-ring" />
          </span>
          <span className="process-header-main">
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
