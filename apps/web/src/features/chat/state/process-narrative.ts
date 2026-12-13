import type { ProcessEntry, ProcessSteerDelivery, Run } from '@/api'
import {
  artifactId,
  isArtifactTool,
  isFileChangeArtifact,
  isFileMutationTool,
  resolveStepStatus,
  toolLabels,
  type SessionArtifact,
  type StepStatusTone,
  type ToolStep,
} from './artifacts'
import {
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatReadGroupSummary,
  formatStepTarget,
  sumToolStepsDurationMs,
  type ThinkingProcessEntry,
} from './process'

export type NarrativeFilter = 'all' | 'steers' | 'files' | 'commands' | 'recovery'

export type NarrativeActionKind = 'file' | 'command' | 'mcp'

export interface NarrativeAction {
  kind: NarrativeActionKind
  step: ToolStep
  stepIndex: number
  artifactId: string
  recoveredByStepIndex?: number | undefined
  recoversStepIndex?: number | undefined
  outputPreviewLines?: string[] | undefined
}

export interface NarrativeChapterBeat {
  kind: 'chapter'
  id: string
  title: string
  explicitTitle: boolean
  startedAt?: string | undefined
  durationMs?: number | undefined
  readSteps: Array<{ step: ToolStep; index: number }>
  actions: NarrativeAction[]
  thinkings: ThinkingProcessEntry[]
  activeThinking?: ThinkingProcessEntry | undefined
  status: 'active' | 'done' | 'waiting_approval' | 'failed' | 'interrupted' | 'superseded'
  tone: StepStatusTone
}

export interface NarrativeSteerBeat {
  kind: 'steer'
  id: string
  text: string
  createdAt?: string | undefined
  delivery: ProcessSteerDelivery
}

export type NarrativeBeat = NarrativeChapterBeat | NarrativeSteerBeat

export type LiveHistorySegment =
  | { kind: 'beat'; beat: NarrativeBeat }
  | {
      kind: 'bundle'
      id: string
      beats: NarrativeChapterBeat[]
      summary: string
      actionCount: number
      readCount: number
    }

export interface LiveNarrativeWindow {
  historySegments: LiveHistorySegment[]
  activeBeat?: NarrativeBeat | undefined
}

export interface NarrativeFilterCounts {
  all: number
  steers: number
  files: number
  commands: number
  recovery: number
}

export interface NarrativeProjection {
  beats: NarrativeBeat[]
  steerBeats: NarrativeSteerBeat[]
  hasUnresolvedArtifactFailure: boolean
  hasInterruptedStep: boolean
  hasRecoveredFailure: boolean
  supersededCount: number
  filterCounts: NarrativeFilterCounts
  shouldShowFilterBar: boolean
}

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'gu')
const ERROR_LINE_RE =
  /(?:\b(?:FAIL|ERROR|Error|AssertionError|TypeError|ReferenceError|SyntaxError|panic|Traceback|Expected|Received)\b|error TS\d+|[✕✗×]\s+)/u

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '')
}

export function extractCommandTail(
  output: string | undefined,
  options?: { failed?: boolean; maxLines?: number },
): string[] {
  if (!output) return []
  const maxLines = options?.maxLines ?? 3
  const lines = stripAnsi(output)
    .replace(/\r\n/gu, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0 && line.trim() !== '[输出已截断]')

  if (!lines.length) return []
  if (lines.length <= maxLines) return lines

  if (options?.failed) {
    const errorIndices: number[] = []
    lines.forEach((line, index) => {
      if (ERROR_LINE_RE.test(line)) errorIndices.push(index)
    })
    if (errorIndices.length) {
      const start = Math.max(0, errorIndices[0]!)
      const picked = lines.slice(start, start + maxLines)
      if (picked.length < maxLines) {
        const extraStart = Math.max(0, lines.length - maxLines)
        return lines.slice(extraStart)
      }
      return picked
    }
  }

  return lines.slice(-maxLines)
}

function actionSignature(
  step: ToolStep,
  artifact?: SessionArtifact,
): { kind: NarrativeActionKind; key: string } {
  if (isFileChangeArtifact(artifact)) {
    return { kind: 'file', key: `file:${artifact.path}` }
  }
  if (step.tool === 'run_command') {
    const label = formatCommandChipLabel(step, artifact).label
    return { kind: 'command', key: `cmd:${step.path ?? '.'}\0${label}` }
  }
  if (step.tool === 'mcp_tool' || step.tool === 'acp_tool') {
    const label =
      step.tool === 'acp_tool'
        ? step.acp
          ? `${step.acp.profileId}\0${step.acp.toolName}\0${step.acp.title}`
          : (step.path ?? 'acp')
        : step.mcp
          ? `${step.mcp.serverName}\0${step.mcp.toolName}`
          : (step.path ?? 'mcp')
    return { kind: 'mcp', key: `${step.tool}:${label}` }
  }
  return { kind: 'file', key: `file:${step.path ?? '.'}` }
}

function deriveChapterTitle(
  chapter: Pick<NarrativeChapterBeat, 'readSteps' | 'actions' | 'thinkings'>,
  recovering?: Run['status'],
): string {
  if (chapter.actions.length) {
    const waiting = chapter.actions.find((action) => action.step.status === 'waiting_approval')
    if (waiting) {
      const target = formatStepTarget(waiting.step) ?? toolLabels[waiting.step.tool]
      return `等待审批：${toolLabels[waiting.step.tool]} ${target}`
    }
    const applying = chapter.actions.find(
      (action) => action.step.status === 'applying' || action.step.status === 'running',
    )
    if (applying) {
      const target = formatStepTarget(applying.step)
      return target
        ? `正在${toolLabels[applying.step.tool]} ${target}`
        : `正在${toolLabels[applying.step.tool]}`
    }
    const fileActions = chapter.actions.filter((action) => action.kind === 'file')
    const cmdActions = chapter.actions.filter((action) => action.kind === 'command')
    const mcpActions = chapter.actions.filter((action) => action.kind === 'mcp')
    if (fileActions.length && cmdActions.length) {
      return `修改 ${fileActions.length} 处文件并运行验证`
    }
    if (fileActions.length === 1) {
      const step = fileActions[0]!.step
      return `${toolLabels[step.tool]} ${step.path ?? ''}`.trim()
    }
    if (fileActions.length > 1) {
      return `更新 ${fileActions.length} 处文件`
    }
    if (cmdActions.length === 1) {
      return `执行命令验证`
    }
    if (cmdActions.length > 1) {
      return `执行 ${cmdActions.length} 条命令`
    }
    if (mcpActions.length) {
      const firstStep = mcpActions[0]!.step
      const sourceName = firstStep.mcp?.serverName ?? firstStep.acp?.profileName
      return sourceName ? `调用 ${sourceName}` : `调用外部工具`
    }
  }
  if (chapter.readSteps.length) {
    return formatReadGroupSummary(chapter.readSteps, recovering).summary
  }
  const latestThinking = chapter.thinkings.at(-1)
  if (latestThinking) {
    return (
      extractThinkingHeadline(latestThinking.text, latestThinking.active ? 'latest' : 'first') ??
      '分析思路'
    )
  }
  return '执行步骤'
}

function resolveChapterStatusAndTone(
  chapter: Pick<NarrativeChapterBeat, 'readSteps' | 'actions' | 'activeThinking'>,
  streaming: boolean,
): { status: NarrativeChapterBeat['status']; tone: StepStatusTone } {
  if (chapter.actions.some((action) => action.step.status === 'waiting_approval')) {
    return { status: 'waiting_approval', tone: 'warning' }
  }
  const hasInFlight =
    Boolean(streaming && chapter.activeThinking) ||
    chapter.actions.some(
      (action) => action.step.status === 'applying' || action.step.status === 'running',
    ) ||
    chapter.readSteps.some(({ step }) => step.status === 'running')
  if (hasInFlight) {
    return { status: 'active', tone: 'active' }
  }
  const hasUnresolvedFail = chapter.actions.some(
    (action) => action.step.status === 'failed' && action.recoveredByStepIndex === undefined,
  )
  if (hasUnresolvedFail) {
    return { status: 'failed', tone: 'danger' }
  }
  if (
    chapter.actions.some((action) => action.step.status === 'interrupted') ||
    chapter.readSteps.some(({ step }) => step.status === 'interrupted')
  ) {
    return { status: 'interrupted', tone: 'warning' }
  }
  if (
    chapter.actions.length > 0 &&
    chapter.actions.every((action) => action.step.status === 'superseded')
  ) {
    return { status: 'superseded', tone: 'neutral' }
  }
  return { status: 'done', tone: 'neutral' }
}

function chapterDurationMs(chapter: NarrativeChapterBeat): number | undefined {
  const steps = [
    ...chapter.readSteps.map(({ step }) => step),
    ...chapter.actions.map((action) => action.step),
  ]
  const stepsDuration = sumToolStepsDurationMs(steps)
  let thinkingDuration = 0
  let hasThinkingDuration = false
  for (const thinking of chapter.thinkings) {
    if (thinking.durationMs !== undefined && Number.isFinite(thinking.durationMs)) {
      thinkingDuration += Math.max(0, thinking.durationMs)
      hasThinkingDuration = true
    }
  }
  if (stepsDuration === undefined && !hasThinkingDuration) return undefined
  return (stepsDuration ?? 0) + thinkingDuration
}

export function buildNarrativeProjection({
  messageId,
  entries,
  steps,
  streaming,
  recovering,
  artifactsById,
}: {
  messageId: string
  entries: readonly ProcessEntry[]
  steps?: readonly ToolStep[] | undefined
  streaming: boolean
  recovering?: Run['status'] | undefined
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
}): NarrativeProjection {
  const beats: NarrativeBeat[] = []
  let activeChapter: NarrativeChapterBeat | null = null
  let chapterSeq = 0

  const getCurrent = (): NarrativeChapterBeat | null => activeChapter
  const ensureChapter = (seed?: { id?: string; title?: string; explicitTitle?: boolean }) => {
    if (activeChapter) return activeChapter
    chapterSeq += 1
    activeChapter = {
      kind: 'chapter',
      id: seed?.id ?? `ch-${chapterSeq}`,
      title: seed?.title ?? '',
      explicitTitle: Boolean(seed?.explicitTitle),
      readSteps: [],
      actions: [],
      thinkings: [],
      status: 'done',
      tone: 'neutral',
    }
    beats.push(activeChapter)
    return activeChapter
  }

  const flushChapter = () => {
    activeChapter = null
  }

  for (const entry of entries) {
    if (entry.kind === 'steer') {
      flushChapter()
      beats.push({
        kind: 'steer',
        id: entry.id,
        text: entry.text,
        ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
        delivery: entry.delivery ?? 'immediate',
      })
      continue
    }

    if (entry.kind === 'note') {
      const current = getCurrent()
      // If current chapter only holds preceding thinking (no reads/actions yet), attach this note as its explicit heading.
      if (
        current &&
        !current.explicitTitle &&
        current.readSteps.length === 0 &&
        current.actions.length === 0
      ) {
        current.title = entry.text.trim()
        current.explicitTitle = true
      } else {
        flushChapter()
        ensureChapter({ id: `note-${entry.id}`, title: entry.text.trim(), explicitTitle: true })
      }
      continue
    }

    if (entry.kind === 'thinking') {
      const current = getCurrent()
      // Thinking after completed actions starts a fresh beat so chronological causality stays clear.
      if (current && (current.actions.length > 0 || current.readSteps.length > 0)) {
        flushChapter()
      }
      const chapter = ensureChapter()
      chapter.thinkings.push(entry)
      if (!chapter.startedAt && entry.startedAt) chapter.startedAt = entry.startedAt
      if (entry.active && streaming) chapter.activeThinking = entry
      continue
    }

    const step = steps?.[entry.stepIndex]
    if (!step) continue

    if (isArtifactTool(step.tool)) {
      const chapter = ensureChapter()
      const id = artifactId(messageId, entry.stepIndex)
      const artifact = artifactsById?.get(id)
      const kind: NarrativeActionKind = isFileChangeArtifact(artifact)
        ? 'file'
        : step.tool === 'run_command'
          ? 'command'
          : step.tool === 'mcp_tool' || step.tool === 'acp_tool'
            ? 'mcp'
            : 'file'
      const rawOutput = step.output ?? (artifact?.kind === 'command' ? artifact.output : undefined)
      const shouldShowTail =
        kind === 'command' &&
        Boolean(rawOutput) &&
        (step.status === 'failed' || step.status === 'applying' || step.status === 'running')
      const previewLines = shouldShowTail
        ? extractCommandTail(rawOutput, { failed: step.status === 'failed', maxLines: 3 })
        : undefined
      chapter.actions.push({
        kind,
        step,
        stepIndex: entry.stepIndex,
        artifactId: id,
        ...(previewLines?.length ? { outputPreviewLines: previewLines } : {}),
      })
      if (!chapter.startedAt && step.startedAt) chapter.startedAt = step.startedAt
      continue
    }

    // Read-only tool: if the current chapter already executed consequential actions, start a new chapter.
    const current = getCurrent()
    if (current && current.actions.length > 0) {
      flushChapter()
    }
    const chapter = ensureChapter()
    chapter.readSteps.push({ step, index: entry.stepIndex })
    if (!chapter.startedAt && step.startedAt) chapter.startedAt = step.startedAt
  }

  // Pair causal failures with subsequent successful retries of the same target.
  const latestFailedByKey = new Map<string, NarrativeAction>()
  let hasRecoveredFailure = false
  for (const beat of beats) {
    if (beat.kind !== 'chapter') continue
    for (const action of beat.actions) {
      const { key } = actionSignature(action.step, artifactsById?.get(action.artifactId))
      if (action.step.status === 'failed') {
        latestFailedByKey.set(key, action)
      } else if (action.step.status === 'completed') {
        const failedAction = latestFailedByKey.get(key)
        if (failedAction) {
          failedAction.recoveredByStepIndex = action.stepIndex
          action.recoversStepIndex = failedAction.stepIndex
          latestFailedByKey.delete(key)
          hasRecoveredFailure = true
        }
      }
    }
  }

  let hasUnresolvedArtifactFailure = false
  let hasInterruptedStep = false
  let supersededCount = 0

  for (const beat of beats) {
    if (beat.kind !== 'chapter') continue
    if (!beat.title) {
      beat.title = deriveChapterTitle(beat, recovering)
    }
    const resolved = resolveChapterStatusAndTone(beat, streaming)
    beat.status = resolved.status
    beat.tone = resolved.tone
    beat.durationMs = chapterDurationMs(beat)

    for (const action of beat.actions) {
      if (action.step.status === 'failed' && action.recoveredByStepIndex === undefined) {
        hasUnresolvedArtifactFailure = true
      }
      if (action.step.status === 'interrupted') hasInterruptedStep = true
      if (action.step.status === 'superseded') supersededCount += 1
    }
    for (const { step } of beat.readSteps) {
      if (step.status === 'interrupted') hasInterruptedStep = true
    }
  }

  const steerBeats = beats.filter((beat): beat is NarrativeSteerBeat => beat.kind === 'steer')
  const filterCounts = computeNarrativeFilterCounts(beats)

  return {
    beats,
    steerBeats,
    hasUnresolvedArtifactFailure,
    hasInterruptedStep,
    hasRecoveredFailure,
    supersededCount,
    filterCounts,
    shouldShowFilterBar: beats.length > 5,
  }
}

export function matchesNarrativeFilter(beat: NarrativeBeat, filter: NarrativeFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'steers') {
    if (beat.kind === 'steer') return true
    return beat.actions.some((action) => action.step.status === 'superseded')
  }
  if (beat.kind !== 'chapter') return false
  if (filter === 'files') {
    return beat.actions.some((action) => action.kind === 'file')
  }
  if (filter === 'commands') {
    return beat.actions.some((action) => action.kind === 'command' || action.kind === 'mcp')
  }
  return beat.actions.some(
    (action) =>
      action.step.status === 'failed' ||
      action.step.status === 'superseded' ||
      action.step.status === 'interrupted' ||
      action.recoversStepIndex !== undefined ||
      action.recoveredByStepIndex !== undefined,
  )
}

export function computeNarrativeFilterCounts(
  beats: readonly NarrativeBeat[],
): NarrativeFilterCounts {
  return {
    all: beats.length,
    steers: beats.filter((beat) => matchesNarrativeFilter(beat, 'steers')).length,
    files: beats.filter((beat) => matchesNarrativeFilter(beat, 'files')).length,
    commands: beats.filter((beat) => matchesNarrativeFilter(beat, 'commands')).length,
    recovery: beats.filter((beat) => matchesNarrativeFilter(beat, 'recovery')).length,
  }
}

function summarizeBundle(beats: readonly NarrativeChapterBeat[]): {
  summary: string
  actionCount: number
  readCount: number
} {
  let fileCount = 0
  let cmdCount = 0
  let mcpCount = 0
  let readCount = 0
  for (const beat of beats) {
    readCount += beat.readSteps.length
    for (const action of beat.actions) {
      if (action.kind === 'file') fileCount += 1
      else if (action.kind === 'command') cmdCount += 1
      else mcpCount += 1
    }
  }
  const parts: string[] = []
  if (readCount > 0) parts.push(`查阅 ${readCount} 处`)
  if (fileCount > 0) parts.push(`修改 ${fileCount} 处文件`)
  if (cmdCount > 0) parts.push(`执行 ${cmdCount} 条命令`)
  if (mcpCount > 0) parts.push(`调用 ${mcpCount} 次工具`)
  const detail = parts.length ? `（${parts.join(' · ')}）` : ''
  return {
    summary: `已折叠 ${beats.length} 项早期步骤${detail}`,
    actionCount: fileCount + cmdCount + mcpCount,
    readCount,
  }
}

/**
 * Steer-anchored sliding history window for Live mode:
 * - Never swallows a `steer` beat inside a bundle.
 * - Keeps the active focus beat (last beat, or the beat awaiting approval / actively running) out of history.
 * - In each contiguous chapter run between steer anchors, folds early beats into a clickable bundle when > 3 beats exist, keeping the 2 most recent completed beats visible.
 */
export function sliceLiveNarrativeWindow(beats: readonly NarrativeBeat[]): LiveNarrativeWindow {
  if (!beats.length) return { historySegments: [] }

  // Find active focus: waiting_approval > active > last beat.
  let activeIndex = beats.length - 1
  for (let index = beats.length - 1; index >= 0; index--) {
    const beat = beats[index]!
    if (beat.kind === 'chapter' && beat.status === 'waiting_approval') {
      activeIndex = index
      break
    }
  }
  const activeCandidate = beats[activeIndex]
  if (activeCandidate?.kind !== 'chapter' || activeCandidate.status !== 'waiting_approval') {
    for (let index = beats.length - 1; index >= 0; index--) {
      const beat = beats[index]!
      if (beat.kind === 'chapter' && beat.status === 'active') {
        activeIndex = index
        break
      }
    }
  }

  const historyBeats = beats.slice(0, activeIndex)
  const activeBeat = beats[activeIndex]
  const historySegments: LiveHistorySegment[] = []

  let run: NarrativeChapterBeat[] = []
  let bundleSeq = 0

  const flushRun = (keepTail: number) => {
    if (!run.length) return
    if (run.length > 3) {
      const foldCount = Math.max(2, run.length - keepTail)
      const folded = run.slice(0, foldCount)
      const kept = run.slice(foldCount)
      bundleSeq += 1
      const info = summarizeBundle(folded)
      historySegments.push({
        kind: 'bundle',
        id: `bundle-${bundleSeq}-${folded[0]!.id}`,
        beats: folded,
        ...info,
      })
      for (const beat of kept) {
        historySegments.push({ kind: 'beat', beat })
      }
    } else {
      for (const beat of run) {
        historySegments.push({ kind: 'beat', beat })
      }
    }
    run = []
  }

  for (const beat of historyBeats) {
    if (beat.kind === 'steer') {
      flushRun(1)
      historySegments.push({ kind: 'beat', beat })
    } else {
      run.push(beat)
    }
  }
  flushRun(2)

  // If activeBeat wasn't the last item (rare: e.g. waiting approval followed by another beat), keep tail beats visible after it.
  if (activeIndex < beats.length - 1) {
    for (const trailing of beats.slice(activeIndex + 1)) {
      historySegments.push({ kind: 'beat', beat: trailing })
    }
  }

  return { historySegments, activeBeat }
}

export interface ActionPresentation {
  tone: StepStatusTone
  badge?: { label: string; tone: StepStatusTone } | undefined
  recovered: boolean
  recoveryPass: boolean
}

export function resolveActionPresentation(
  action: NarrativeAction,
  recovering?: Run['status'],
): ActionPresentation {
  const { step } = action
  const stepRecovering =
    step.status === 'applying' || step.status === 'running' ? recovering : undefined
  const base = resolveStepStatus(step, stepRecovering)
  const recovered = step.status === 'failed' && action.recoveredByStepIndex !== undefined
  const recoveryPass = action.recoversStepIndex !== undefined && step.status === 'completed'

  if (step.status === 'superseded') {
    return {
      tone: 'neutral',
      badge: { label: '已按插话取代（未写入）', tone: 'neutral' },
      recovered: false,
      recoveryPass: false,
    }
  }
  if (recovered) {
    return {
      tone: 'neutral',
      badge: { label: '已自愈', tone: 'neutral' },
      recovered: true,
      recoveryPass: false,
    }
  }
  if (recoveryPass) {
    return {
      tone: base.tone,
      badge: { label: '重试通过', tone: 'success' },
      recovered: false,
      recoveryPass: true,
    }
  }

  let badge: { label: string; tone: StepStatusTone } | undefined
  if (step.status === 'failed') badge = { label: '失败', tone: 'danger' }
  else if (step.status === 'waiting_approval') badge = { label: '待审批', tone: 'warning' }
  else if (step.status === 'rejected') badge = { label: '已拒绝', tone: 'neutral' }
  else if (step.status === 'applying' || step.status === 'running') {
    badge = {
      label: stepRecovering
        ? base.label
        : isFileMutationTool(step.tool)
          ? '写入中'
          : step.tool === 'run_command'
            ? '执行中'
            : '进行中',
      tone: stepRecovering ? 'warning' : 'active',
    }
  } else if (step.status === 'interrupted') {
    badge = { label: base.tone === 'warning' ? base.label : '已中断', tone: base.tone }
  }

  return { tone: base.tone, badge, recovered: false, recoveryPass: false }
}

export function isSingleThinkingOnly(
  entries: readonly ProcessEntry[],
  steps?: readonly ToolStep[],
): ThinkingProcessEntry | undefined {
  if (entries.length === 1 && entries[0]!.kind === 'thinking' && !steps?.length) {
    return entries[0]
  }
  return undefined
}

export function formatActionLabel(
  action: NarrativeAction,
  artifact?: SessionArtifact,
): { label: string; title: string; isFilePath: boolean } {
  const { step } = action
  if (isFileChangeArtifact(artifact)) {
    return { label: artifact.path, title: artifact.path, isFilePath: true }
  }
  if (step.tool === 'run_command') {
    const formatted = formatCommandChipLabel(step, artifact)
    return { ...formatted, isFilePath: false }
  }
  if (step.tool === 'mcp_tool') {
    const mcpLabel = step.mcp
      ? `${step.mcp.serverName} / ${step.mcp.toolName}`
      : toolLabels[step.tool]
    return { label: mcpLabel, title: mcpLabel, isFilePath: false }
  }
  if (step.tool === 'acp_tool') {
    const acpLabel = step.acp
      ? `${step.acp.profileName} / ${step.acp.title}`
      : toolLabels[step.tool]
    return { label: acpLabel, title: acpLabel, isFilePath: false }
  }
  if (isFileMutationTool(step.tool) && step.path) {
    return { label: step.path, title: step.path, isFilePath: true }
  }
  const fallback = step.path ?? toolLabels[step.tool]
  return { label: fallback, title: fallback, isFilePath: false }
}
