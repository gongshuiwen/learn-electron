import type { Message, ProcessEntry, ProcessNoteEntry, Run } from '@/api'
import {
  fileApprovalLabels,
  isArtifactTool,
  isFileMutationTool,
  resolveStepStatus,
  toolLabels,
  type SessionArtifact,
  type StepStatusTone,
  type ToolStep,
} from './artifacts'

export type ThinkingProcessEntry = Extract<ProcessEntry, { kind: 'thinking' }>
export type ToolProcessEntry = Extract<ProcessEntry, { kind: 'tool' }>

export type TimelineNode =
  | { kind: 'thinking'; entry: ThinkingProcessEntry; roundIndex: number }
  | { kind: 'note'; entry: ProcessNoteEntry }
  | { kind: 'read-group'; steps: Array<{ step: ToolStep; index: number }> }
  | { kind: 'artifact'; step: ToolStep; index: number }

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
  const parts = value.split(/[/\\]/u).filter(Boolean)
  return parts.at(-1) ?? value
}

export function splitDisplayPath(value: string): { dir: string; sep: string; file: string } {
  const trimmed = value.length > 1 ? value.replace(/[/\\]+$/u, '') : value
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (idx <= 0) return { dir: '', sep: '', file: value }
  return {
    dir: trimmed.slice(0, idx),
    sep: trimmed[idx]!,
    file: trimmed.slice(idx + 1) + value.slice(trimmed.length),
  }
}

export function extractCommandTailLines(output: string | undefined, maxLines = 3): string[] {
  if (!output || maxLines <= 0) return []
  const nonEmpty = output
    .split(/\r?\n/u)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
  if (!nonEmpty.length) return []
  const meaningful = nonEmpty.filter((line) => {
    const trimmed = line.trim()
    return trimmed !== '[输出已截断]' && trimmed !== '[stderr]'
  })
  const pool = meaningful.length ? meaningful : nonEmpty
  return pool.slice(-maxLines)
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

export function summarizeWorkflowDurationMs(
  entries: readonly ProcessEntry[],
  steps: readonly ToolStep[] | undefined,
  activeThinkingElapsedMs?: number,
): number | undefined {
  const durations: Array<number | undefined> = []
  for (const entry of entries) {
    if (entry.kind !== 'thinking') continue
    durations.push(
      entry.active && activeThinkingElapsedMs !== undefined
        ? activeThinkingElapsedMs
        : entry.durationMs,
    )
  }
  for (const step of steps ?? []) durations.push(step.durationMs)
  return sumDurationMs(durations)
}

function formatSeconds(totalSeconds: number, minuteUnit: string, secondUnit: string): string {
  if (totalSeconds < 60) return `${totalSeconds}${secondUnit}`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds > 0 ? `${minutes}${minuteUnit} ${seconds}${secondUnit}` : `${minutes}${minuteUnit}`
}

export function formatDuration(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return undefined
  if (durationMs < 1000) return '<1s'
  return formatSeconds(Math.round(durationMs / 1000), 'm', 's')
}

export function formatThinkingDuration(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return undefined
  return formatSeconds(Math.max(1, Math.round(durationMs / 1000)), ' 分', ' 秒')
}

function formatCommandArgs(args: readonly string[]): string {
  return args
    .map((arg) => (!arg ? '""' : /[\s"']/u.test(arg) ? JSON.stringify(arg) : arg))
    .join(' ')
}

export function formatCommandSummary(
  command: { program: string; args: readonly string[] } | undefined,
): string | undefined {
  if (!command) return undefined
  const program = baseName(command.program)
  const args = formatCommandArgs(command.args)
  return args ? `${program} ${args}` : program
}

export function formatCommandChipLabel(
  step: ToolStep,
  artifact?: SessionArtifact,
): { label: string; title: string } {
  const command =
    artifact?.kind === 'command'
      ? artifact.command
      : step.approval && 'program' in step.approval
        ? step.approval
        : step.command
  if (command) {
    const args = formatCommandArgs(command.args)
    const program = baseName(command.program)
    return {
      label: args ? `${program} ${args}` : program,
      title: args ? `${command.program} ${args}` : command.program,
    }
  }
  const fallback = artifact?.title ?? '执行命令'
  return { label: fallback, title: fallback }
}

export function formatStepTarget(step: ToolStep): string | undefined {
  if (step.tool === 'mcp_tool' && step.mcp) return `${step.mcp.serverName} · ${step.mcp.toolName}`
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
      (entry) => entry.kind !== 'tool' || (entry.stepIndex >= 0 && entry.stepIndex < stepCount),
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

export function groupProcessTimeline(
  entries: readonly ProcessEntry[],
  steps: readonly ToolStep[] | undefined,
): TimelineNode[] {
  let thinkingRound = 0
  const nodes: TimelineNode[] = []

  for (const entry of entries) {
    if (entry.kind === 'thinking') {
      nodes.push({ kind: 'thinking', entry, roundIndex: ++thinkingRound })
      continue
    }
    if (entry.kind === 'note') {
      nodes.push({ kind: 'note', entry })
      continue
    }
    const step = steps?.[entry.stepIndex]
    if (!step) continue
    if (isArtifactTool(step.tool)) {
      nodes.push({ kind: 'artifact', step, index: entry.stepIndex })
      continue
    }
    const previous = nodes.at(-1)
    if (previous?.kind === 'read-group') {
      previous.steps.push({ step, index: entry.stepIndex })
    } else {
      nodes.push({ kind: 'read-group', steps: [{ step, index: entry.stepIndex }] })
    }
  }
  return nodes
}

export function dedupeArtifactSummary(step: ToolStep, statusLabel: string): string | undefined {
  const summary = step.summary?.trim()
  if (!summary || summary === statusLabel) return undefined
  if (isFileMutationTool(step.tool) && step.status === 'completed') {
    const done = fileApprovalLabels[step.tool].done
    if (summary === done || summary === `${done}文件`) return undefined
  }
  return summary
}

export function formatReadStepRow(
  step: ToolStep,
  index: number,
  recovering?: Run['status'],
): ReadStepRow {
  const status = resolveStepStatus(step, recovering)
  const verb = toolLabels[step.tool]
  const path = step.path ?? '.'
  const primary = formatStepTarget(step) ?? path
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

  const duration = formatDuration(step.durationMs)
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
  lastOverallIndex: number,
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
    formatReadStepRow(step, index, index === lastOverallIndex ? recovering : undefined),
  )
  const lastRow = rows.at(-1)!
  const running = items.at(-1)!.step.status === 'running'
  const failedRows = rows.filter((row) => row.failed)
  const hasInterrupted = rows.some((row) => row.interrupted)
  const totalDurationMs = sumDurationMs(items.map(({ step }) => step.durationMs))
  const tone: StepStatusTone = running
    ? 'active'
    : failedRows.length
      ? 'danger'
      : hasInterrupted
        ? 'warning'
        : 'neutral'

  let summary: string
  if (running) {
    summary = `正在${lastRow.verb} ${lastRow.primary}…`
  } else if (rows.length === 1) {
    const label = `${lastRow.verb} ${lastRow.primary}${lastRow.detail ? ' ' + lastRow.detail : ''}`
    summary = `${label} · ${lastRow.summary ?? lastRow.statusLabel}`
  } else {
    const searchRow = rows.find((row) => row.tool === 'search_text' && row.primary.startsWith('"'))
    const readCount = rows.filter((row) => row.tool === 'read_file').length
    const highlights: string[] = []
    if (searchRow) highlights.push(`搜索 ${searchRow.primary}`)
    if (readCount > 0) highlights.push(`读 ${readCount} 个文件`)
    if (!highlights.length) {
      const names = [...new Set(items.map(({ step }) => baseName(step.path ?? '.')))]
        .filter((name) => name !== '.')
        .slice(0, 2)
      if (names.length) highlights.push(names.join('、'))
    }
    summary = `已查阅 ${rows.length} 处上下文${highlights.length ? `（${highlights.join(' · ')}）` : ''}`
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

export function summarizeProcessReceipt(
  entries: readonly ProcessEntry[],
  steps: readonly ToolStep[] | undefined,
): string {
  const thinkingEntries = entries.filter(
    (entry): entry is ThinkingProcessEntry => entry.kind === 'thinking',
  )
  const parts: string[] = []

  if (thinkingEntries.length) {
    const totalMs = thinkingEntries.reduce((sum, entry) => sum + (entry.durationMs ?? 0), 0)
    const hasDuration = thinkingEntries.some((entry) => entry.durationMs !== undefined)
    const label = hasDuration ? formatThinkingDuration(totalMs) : undefined
    parts.push(label ? `思考 ${label}` : '思考过程')
  }

  const allSteps = steps ?? []
  const readSteps = allSteps.filter((step) => !isArtifactTool(step.tool))
  const fileSteps = allSteps.filter((step) => isFileMutationTool(step.tool))
  const cmdSteps = allSteps.filter((step) => step.tool === 'run_command')
  const mcpSteps = allSteps.filter((step) => step.tool === 'mcp_tool')

  if (readSteps.length) {
    const failed = readSteps.filter((step) => step.status === 'failed').length
    parts.push(`查阅 ${readSteps.length} 处${failed ? `（${failed} 项失败）` : ''}`)
  }

  if (fileSteps.length) {
    const completed = fileSteps.filter((step) => step.status === 'completed').length
    const rejected = fileSteps.filter((step) => step.status === 'rejected').length
    if (completed === fileSteps.length) {
      const createdOnly = fileSteps.every((step) => step.tool === 'create_file')
      const deletedOnly = fileSteps.every((step) => step.tool === 'delete_file')
      parts.push(
        `${createdOnly ? '创建' : deletedOnly ? '删除' : '修改'} ${fileSteps.length} 个文件`,
      )
    } else if (rejected === fileSteps.length) {
      parts.push(`${fileSteps.length} 项文件修改已拒绝`)
    } else {
      parts.push(`${fileSteps.length} 处文件操作`)
    }
  }

  if (cmdSteps.length) {
    const failed = cmdSteps.filter((step) => step.status === 'failed').length
    parts.push(`执行 ${cmdSteps.length} 条命令${failed ? `（${failed} 项失败）` : ''}`)
  }

  if (mcpSteps.length) {
    const failed = mcpSteps.filter((step) => step.status === 'failed').length
    parts.push(`调用 ${mcpSteps.length} 次工具${failed ? `（${failed} 项失败）` : ''}`)
  }

  if (!parts.length && entries.some((entry) => entry.kind === 'note')) {
    parts.push('过程记录')
  }

  return parts.join(' · ')
}
