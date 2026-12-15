import type { Message, ProcessEntry, Run } from '@/api'
import { pathBaseName, splitDisplayPath } from '@/lib'
import {
  formatCommandChipLabel,
  formatCommandSummary,
  formatDuration,
  formatThinkingDuration,
  resolveStepStatus,
  toolLabels,
  type StepStatusTone,
  type ToolStep,
} from '@/features/workbench'

export {
  formatCommandChipLabel,
  formatCommandSummary,
  formatDuration,
  formatThinkingDuration,
  splitDisplayPath,
}

export type ThinkingProcessEntry = Extract<ProcessEntry, { kind: 'thinking' }>
export type NoteProcessEntry = Extract<ProcessEntry, { kind: 'note' }>
export type ToolProcessEntry = Extract<ProcessEntry, { kind: 'tool' }>

export type ReadStepRow = {
  index: number
  tool: ToolStep['tool']
  verb: string
  primary: string
  detail?: string
  statusLabel: string
  summary?: string
  duration?: string
  tone: StepStatusTone
  failed: boolean
  interrupted: boolean
}

function baseName(value: string): string {
  return pathBaseName(value)
}

function sumDurationMs(values: Iterable<number | undefined>): number | undefined {
  let total = 0
  let hasAny = false
  for (const value of values) {
    if (value !== undefined && Number.isFinite(value)) {
      total += Math.max(0, value)
      hasAny = true
    }
  }
  return hasAny ? total : undefined
}

export function sumToolStepsDurationMs(
  steps: readonly ToolStep[] | undefined,
  liveNowMs?: number,
): number | undefined {
  const intervals: Array<[number, number]> = []
  let fallbackSum = 0
  let hasAny = false

  for (const step of steps ?? []) {
    const start = step.startedAt ? Date.parse(step.startedAt) : Number.NaN
    if (step.durationMs !== undefined && Number.isFinite(step.durationMs)) {
      const duration = Math.max(0, step.durationMs)
      hasAny = true
      if (Number.isFinite(start)) {
        intervals.push([start, start + duration])
      } else {
        fallbackSum += duration
      }
      continue
    }
    if (
      liveNowMs !== undefined &&
      Number.isFinite(start) &&
      (step.status === 'running' || step.status === 'applying')
    ) {
      hasAny = true
      intervals.push([start, Math.max(start, liveNowMs)])
    }
  }

  if (!hasAny) return undefined
  if (!intervals.length) return fallbackSum

  intervals.sort((left, right) => left[0] - right[0])
  let merged = 0
  let [currentStart, currentEnd] = intervals[0]!
  for (let index = 1; index < intervals.length; index++) {
    const [start, end] = intervals[index]!
    if (start <= currentEnd) {
      if (end > currentEnd) currentEnd = end
    } else {
      merged += currentEnd - currentStart
      currentStart = start
      currentEnd = end
    }
  }
  merged += currentEnd - currentStart
  return merged + fallbackSum
}

export function summarizeWorkflowDurationMs(
  entries: readonly ProcessEntry[],
  steps: readonly ToolStep[] | undefined,
  activeThinkingElapsedMs?: number,
  liveNowMs?: number,
  activeDraftElapsedMs?: number,
): number | undefined {
  const durations: Array<number | undefined> = []
  for (const entry of entries) {
    if (entry.kind === 'thinking') {
      durations.push(
        entry.active && activeThinkingElapsedMs !== undefined
          ? activeThinkingElapsedMs
          : entry.durationMs,
      )
      continue
    }
    if (entry.kind === 'note' && entry.active && activeDraftElapsedMs !== undefined) {
      durations.push(activeDraftElapsedMs)
    }
  }
  durations.push(sumToolStepsDurationMs(steps, liveNowMs))
  return sumDurationMs(durations)
}

export function formatStepDuration(
  durationMs: number | undefined,
  options?: { live?: boolean },
): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return undefined
  if (options?.live) {
    const totalSeconds = Math.floor(durationMs / 1000)
    if (totalSeconds < 60) return `${totalSeconds}s`
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  }
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`
  if (durationMs < 10_000) {
    const tenths = (durationMs / 1000).toFixed(1)
    return `${tenths.endsWith('.0') ? tenths.slice(0, -2) : tenths}s`
  }
  const totalSeconds = Math.round(durationMs / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`
}

export function formatStepTarget(step: ToolStep): string | undefined {
  if (step.tool === 'mcp_tool' && step.mcp) return `${step.mcp.serverName} · ${step.mcp.toolName}`
  if (step.tool === 'acp_tool' && step.acp) return `${step.acp.profileName} · ${step.acp.title}`
  if (step.tool === 'search_text' && step.input?.query) return `"${step.input.query}"`
  if (step.tool === 'find_files' && step.input?.pattern) return step.input.pattern
  return step.path
}

function cleanHeadline(raw: string): string {
  const cleaned = raw
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)/u, '')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/`([^`]+)`/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim()
  return cleaned.length > 64 ? `${cleaned.slice(0, 63)}…` : cleaned
}

const thinkingFillerPrefix =
  /^(?:(?:好的|明白|收到|嗯|让我先|让我们先|我先来|我先|先看下|先看看|先来|来看看)[，,。：:…\s]*)+/u
const thinkingGenericFiller =
  /^(?:看下|看看|检查一下|排查一下|分析一下|梳理一下)?(?:这个问题|用户的问题|当前问题|代码|上下文)?[。…!！?？]*$/u

function isSubstantiveThinkingLine(line: string): boolean {
  const stripped = cleanHeadline(line).replace(thinkingFillerPrefix, '').trim()
  if (stripped.length < 6) return false
  return !thinkingGenericFiller.test(stripped)
}

export function extractThinkingHeadline(
  text: string,
  mode: 'latest' | 'first' = 'latest',
): string | undefined {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
  if (!lines.length) return undefined

  const headingPattern = /^(?:#{1,6}\s+\S.*|\*\*[^*\n]{2,80}\*\*)$/u
  const headings = lines.filter((line) => headingPattern.test(line))
  if (headings.length) {
    return cleanHeadline(mode === 'latest' ? headings.at(-1)! : headings[0]!)
  }
  const substantive = lines.filter(isSubstantiveThinkingLine)
  const pool = substantive.length ? substantive : lines
  return cleanHeadline(mode === 'latest' ? pool.at(-1)! : pool[0]!)
}

export function resolveProcessEntries(
  message: Pick<Message, 'thinking' | 'toolSteps' | 'process' | 'status' | 'content'>,
): ProcessEntry[] {
  const stepCount = message.toolSteps?.length ?? 0
  if (message.process?.length) {
    return message.process.filter(
      (entry) =>
        (entry.kind !== 'tool' || (entry.stepIndex >= 0 && entry.stepIndex < stepCount)) &&
        (message.status === 'streaming' || entry.kind !== 'note' || !entry.active),
    )
  }
  const entries: ProcessEntry[] = []
  if (message.thinking) {
    const active = message.status === 'streaming' && !message.content && stepCount === 0
    entries.push({
      kind: 'thinking',
      id: 'legacy-thinking',
      text: message.thinking,
      ...(active ? { active: true } : {}),
    })
  }
  for (let stepIndex = 0; stepIndex < stepCount; stepIndex++) {
    entries.push({ kind: 'tool', stepIndex })
  }
  return entries
}

export function settleActiveThinkingEntries(
  entries: readonly ProcessEntry[],
  nowMs = Date.now(),
): ProcessEntry[] {
  let changed = false
  const next = entries.map((entry) => {
    if (entry.kind !== 'thinking' || !entry.active) return entry
    changed = true
    const { active: _active, ...rest } = entry
    if (rest.durationMs === undefined && rest.startedAt) {
      const started = Date.parse(rest.startedAt)
      if (Number.isFinite(started)) {
        return { ...rest, durationMs: Math.max(0, Math.round(nowMs - started)) }
      }
    }
    return rest
  })
  return changed ? next : [...entries]
}

export function activeThinkingEntry(
  message: Pick<Message, 'thinking' | 'toolSteps' | 'process' | 'status' | 'content'> | undefined,
): ThinkingProcessEntry | undefined {
  if (!message || message.status !== 'streaming') return undefined
  const entries = resolveProcessEntries(message)
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]!
    if (entry.kind === 'thinking' && entry.active) return entry
  }
  return undefined
}

export function activeDraftEntry(
  message: Pick<Message, 'thinking' | 'toolSteps' | 'process' | 'status' | 'content'> | undefined,
): NoteProcessEntry | undefined {
  if (!message || message.status !== 'streaming') return undefined
  const entries = resolveProcessEntries(message)
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]!
    if (entry.kind === 'note' && entry.active) return entry
  }
  return undefined
}

export function stripActiveDraftNotes(entries: readonly ProcessEntry[]): ProcessEntry[] {
  return entries.some((entry) => entry.kind === 'note' && entry.active)
    ? entries.filter((entry) => !(entry.kind === 'note' && entry.active))
    : [...entries]
}

const readStepVerbs: Partial<Record<ToolStep['tool'], string>> = {
  list_files: '目录',
  find_files: '查找',
  search_text: '搜索',
  read_file: '读取',
}

export function formatReadStepRow(
  step: ToolStep,
  index: number,
  recovering?: Run['status'],
): ReadStepRow {
  const status = resolveStepStatus(step, recovering)
  const acpKind = step.tool === 'acp_tool' ? step.acp?.kind?.toLowerCase() : undefined
  const verb =
    step.tool === 'acp_tool'
      ? acpKind === 'search'
        ? '搜索'
        : '读取'
      : (readStepVerbs[step.tool] ?? toolLabels[step.tool])
  const path = step.path ?? '.'
  const acpReadTarget =
    step.tool === 'acp_tool'
      ? (step.acp?.locations?.[0] ??
        step.path ??
        step.acp?.title.replace(/^File\s+/iu, '').trim() ??
        step.acp?.toolName)
      : undefined
  const primary = acpReadTarget ?? formatStepTarget(step) ?? path
  let detail: string | undefined

  if (step.tool === 'search_text' && step.input?.query) {
    const parts = [
      path !== '.' ? path : '',
      step.input.include ? `(${step.input.include})` : '',
      step.input.regex ? '正则' : '',
    ].filter(Boolean)
    if (parts.length) detail = parts.join(' ')
  } else if (step.tool === 'find_files' && step.input?.pattern && path !== '.') {
    detail = path
  } else if (step.tool === 'read_file' && step.input?.startLine !== undefined) {
    const start = step.input.startLine
    const end = step.input.lineCount ? start + step.input.lineCount - 1 : undefined
    detail = end && end >= start ? `L${start}–${end}` : `L${start}`
  }

  const duration = formatStepDuration(step.durationMs)
  return {
    index,
    tool: step.tool,
    verb,
    primary,
    ...(detail ? { detail } : {}),
    statusLabel: status.label,
    ...(step.summary ? { summary: step.summary } : {}),
    ...(duration ? { duration } : {}),
    tone: status.tone,
    failed: step.status === 'failed',
    interrupted: step.status === 'interrupted',
  }
}

export function formatReadGroupSummary(
  items: readonly { step: ToolStep; index: number }[],
  recovering?: Run['status'],
): {
  summary: string
  tone: StepStatusTone
  running: boolean
  totalDurationMs?: number
  failedRows: ReadStepRow[]
  rows: ReadStepRow[]
} {
  const rows = items.map(({ step, index }) =>
    formatReadStepRow(step, index, step.status === 'running' ? recovering : undefined),
  )
  const runningRows = items
    .map((item, position) => ({ step: item.step, row: rows[position]! }))
    .filter(({ step }) => step.status === 'running')
  const running = runningRows.length > 0
  const failedRows = rows.filter((row) => row.failed)
  const hasInterrupted = rows.some((row) => row.interrupted)
  const totalDurationMs = sumToolStepsDurationMs(items.map(({ step }) => step))
  const tone: StepStatusTone = running
    ? 'active'
    : failedRows.length
      ? 'danger'
      : hasInterrupted
        ? 'warning'
        : 'neutral'

  let summary: string
  if (running) {
    if (runningRows.length === 1) {
      const activeRow = runningRows[0]!.row
      summary = `正在${activeRow.verb} ${activeRow.primary}…`
    } else {
      const settledCount = items.length - runningRows.length
      summary = `正在并行查阅 ${runningRows.length} 处（${settledCount}/${items.length}）…`
    }
  } else if (rows.length === 1) {
    const onlyRow = rows[0]!
    summary = `${onlyRow.verb} ${onlyRow.primary}${onlyRow.detail ? ` ${onlyRow.detail}` : ''}`
  } else {
    const searchRow = rows.find((row) => row.tool === 'search_text' && row.primary.startsWith('"'))
    const readCount = rows.filter(
      (row) => row.tool === 'read_file' || (row.tool === 'acp_tool' && row.verb === '读取'),
    ).length
    const highlights: string[] = []
    if (searchRow) highlights.push(`搜索 ${searchRow.primary}`)
    if (readCount > 0) highlights.push(`读 ${readCount} 个文件`)
    if (!highlights.length) {
      const names = [...new Set(items.map(({ step }) => baseName(step.path ?? '.')))]
        .filter((name) => name !== '.')
        .slice(0, 2)
      if (names.length) highlights.push(names.join('、'))
    }
    summary = `查阅了 ${rows.length} 处${highlights.length ? `（${highlights.join(' · ')}）` : ''}`
  }

  return {
    summary,
    tone,
    running,
    ...(totalDurationMs !== undefined ? { totalDurationMs } : {}),
    failedRows,
    rows,
  }
}
