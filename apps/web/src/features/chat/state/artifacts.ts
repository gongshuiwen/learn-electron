import type {
  AcpPermissionOption,
  AcpToolStepMeta,
  ApprovalRequest,
  McpToolStepMeta,
  Message,
  Run,
  ToolSteps,
} from '@/api'
import { computeDiffStats, type DiffStats } from '../diff'

export type ToolStep = ToolSteps[number]
export type FileMutationTool = 'edit_file' | 'create_file' | 'delete_file'
export type ArtifactTool = FileMutationTool | 'run_command' | 'mcp_tool' | 'acp_tool'
export type ArtifactPresentation = 'file_change' | 'command' | 'tool'
export type FileChangeKind = 'added' | 'modified' | 'deleted'
export type ApprovalDecision =
  | ((decision: ApprovalRequest['decision'], optionId?: string) => Promise<boolean>)
  | undefined
export type StepStatusTone = 'neutral' | 'active' | 'warning' | 'success' | 'danger'

export const toolLabels: Record<ToolStep['tool'], string> = {
  list_files: '列目录',
  find_files: '查找文件',
  search_text: '搜索文本',
  read_file: '读文件',
  edit_file: '修改文件',
  create_file: '创建文件',
  delete_file: '删除文件',
  run_command: '执行命令',
  mcp_tool: '调用工具',
  acp_tool: '代理工具',
}

export const fileApprovalLabels: Record<
  FileMutationTool,
  { heading: string; confirm: string; done: string; applying: string }
> = {
  edit_file: {
    heading: '审批文件修改',
    confirm: '批准并写入',
    done: '已写入',
    applying: '正在写入',
  },
  create_file: {
    heading: '审批创建文件',
    confirm: '批准并创建',
    done: '已创建',
    applying: '正在创建',
  },
  delete_file: {
    heading: '审批删除文件',
    confirm: '批准并删除',
    done: '已删除',
    applying: '正在删除',
  },
}

export const toolStatuses: Record<ToolStep['status'], string> = {
  running: '进行中',
  waiting_approval: '待审批',
  applying: '正在写入',
  completed: '已完成',
  rejected: '已拒绝',
  superseded: '已按追问取代',
  failed: '失败',
  interrupted: '已中断',
}

export function resolveStepStatus(
  step: ToolStep,
  recovering?: Run['status'],
): { label: string; tone: StepStatusTone } {
  const inFlight = step.status === 'applying' || step.status === 'running'
  if (step.tool === 'run_command') {
    if (step.status === 'waiting_approval') return { label: '待审批', tone: 'warning' }
    if (inFlight) {
      if (recovering === 'cancelling') return { label: '停止状态待确认', tone: 'warning' }
      if (recovering) return { label: '执行状态待确认', tone: 'warning' }
      return { label: '正在执行', tone: 'active' }
    }
    if (step.status === 'completed') return { label: '执行完成', tone: 'success' }
    if (step.status === 'failed') return { label: '执行失败', tone: 'danger' }
    if (step.status === 'rejected') return { label: '已拒绝执行', tone: 'neutral' }
    if (step.status === 'superseded') return { label: '已按追问取代', tone: 'neutral' }
    if (step.summary && !step.summary.includes('待核对'))
      return { label: '命令已中断', tone: 'neutral' }
    return { label: '命令结果待核对', tone: 'warning' }
  }

  if (step.tool === 'mcp_tool' || step.tool === 'acp_tool') {
    if (step.status === 'waiting_approval') return { label: '待审批', tone: 'warning' }
    if (inFlight) {
      if (recovering === 'cancelling') return { label: '停止状态待确认', tone: 'warning' }
      if (recovering) return { label: '调用状态待确认', tone: 'warning' }
      return { label: '正在调用', tone: 'active' }
    }
    if (step.status === 'completed') return { label: '调用完成', tone: 'success' }
    if (step.status === 'failed') return { label: '调用失败', tone: 'danger' }
    if (step.status === 'rejected') return { label: '已拒绝调用', tone: 'neutral' }
    if (step.status === 'superseded') return { label: '已按追问取代', tone: 'neutral' }
    if (step.summary && !step.summary.includes('待核对'))
      return { label: '调用已中断', tone: 'neutral' }
    return { label: '工具调用结果待核对', tone: 'warning' }
  }

  if (isFileMutationTool(step.tool)) {
    const labels = fileApprovalLabels[step.tool]
    if (step.status === 'waiting_approval') return { label: '待审批', tone: 'warning' }
    if (inFlight) {
      if (recovering) return { label: '写入状态待确认', tone: 'warning' }
      return { label: labels.applying, tone: 'active' }
    }
    if (step.status === 'completed') return { label: labels.done, tone: 'success' }
    if (step.status === 'rejected') return { label: '已拒绝修改', tone: 'neutral' }
    if (step.status === 'superseded') return { label: '已按追问取代', tone: 'neutral' }
    if (step.status === 'failed') return { label: '文件操作失败', tone: 'danger' }
    return { label: '操作已中断', tone: 'neutral' }
  }

  if (step.status === 'running') return { label: '进行中', tone: 'active' }
  if (step.status === 'completed') return { label: '已完成', tone: 'success' }
  if (step.status === 'failed') return { label: '失败', tone: 'danger' }
  return { label: toolStatuses[step.status], tone: 'neutral' }
}

export function stepDescription(step: ToolStep, recovering?: Run['status']): string {
  const { label } = resolveStepStatus(step, recovering)
  const name = toolLabels[step.tool]
  const target =
    step.tool === 'mcp_tool' && step.mcp
      ? `${step.mcp.serverName}/${step.mcp.toolName}`
      : step.tool === 'acp_tool' && step.acp
        ? `${step.acp.profileName}/${step.acp.title}`
        : step.path
          ? `${name} ${step.path}`
          : name
  return `${target} · ${label}${step.summary ? ' · ' + step.summary : ''}`
}

interface SessionArtifactBase {
  id: string
  messageId: string
  turnNumber: number
  stepIndex: number
  step: ToolStep
  presentation: ArtifactPresentation
  title: string
  path: string
  status: ToolStep['status']
  summary?: string
  approvalId?: string
  pending: boolean
}

export type CommandArtifact = SessionArtifactBase & {
  kind: 'command'
  presentation: 'command'
  tool: 'run_command'
  command?: { program: string; args: string[]; via?: 'exe' | 'node_shim' | 'cmd_script' }
  output?: string
}

export type DiffArtifact = SessionArtifactBase & {
  kind: 'diff'
  presentation: 'file_change'
  tool: FileMutationTool
  fileChangeKind: FileChangeKind
  diff?: string
  diffTruncated?: boolean
  createDirs?: string[]
  diffStats?: DiffStats
}

export type McpArtifact = SessionArtifactBase & {
  kind: 'mcp'
  presentation: 'tool'
  tool: 'mcp_tool'
  mcp?: McpToolStepMeta
  output?: string
}

export type AcpArtifact = SessionArtifactBase & {
  kind: 'acp'
  presentation: 'file_change' | 'tool'
  tool: 'acp_tool'
  acp?: AcpToolStepMeta
  approvalOptions?: AcpPermissionOption[]
  fileChangeKind?: FileChangeKind
  diff?: string
  diffTruncated?: boolean
  diffStats?: DiffStats
  output?: string
}

export type SessionArtifact = CommandArtifact | DiffArtifact | McpArtifact | AcpArtifact
export type FileChangeArtifact =
  | DiffArtifact
  | (AcpArtifact & { presentation: 'file_change'; fileChangeKind: FileChangeKind })
export type DiffCapableArtifact = DiffArtifact | (AcpArtifact & { diff: string })

export function isFileChangeArtifact(
  artifact: SessionArtifact | undefined,
): artifact is FileChangeArtifact {
  return Boolean(artifact && artifact.presentation === 'file_change')
}

export function hasArtifactDiff(
  artifact: SessionArtifact | undefined,
): artifact is DiffCapableArtifact {
  return Boolean(artifact && (artifact.kind === 'diff' || artifact.kind === 'acp') && artifact.diff)
}

export function inferDiffChangeKind(diff: string): FileChangeKind {
  if (/^---\s+\/dev\/null(?:\r?$)/m.test(diff)) return 'added'
  if (/^\+\+\+\s+\/dev\/null(?:\r?$)/m.test(diff)) return 'deleted'
  return 'modified'
}

function extractDiffPath(diff: string): string | undefined {
  const cleanHeaderPath = (raw: string | undefined): string | undefined => {
    if (!raw) return undefined
    const trimmed = raw.split('\t', 1)[0]?.trim()
    if (!trimmed || trimmed === '/dev/null') return undefined
    const unquoted =
      trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed
    const normalized = unquoted.replace(/^[ab]\//u, '').trim()
    return normalized || undefined
  }
  const plus = /^\+\+\+\s+(.+)$/m.exec(diff)
  const minus = /^---\s+(.+)$/m.exec(diff)
  return cleanHeaderPath(plus?.[1]) ?? cleanHeaderPath(minus?.[1])
}

const fileChangeByTool: Record<FileMutationTool, FileChangeKind> = {
  create_file: 'added',
  edit_file: 'modified',
  delete_file: 'deleted',
}

export function isRejectPermissionOption(option: AcpPermissionOption): boolean {
  return Boolean(option.kind?.startsWith('reject'))
}

export function decisionForPermissionOption(
  option: AcpPermissionOption,
): ApprovalRequest['decision'] {
  return isRejectPermissionOption(option) ? 'reject' : 'approve'
}

const STANDARD_ACP_OPTION_LABELS: Record<string, string> = {
  'allow once': '允许一次',
  'always allow': '始终允许',
  'reject once': '拒绝',
  'always reject': '始终拒绝',
}

export function formatAcpPermissionOptionLabel(option: AcpPermissionOption): string {
  const normalized = option.name.trim().toLowerCase()
  return STANDARD_ACP_OPTION_LABELS[normalized] ?? option.name
}

export function partitionAcpApprovalOptions(options: readonly AcpPermissionOption[] | undefined): {
  primaryApprove?: AcpPermissionOption
  secondaryApprove?: AcpPermissionOption
  primaryReject?: AcpPermissionOption
  extraOptions: AcpPermissionOption[]
} {
  if (!options?.length) return { extraOptions: [] }
  const allows = options.filter((option) => !isRejectPermissionOption(option))
  const rejects = options.filter(isRejectPermissionOption)
  const primaryApprove = allows.find((option) => option.kind === 'allow_once') ?? allows[0]
  const secondaryApprove =
    allows.find(
      (option) => option.kind === 'allow_always' && option.optionId !== primaryApprove?.optionId,
    ) ?? allows.find((option) => option.optionId !== primaryApprove?.optionId)
  const primaryReject = rejects.find((option) => option.kind === 'reject_once') ?? rejects[0]
  const pinned = new Set(
    [primaryApprove, secondaryApprove, primaryReject]
      .filter((option): option is AcpPermissionOption => Boolean(option))
      .map((option) => option.optionId),
  )
  const extraOptions = options.filter((option) => !pinned.has(option.optionId))
  return {
    ...(primaryApprove ? { primaryApprove } : {}),
    ...(secondaryApprove ? { secondaryApprove } : {}),
    ...(primaryReject ? { primaryReject } : {}),
    extraOptions,
  }
}

export interface ConversationTurn {
  key: string
  turnNumber: number
  user?: Message
  assistant?: Message
}

export function isFileMutationTool(tool: ToolStep['tool']): tool is FileMutationTool {
  return tool === 'edit_file' || tool === 'create_file' || tool === 'delete_file'
}

export function isArtifactTool(tool: ToolStep['tool']): tool is ArtifactTool {
  return (
    isFileMutationTool(tool) || tool === 'run_command' || tool === 'mcp_tool' || tool === 'acp_tool'
  )
}

export function artifactId(messageId: string, stepIndex: number): string {
  return `${messageId}:${stepIndex}`
}

export function resolveArtifactStatus(
  artifact: SessionArtifact,
  recovering?: Run['status'],
): { label: string; tone: StepStatusTone } {
  return resolveStepStatus(
    artifact.step,
    artifact.status === 'applying' || artifact.status === 'running' ? recovering : undefined,
  )
}

function baseName(value: string): string {
  const parts = value.split(/[/\\]/u).filter(Boolean)
  return parts.at(-1) ?? value
}

export function groupMessagesIntoTurns(messages: readonly Message[]): ConversationTurn[] {
  const turns: ConversationTurn[] = []
  let turnNumber = 0
  for (const message of messages) {
    if (message.role === 'user') {
      turnNumber++
      turns.push({ key: message.id, turnNumber, user: message })
      continue
    }
    const previous = turns.at(-1)
    if (previous && !previous.assistant) {
      previous.assistant = message
    } else {
      turnNumber++
      turns.push({ key: message.id, turnNumber, assistant: message })
    }
  }
  return turns
}

export function collectSessionArtifacts(messages: readonly Message[]): SessionArtifact[] {
  const turns = groupMessagesIntoTurns(messages)
  const artifacts: SessionArtifact[] = []
  for (const turn of turns) {
    const message = turn.assistant
    if (!message?.toolSteps?.length) continue
    message.toolSteps.forEach((step, stepIndex) => {
      if (!isArtifactTool(step.tool)) return
      const approval = step.approval
      const pending = step.status === 'waiting_approval' && Boolean(approval)
      const path = step.path ?? '.'
      const common: Omit<SessionArtifactBase, 'presentation'> = {
        id: artifactId(message.id, stepIndex),
        messageId: message.id,
        turnNumber: turn.turnNumber,
        stepIndex,
        step,
        title: baseName(path),
        path,
        status: step.status,
        ...(step.summary ? { summary: step.summary } : {}),
        ...(pending && approval ? { approvalId: approval.id } : {}),
        pending,
      }
      if (step.tool === 'run_command') {
        const command =
          approval && 'program' in approval
            ? {
                program: approval.program,
                args: approval.args,
                ...(approval.via ? { via: approval.via } : {}),
              }
            : step.command
        artifacts.push({
          ...common,
          presentation: 'command',
          tool: 'run_command',
          kind: 'command',
          title: command ? baseName(command.program) : '执行命令',
          ...(command ? { command } : {}),
          ...(step.output ? { output: step.output } : {}),
        })
        return
      }
      if (step.tool === 'mcp_tool') {
        const mcp = approval && 'mcp' in approval ? approval.mcp : step.mcp
        const label = mcp ? `${mcp.serverName} / ${mcp.toolName}` : '调用工具'
        artifacts.push({
          ...common,
          presentation: 'tool',
          tool: 'mcp_tool',
          kind: 'mcp',
          title: mcp ? mcp.toolName : '调用工具',
          path: label,
          ...(mcp ? { mcp } : {}),
          ...(step.output ? { output: step.output } : {}),
        })
        return
      }
      if (step.tool === 'acp_tool') {
        const acpApproval = approval && 'acp' in approval ? approval : undefined
        const acp = acpApproval ? acpApproval.acp : step.acp
        const approvalOptions = acpApproval?.options
        const diff = acpApproval?.diff ?? step.appliedDiff
        const label = acp ? `${acp.profileName} / ${acp.title}` : '代理工具'
        const rawLocation = acp?.locations?.[0]
        if (diff) {
          const filePath =
            extractDiffPath(diff) ?? rawLocation?.replace(/:\d+(?::\d+)?$/u, '') ?? label
          artifacts.push({
            ...common,
            presentation: 'file_change',
            tool: 'acp_tool',
            kind: 'acp',
            title: baseName(filePath),
            path: filePath,
            fileChangeKind: inferDiffChangeKind(diff),
            ...(acp ? { acp } : {}),
            ...(approvalOptions?.length ? { approvalOptions } : {}),
            diff,
            diffStats: computeDiffStats(diff),
            ...(step.diffTruncated ? { diffTruncated: true } : {}),
            ...(step.output ? { output: step.output } : {}),
          })
          return
        }
        artifacts.push({
          ...common,
          presentation: 'tool',
          tool: 'acp_tool',
          kind: 'acp',
          title: acp ? acp.title : '代理工具',
          path: rawLocation ?? label,
          ...(acp ? { acp } : {}),
          ...(approvalOptions?.length ? { approvalOptions } : {}),
          ...(step.output ? { output: step.output } : {}),
        })
        return
      }
      const diff = approval && 'diff' in approval ? approval.diff : step.appliedDiff
      artifacts.push({
        ...common,
        presentation: 'file_change',
        tool: step.tool,
        kind: 'diff',
        fileChangeKind: fileChangeByTool[step.tool],
        ...(diff ? { diff, diffStats: computeDiffStats(diff) } : {}),
        ...(step.diffTruncated ? { diffTruncated: true } : {}),
        ...(step.createDirs?.length ? { createDirs: step.createDirs } : {}),
      })
    })
  }
  return artifacts
}

export function fileChangeVerb(tool: ToolStep['tool'], artifact?: SessionArtifact): string {
  if (tool === 'create_file') return '新增'
  if (tool === 'delete_file') return '删除'
  if (isFileChangeArtifact(artifact) && artifact.fileChangeKind === 'added') return '新增'
  if (isFileChangeArtifact(artifact) && artifact.fileChangeKind === 'deleted') return '删除'
  return '修改'
}
