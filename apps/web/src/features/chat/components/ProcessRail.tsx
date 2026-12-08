import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  Clock,
  FileDiff,
  FileText,
  FolderSearch,
  ListTree,
  LoaderCircle,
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
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatDuration,
  formatReadGroupSummary,
  formatStepTarget,
  formatThinkingDuration,
  groupProcessTimeline,
  resolveProcessEntries,
  summarizeProcessReceipt,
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
  label,
  headline,
  elapsed,
  embedded = false,
}: {
  text: string
  expanded: boolean
  onToggleExpand: () => void
  label?: string
  headline?: string | undefined
  elapsed?: string | undefined
  embedded?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const autoFollowRef = useRef(true)

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element || !autoFollowRef.current) return
    element.scrollTop = element.scrollHeight
  }, [text, expanded])

  return (
    <div className="thinking-peephole-wrap" data-embedded={embedded || undefined}>
      <div className="thinking-peephole-bar">
        {label ? (
          <span className="thinking-peephole-meta">
            <span className="thinking-peephole-title">{label}</span>
            {elapsed ? <span className="process-duration">{elapsed}</span> : null}
            {headline ? <span className="process-header-meta">{headline}</span> : null}
          </span>
        ) : null}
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
      <div
        ref={scrollRef}
        className="thinking-peephole thinking-markdown thin-scroll"
        data-expanded={expanded || undefined}
        role="region"
        aria-label="思考过程内容"
        onScroll={(event) => {
          const element = event.currentTarget
          autoFollowRef.current =
            element.scrollHeight - element.clientHeight - element.scrollTop <= 24
        }}
      >
        <ThinkingText text={text} streaming />
      </div>
    </div>
  )
}

function ArtifactChip({
  messageId,
  step,
  index,
  lastOverallIndex,
  recovering,
  artifact,
  selected,
  onInspectArtifact,
}: {
  messageId: string
  step: ToolStep
  index: number
  lastOverallIndex: number
  recovering?: Run['status'] | undefined
  artifact?: SessionArtifact | undefined
  selected: boolean
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const stepRecovering = index === lastOverallIndex ? recovering : undefined
  const status = resolveStepStatus(step, stepRecovering)
  const id = artifactId(messageId, index)
  const isCommand = step.tool === 'run_command'
  const isMcp = step.tool === 'mcp_tool'
  const inFlight = (step.status === 'applying' || step.status === 'running') && !stepRecovering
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
    !inFlight && !stepRecovering && (step.status === 'completed' || step.status === 'failed')
      ? dedupeArtifactSummary(step, status.label)
      : undefined
  const duration = !inFlight ? formatDuration(step.durationMs) : undefined

  return (
    <button
      type="button"
      className="process-artifact-chip"
      data-tone={status.tone}
      data-selected={selected || undefined}
      aria-pressed={onInspectArtifact ? selected : undefined}
      onClick={() => onInspectArtifact?.(id)}
    >
      {inFlight ? (
        <LoaderCircle className="process-icon status-spinner" aria-hidden="true" />
      ) : isCommand ? (
        <Terminal className="process-icon" data-kind="command" aria-hidden="true" />
      ) : isMcp ? (
        <Wrench className="process-icon" data-kind="command" aria-hidden="true" />
      ) : (
        <FileDiff className="process-icon" data-kind="file" aria-hidden="true" />
      )}
      <span className="process-chip-target" title={targetTitle}>
        {labelText}
      </span>
      {stats ? (
        <span
          className="process-chip-stats"
          aria-hidden="true"
          title={diffTruncated ? '补丁预览已截断' : undefined}
        >
          {stats.added > 0 ? (
            <span className="process-stat-add">
              +{stats.added}
              {diffTruncated ? '…' : ''}
            </span>
          ) : null}
          {stats.removed > 0 ? (
            <span className="process-stat-del">
              -{stats.removed}
              {diffTruncated ? '…' : ''}
            </span>
          ) : null}
        </span>
      ) : null}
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
      <ArrowUpRight className="process-chip-open" aria-hidden="true" />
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
        {thinkingActive ? (
          <>
            <span className="loading-dot" aria-hidden="true" />
            <span className="process-live-label">正在思考</span>
            {elapsedLabel ? <span className="process-duration">{elapsedLabel}</span> : null}
            {headline ? <span className="process-header-meta">{headline}</span> : null}
          </>
        ) : (
          <>
            <Clock className="process-icon" aria-hidden="true" />
            <span className="process-receipt-label">{settledLabel}</span>
            {!open && headline ? <span className="process-header-meta">{headline}</span> : null}
          </>
        )}
        <ChevronRight className="process-chevron" aria-hidden="true" />
      </button>
      <CollapsibleDisclosure open={open}>
        {thinkingActive ? (
          <LiveThinkingPeephole
            text={entry.text}
            expanded={peepholeExpanded}
            onToggleExpand={() => setPeepholeExpanded((value) => !value)}
          />
        ) : (
          <div
            className="process-thinking-body thinking-markdown thin-scroll"
            role="region"
            aria-label="思考过程内容"
          >
            <ThinkingText text={entry.text} />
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
  const orderedRows = group.failedRows.length
    ? [...group.failedRows, ...group.rows.filter((row) => !row.failed)]
    : group.rows

  return (
    <li
      className="process-node process-node-read-group"
      data-tone={group.tone}
      data-pulse={group.running ? 'true' : undefined}
    >
      <span className="process-node-dot" aria-hidden="true" />
      <div className="process-read-group">
        <button
          type="button"
          className="process-sub-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <ChevronRight className="process-chevron" aria-hidden="true" />
          {group.running ? (
            <LoaderCircle className="process-icon status-spinner" aria-hidden="true" />
          ) : (
            <Search className="process-icon" aria-hidden="true" />
          )}
          <span className="process-read-summary">{group.summary}</span>
          {group.failedRows.length ? (
            <span className="process-chip-status" data-tone="danger">
              {group.failedRows.length} 项失败
            </span>
          ) : null}
        </button>

        <DisclosureFrame open={expanded} mounted={listMounted}>
          <ul className="process-read-list">
            {orderedRows.map((row, rowIndex) => {
              const statusText = row.summary ?? row.statusLabel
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
                    <code className="process-read-row-primary" title={row.primary}>
                      {row.primary}
                    </code>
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
  const activeThinkingElapsed = formatDuration(
    useElapsedMs(activeThinking?.startedAt, Boolean(activeThinking)),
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
          if (!isArtifactTool(step.tool) || step.status !== 'completed') return []
          const id = artifactId(messageId, index)
          const artifact = artifactsById.get(id)
          return artifact ? [{ id, step, artifact }] : []
        })
      : []
  const maxSettledPills = 3
  const visibleSettled = settledArtifacts.slice(0, maxSettledPills)
  const hiddenSettledCount = Math.max(0, settledArtifacts.length - visibleSettled.length)

  let liveHeader: {
    tone: 'active' | 'warning'
    icon: 'dot' | 'spinner'
    label: string
    elapsed?: string | undefined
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
        icon: 'dot',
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
        icon: 'dot',
        label: `正在思考${roundSuffix}`,
        elapsed: activeThinkingElapsed,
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
      <div className="process-header-row">
        <button
          type="button"
          className="process-header"
          aria-expanded={open}
          data-active={streaming || undefined}
          data-tone={
            liveHeader?.tone ??
            (hasArtifactError ? 'danger' : hasAnyWarning ? 'warning' : 'neutral')
          }
          onClick={() => setManualOpen(!open)}
        >
          {liveHeader ? (
            <>
              {liveHeader.icon === 'spinner' ? (
                <LoaderCircle className="process-icon status-spinner" aria-hidden="true" />
              ) : (
                <span className="process-live-dot" data-tone={liveHeader.tone} aria-hidden="true" />
              )}
              <span className={liveHeader.shimmer ? 'process-live-label' : 'process-receipt-label'}>
                {liveHeader.label}
              </span>
              {liveHeader.elapsed ? (
                <span className="process-duration">{liveHeader.elapsed}</span>
              ) : null}
              {liveHeader.meta ? (
                <span className="process-header-meta">{liveHeader.meta}</span>
              ) : null}
            </>
          ) : (
            <>
              {hasArtifactError ? (
                <CircleAlert className="process-icon process-icon-danger" aria-hidden="true" />
              ) : (
                <ListTree className="process-icon" aria-hidden="true" />
              )}
              {receiptText ? (
                <>
                  <span className="sr-only">过程 </span>
                  <span className="process-receipt-label min-w-0 truncate">{receiptText}</span>
                </>
              ) : (
                <span className="process-receipt-label">过程</span>
              )}
            </>
          )}
          <ChevronRight className="process-chevron" aria-hidden="true" />
        </button>

        {visibleSettled.length > 0 ? (
          <div className="process-settled-pills" aria-label="本轮产物">
            {visibleSettled.map(({ id, step, artifact }) => {
              const isCommand = step.tool === 'run_command'
              const isMcp = step.tool === 'mcp_tool'
              const commandLabel = isCommand ? formatCommandChipLabel(step, artifact) : undefined
              const labelText = commandLabel ? commandLabel.label : artifact.title
              const titleText = commandLabel ? commandLabel.title : artifact.path
              const stats = artifact.kind === 'diff' ? artifact.diffStats : undefined
              const diffTruncated = Boolean(
                artifact.kind === 'diff' ? artifact.diffTruncated : step.diffTruncated,
              )
              const selected = selectedArtifactId === id
              return (
                <button
                  key={id}
                  type="button"
                  className="process-settled-pill"
                  data-selected={selected || undefined}
                  aria-pressed={selected}
                  title={titleText}
                  onClick={() => onInspectArtifact?.(id)}
                >
                  {isCommand ? (
                    <Terminal
                      className="process-settled-pill-icon"
                      data-kind="command"
                      aria-hidden="true"
                    />
                  ) : isMcp ? (
                    <Wrench
                      className="process-settled-pill-icon"
                      data-kind="command"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileDiff
                      className="process-settled-pill-icon"
                      data-kind="file"
                      aria-hidden="true"
                    />
                  )}
                  <span className="process-settled-pill-label">{labelText}</span>
                  {stats ? (
                    <span className="process-chip-stats" aria-hidden="true">
                      {stats.added > 0 ? (
                        <span className="process-stat-add">
                          +{stats.added}
                          {diffTruncated ? '…' : ''}
                        </span>
                      ) : null}
                      {stats.removed > 0 ? (
                        <span className="process-stat-del">
                          -{stats.removed}
                          {diffTruncated ? '…' : ''}
                        </span>
                      ) : null}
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
      </div>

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
                  data-pulse={isLive ? 'true' : undefined}
                >
                  <span className="process-node-dot" aria-hidden="true" />
                  {isLive ? (
                    <LiveThinkingPeephole
                      text={node.entry.text}
                      expanded={peepholeExpanded}
                      onToggleExpand={() => setPeepholeExpanded((value) => !value)}
                      label="实时思考摘录"
                      embedded
                    />
                  ) : (
                    <div className="process-thinking-node">
                      <button
                        type="button"
                        className="process-sub-toggle"
                        aria-expanded={isNodeOpen}
                        onClick={() =>
                          setExpandedThinking((previous) => toggleSetValue(previous, node.entry.id))
                        }
                      >
                        <ChevronRight className="process-chevron" aria-hidden="true" />
                        <span className="process-sub-label">思考</span>
                        {duration ? <span className="process-duration">{duration}</span> : null}
                        {headline ? <span className="process-header-meta">{headline}</span> : null}
                      </button>
                      <CollapsibleDisclosure open={isNodeOpen}>
                        <div className="process-thinking-body thinking-markdown thin-scroll">
                          <ThinkingText text={node.entry.text} />
                        </div>
                      </CollapsibleDisclosure>
                    </div>
                  )}
                </li>
              )
            }

            if (node.kind === 'note') {
              return (
                <li key={`note-${node.entry.id}`} className="process-node" data-tone="neutral">
                  <span className="process-node-dot process-node-dot-subtle" aria-hidden="true" />
                  <div className="process-note thinking-markdown">
                    <ThinkingText text={node.entry.text} />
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
              <li
                key={id}
                className="process-node"
                data-tone={status.tone}
                data-pulse={step.status === 'waiting_approval' || inFlight ? 'true' : undefined}
              >
                <span className="process-node-dot" aria-hidden="true" />
                <ArtifactChip
                  messageId={messageId}
                  step={step}
                  index={index}
                  lastOverallIndex={lastOverallIndex}
                  recovering={recovering}
                  artifact={artifactsById?.get(id)}
                  selected={selectedArtifactId === id}
                  onInspectArtifact={onInspectArtifact}
                />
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
  if (!entries.length) return null

  if (entries.length === 1 && entries[0]!.kind === 'thinking' && !steps?.length) {
    return (
      <SingleThinkingRail
        entry={entries[0] as ThinkingProcessEntry}
        streaming={streaming}
        hasContent={hasContent}
        interrupted={interrupted}
      />
    )
  }

  return (
    <WorkflowProcessRail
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
