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
  if (inFlight) return <LoaderCircle className={`${className} status-spinner`} aria-hidden="true" />
  if (tool === 'run_command') {
    return <ProcessCommandIcon className={className} data-kind="command" />
  }
  if (tool === 'mcp_tool') {
    return <ProcessMcpIcon className={className} data-kind="command" />
  }
  if (isFileMutationTool(tool)) {
    return <FileActionIcon action={tool} className={className} />
  }
  return <FileText className={className} aria-hidden="true" />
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
  if (tool === 'search_text') return <ProcessReadIcon className="process-read-row-icon" />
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
  const compactStatus = compactChipStatusLabel(step, status, recovering)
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
      {step.status === 'completed' && isFileMutationTool(step.tool) ? (
        <span className="sr-only">{status.label} </span>
      ) : null}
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
        {compactStatus ? (
          <span className="process-chip-status" role="status" data-tone={status.tone}>
            {status.tone === 'warning' ? (
              <span className="process-chip-status-dot" aria-hidden="true" />
            ) : null}
            {compactStatus}
          </span>
        ) : null}
        {duration ? (
          <span className="process-duration" aria-hidden="true">
            {duration}
          </span>
        ) : null}
        <span className="process-chip-open" aria-hidden="true">
          <ArrowUpRight className="process-chip-open-icon" />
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
            <ProcessThinkingIcon className="process-icon" />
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
    <li className="process-node process-node-read-group" data-tone={group.tone}>
      <span className="process-node-axis" aria-hidden="true">
        {group.running ? (
          <LoaderCircle className="process-axis-icon status-spinner" />
        ) : (
          <ProcessReadIcon className="process-axis-icon" />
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

        <CollapsibleDisclosure open={expanded}>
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
            <ProcessWorkflowIcon className="process-icon" />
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
                      <ProcessThinkingIcon className="process-axis-icon" />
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
                    <ProcessNoteIcon className="process-axis-icon process-axis-icon-subtle" />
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
