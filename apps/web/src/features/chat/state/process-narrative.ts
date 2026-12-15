import type { MessageAttachment, ProcessEntry, ProcessSteerDelivery, Run } from '@/api'
import {
  artifactId,
  isAcpCommandStep,
  isAcpReadOnlyStep,
  isArtifactTool,
  isFileChangeArtifact,
  isFileMutationTool,
  resolveStepStatus,
  toolLabels,
  type SessionArtifact,
  type StepStatusTone,
  type ToolStep,
} from '@/features/workbench'
import {
  extractThinkingHeadline,
  formatCommandChipLabel,
  formatReadGroupSummary,
  formatStepTarget,
  sumToolStepsDurationMs,
  type NoteProcessEntry,
  type ThinkingProcessEntry,
} from './process'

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
  stepNumber: number
  title: string
  explicitTitle: boolean
  startedAt?: string | undefined
  liveStartedAt?: string | undefined
  durationMs?: number | undefined
  readSteps: Array<{ step: ToolStep; index: number }>
  actions: NarrativeAction[]
  thinkings: ThinkingProcessEntry[]
  activeThinking?: ThinkingProcessEntry | undefined
  activeDraft?: NoteProcessEntry | undefined
  status: 'active' | 'done' | 'waiting_approval' | 'failed' | 'interrupted' | 'superseded'
  unresolvedErrorCount: number
}

export interface SteerAttachmentPreview extends MessageAttachment {
  previewSrc?: string | undefined
}

export interface NarrativeSteerBeat {
  kind: 'steer'
  id: string
  text: string
  createdAt?: string | undefined
  delivery: ProcessSteerDelivery
  attachments?: readonly SteerAttachmentPreview[] | undefined
}

export type NarrativeBeat = NarrativeChapterBeat | NarrativeSteerBeat

export type LiveHistorySegment =
  | { kind: 'beat'; beat: NarrativeBeat }
  | {
      kind: 'bundle'
      id: string
      beats: NarrativeChapterBeat[]
      summary: string
      totalDurationMs?: number | undefined
      errorCount: number
    }

export interface LiveNarrativeWindow {
  historySegments: LiveHistorySegment[]
  activeBeat?: NarrativeBeat | undefined
}

export interface NarrativeProjection {
  beats: NarrativeBeat[]
  chapterCount: number
  steerBeats: NarrativeSteerBeat[]
  hasUnresolvedArtifactFailure: boolean
  unresolvedErrorCount: number
  hasInterruptedStep: boolean
}

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'gu')
const ERROR_LINE_RE =
  /(?:\b(?:FAIL|ERROR|Error|AssertionError|TypeError|ReferenceError|SyntaxError|panic|Traceback|Expected|Received)\b|error TS\d+|[✕✗×]\s+|^\s*at\s+\S+)/u
const BOILERPLATE_NOISE_RE =
  /(?:^\s*ELIFECYCLE\b|^\s*npm\s+ERR!|^\s*ERR_PNPM_|^\s*Command failed with exit code\b|^\s*Process exited with code\b)/iu

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '')
}

export function isErrorLogLine(line: string): boolean {
  return ERROR_LINE_RE.test(line)
}

export function extractCommandTail(
  output: string | undefined,
  options?: { failed?: boolean; maxLines?: number },
): string[] {
  if (!output) return []
  const maxLines = options?.maxLines ?? 5
  const lines = stripAnsi(output)
    .replace(/\r\n/gu, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0 && line.trim() !== '[输出已截断]')

  if (!lines.length) return []

  if (options?.failed) {
    const cleaned = lines.filter((line) => !BOILERPLATE_NOISE_RE.test(line))
    const pool = cleaned.length ? cleaned : lines
    if (pool.length <= maxLines) return pool

    const firstError = pool.findIndex((line) => ERROR_LINE_RE.test(line))
    if (firstError >= 0) {
      const picked = pool.slice(firstError, firstError + maxLines)
      if (picked.length < maxLines) {
        return pool.slice(Math.max(0, pool.length - maxLines))
      }
      return picked
    }
    return pool.slice(-maxLines)
  }

  return lines.length <= maxLines ? lines : lines.slice(-maxLines)
}

function actionSignature(
  step: ToolStep,
  artifact?: SessionArtifact,
): { kind: NarrativeActionKind; key: string } {
  if (isFileChangeArtifact(artifact)) {
    return { kind: 'file', key: `file:${artifact.path}` }
  }
  if (
    step.tool === 'run_command' ||
    artifact?.presentation === 'command' ||
    isAcpCommandStep(step)
  ) {
    const label =
      step.tool === 'acp_tool'
        ? (step.acp?.title ?? artifact?.title ?? 'acp')
        : formatCommandChipLabel(step, artifact).label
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
  chapter: Pick<NarrativeChapterBeat, 'readSteps' | 'actions' | 'thinkings' | 'activeDraft'>,
  recovering?: Run['status'],
): string {
  const latestThinking = chapter.thinkings.at(-1)
  if (latestThinking) {
    const headline = extractThinkingHeadline(
      latestThinking.text,
      latestThinking.active ? 'latest' : 'first',
    )
    if (headline) return headline
  }
  if (chapter.activeDraft && !chapter.actions.length && !chapter.readSteps.length) {
    return '正在输出…'
  }
  if (chapter.actions.length) {
    const waiting = chapter.actions.find((action) => action.step.status === 'waiting_approval')
    if (waiting) {
      const target = formatStepTarget(waiting.step) ?? toolLabels[waiting.step.tool]
      return `等待确认：${toolLabels[waiting.step.tool]} ${target}`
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
      return `修改 ${fileActions.length} 处文件并运行命令`
    }
    if (fileActions.length === 1) {
      const step = fileActions[0]!.step
      return `${toolLabels[step.tool]} ${step.path ?? ''}`.trim()
    }
    if (fileActions.length > 1) {
      return `更新 ${fileActions.length} 处文件`
    }
    if (cmdActions.length === 1) {
      const cmdStep = cmdActions[0]!.step
      const label =
        cmdStep.tool === 'acp_tool'
          ? (cmdStep.acp?.title ?? formatCommandChipLabel(cmdStep).label)
          : formatCommandChipLabel(cmdStep).label
      return `运行 ${label}`
    }
    if (cmdActions.length > 1) {
      return `运行 ${cmdActions.length} 条命令`
    }
    if (mcpActions.length) {
      const firstStep = mcpActions[0]!.step
      const sourceName = firstStep.mcp?.serverName ?? firstStep.acp?.profileName
      return sourceName ? `调用 ${sourceName}` : '调用外部工具'
    }
  }
  if (chapter.readSteps.length) {
    return formatReadGroupSummary(chapter.readSteps, recovering).summary
  }
  return '执行步骤'
}

function resolveChapterStatus(
  chapter: Pick<NarrativeChapterBeat, 'readSteps' | 'actions' | 'activeThinking' | 'activeDraft'>,
  streaming: boolean,
): NarrativeChapterBeat['status'] {
  if (chapter.actions.some((action) => action.step.status === 'waiting_approval')) {
    return 'waiting_approval'
  }
  const hasInFlight =
    Boolean(streaming && (chapter.activeThinking || chapter.activeDraft)) ||
    chapter.actions.some(
      (action) => action.step.status === 'applying' || action.step.status === 'running',
    ) ||
    chapter.readSteps.some(({ step }) => step.status === 'running')
  if (hasInFlight) return 'active'
  const hasUnresolvedFail =
    chapter.actions.some(
      (action) => action.step.status === 'failed' && action.recoveredByStepIndex === undefined,
    ) || chapter.readSteps.some(({ step }) => step.status === 'failed')
  if (hasUnresolvedFail) return 'failed'
  if (
    chapter.actions.some((action) => action.step.status === 'interrupted') ||
    chapter.readSteps.some(({ step }) => step.status === 'interrupted')
  ) {
    return 'interrupted'
  }
  if (
    chapter.actions.length > 0 &&
    chapter.actions.every((action) => action.step.status === 'superseded')
  ) {
    return 'superseded'
  }
  return 'done'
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
      stepNumber: chapterSeq,
      title: seed?.title ?? '',
      explicitTitle: Boolean(seed?.explicitTitle),
      readSteps: [],
      actions: [],
      thinkings: [],
      status: 'done',
      unresolvedErrorCount: 0,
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
      if (entry.active) {
        if (!streaming) continue
        const current = getCurrent()
        if (
          current &&
          !current.explicitTitle &&
          current.readSteps.length === 0 &&
          current.actions.length === 0
        ) {
          current.activeDraft = entry
          if (!current.startedAt && entry.startedAt) current.startedAt = entry.startedAt
        } else {
          flushChapter()
          const chapter = ensureChapter({ id: `note-${entry.id}` })
          chapter.activeDraft = entry
          if (entry.startedAt) chapter.startedAt = entry.startedAt
        }
        continue
      }
      const trimmed = entry.text.trim()
      if (!trimmed) continue
      const current = getCurrent()
      if (
        current &&
        !current.explicitTitle &&
        current.readSteps.length === 0 &&
        current.actions.length === 0
      ) {
        current.title = trimmed
        current.explicitTitle = true
      } else {
        flushChapter()
        ensureChapter({ id: `note-${entry.id}`, title: trimmed, explicitTitle: true })
      }
      continue
    }

    if (entry.kind === 'thinking') {
      const current = getCurrent()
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

    if (isArtifactTool(step.tool) && !isAcpReadOnlyStep(step)) {
      const chapter = ensureChapter()
      const id = artifactId(messageId, entry.stepIndex)
      const artifact = artifactsById?.get(id)
      const kind: NarrativeActionKind = isFileChangeArtifact(artifact)
        ? 'file'
        : step.tool === 'run_command' ||
            artifact?.presentation === 'command' ||
            isAcpCommandStep(step)
          ? 'command'
          : step.tool === 'mcp_tool' || step.tool === 'acp_tool'
            ? 'mcp'
            : 'file'
      const rawOutput =
        step.output ?? (artifact && 'output' in artifact ? artifact.output : undefined)
      const previewLines =
        kind === 'command' && rawOutput
          ? extractCommandTail(rawOutput, { failed: step.status === 'failed', maxLines: 5 })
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
        }
      }
    }
  }

  let hasUnresolvedArtifactFailure = false
  let unresolvedErrorCount = 0
  let hasInterruptedStep = false

  for (const beat of beats) {
    if (beat.kind !== 'chapter') continue
    if (!beat.title) {
      beat.title = deriveChapterTitle(beat, recovering)
    }
    beat.status = resolveChapterStatus(beat, streaming)
    beat.durationMs = chapterDurationMs(beat)

    // Track the earliest start timestamp among currently in-flight items so active round
    // live duration adds only active elapsed time on top of settled step durations.
    let earliestLiveMs = Number.POSITIVE_INFINITY
    let earliestLiveAt: string | undefined
    const considerLive = (ts: string | undefined) => {
      if (!ts) return
      const parsed = Date.parse(ts)
      if (Number.isFinite(parsed) && parsed < earliestLiveMs) {
        earliestLiveMs = parsed
        earliestLiveAt = ts
      }
    }
    if (streaming && beat.activeThinking?.startedAt) {
      considerLive(beat.activeThinking.startedAt)
    }
    if (streaming && beat.activeDraft?.startedAt) {
      considerLive(beat.activeDraft.startedAt)
    }
    for (const { step } of beat.readSteps) {
      if (step.status === 'running') considerLive(step.startedAt)
    }
    for (const action of beat.actions) {
      if (action.step.status === 'running' || action.step.status === 'applying') {
        considerLive(action.step.startedAt)
      }
    }
    beat.liveStartedAt = earliestLiveAt

    let chapterErrors = 0
    for (const action of beat.actions) {
      if (action.step.status === 'failed' && action.recoveredByStepIndex === undefined) {
        hasUnresolvedArtifactFailure = true
        chapterErrors += 1
      }
      if (action.step.status === 'interrupted') hasInterruptedStep = true
    }
    for (const { step } of beat.readSteps) {
      if (step.status === 'failed') chapterErrors += 1
      if (step.status === 'interrupted') hasInterruptedStep = true
    }
    beat.unresolvedErrorCount = chapterErrors
    unresolvedErrorCount += chapterErrors
  }

  const steerBeats = beats.filter((beat): beat is NarrativeSteerBeat => beat.kind === 'steer')

  return {
    beats,
    chapterCount: chapterSeq,
    steerBeats,
    hasUnresolvedArtifactFailure,
    unresolvedErrorCount,
    hasInterruptedStep,
  }
}

function summarizeBundle(beats: readonly NarrativeChapterBeat[]): {
  summary: string
  totalDurationMs?: number | undefined
  errorCount: number
} {
  let durationSum = 0
  let hasDuration = false
  let errorCount = 0
  for (const beat of beats) {
    errorCount += beat.unresolvedErrorCount
    if (beat.durationMs !== undefined && Number.isFinite(beat.durationMs)) {
      durationSum += beat.durationMs
      hasDuration = true
    }
  }
  return {
    summary: `更早的 ${beats.length} 个步骤`,
    ...(hasDuration ? { totalDurationMs: durationSum } : {}),
    errorCount,
  }
}

/**
 * Steer-anchored sliding history window for Live mode:
 * - Never swallows a `steer` beat inside a bundle.
 * - Keeps the active focus beat (waiting_approval > active > last beat) out of history.
 * - In each contiguous chapter run between steer anchors, folds early beats into a clickable
 *   `更早的 N 个步骤` row when > 3 beats exist, keeping the 2 most recent completed beats visible.
 */
export function sliceLiveNarrativeWindow(beats: readonly NarrativeBeat[]): LiveNarrativeWindow {
  if (!beats.length) return { historySegments: [] }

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

  if (activeIndex < beats.length - 1) {
    for (const trailing of beats.slice(activeIndex + 1)) {
      historySegments.push({ kind: 'beat', beat: trailing })
    }
  }

  return { historySegments, activeBeat }
}

export interface ActionPresentation {
  badge?: { label: string; tone: StepStatusTone } | undefined
  recovered: boolean
}

export function resolveActionPresentation(
  action: NarrativeAction,
  recovering?: Run['status'],
): ActionPresentation {
  const { step } = action
  const stepRecovering =
    step.status === 'applying' || step.status === 'running' ? recovering : undefined
  const base = resolveStepStatus(step, stepRecovering)

  if (step.status === 'superseded') {
    return { badge: { label: '已取代', tone: 'neutral' }, recovered: false }
  }
  if (step.status === 'failed' && action.recoveredByStepIndex !== undefined) {
    return { badge: { label: '已自愈', tone: 'neutral' }, recovered: true }
  }

  let badge: { label: string; tone: StepStatusTone } | undefined
  if (step.status === 'failed') {
    badge = { label: step.summary || '失败', tone: 'danger' }
  } else if (step.status === 'waiting_approval') {
    badge = { label: '待确认', tone: 'warning' }
  } else if (step.status === 'rejected') {
    badge = { label: '已拒绝', tone: 'neutral' }
  } else if (step.status === 'interrupted') {
    badge = { label: base.tone === 'warning' ? base.label : '已中止', tone: base.tone }
  } else if ((step.status === 'applying' || step.status === 'running') && stepRecovering) {
    badge = { label: base.label, tone: 'warning' }
  }

  return { badge, recovered: false }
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

export function isSingleDraftOnly(
  entries: readonly ProcessEntry[],
  steps?: readonly ToolStep[],
): NoteProcessEntry | undefined {
  if (entries.length === 1 && entries[0]!.kind === 'note' && entries[0]!.active && !steps?.length) {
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
    if (artifact?.presentation === 'command' || isAcpCommandStep(step)) {
      const cmdLabel = step.acp?.title ?? artifact?.title ?? toolLabels[step.tool]
      return { label: cmdLabel, title: cmdLabel, isFilePath: false }
    }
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
