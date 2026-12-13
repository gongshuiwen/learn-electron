import type { DiffStats } from '@/lib'
import {
  isFileChangeArtifact,
  type ExecutionArtifact,
  type FileChangeArtifact,
  type SessionArtifact,
} from './artifacts'
import { formatCommandChipLabel, formatCommandSummary } from './command-format'

export interface InspectorNavEntry {
  /** 选择此项时跳转的产物 ID（默认最新有效版本，或当前选中版本） */
  id: string
  /** 该条目代表的产物快照（用于图标、状态与路径展示） */
  artifact: SessionArtifact
  /** 合并同轮同目标后的全部版本 ID */
  artifactIds: string[]
  /** 简短展示标题（文件名 / 命令摘要 / MCP 工具名） */
  label: string
  /** 完整路径或目标说明 */
  detail: string
  /** 同轮重复操作次数 */
  revisionCount: number
  /** 聚合后的增删行统计（仅文件补丁） */
  diffStats?: DiffStats
  diffTruncated?: boolean
  turnNumber: number
  messageId: string
}

export interface InspectorNavModel {
  /** 当前所选条目（必定命中其 artifactIds） */
  active: InspectorNavEntry
  /** 当前轮次的文件变更项（按待审批/失败/删除/改动量优先排序） */
  currentTurnFiles: InspectorNavEntry[]
  /** 当前轮次的命令与 MCP 调用项 */
  currentTurnTools: InspectorNavEntry[]
  /** 其余轮次的全部去重产物 */
  otherTurnEntries: InspectorNavEntry[]
  /** 供 ‹ 1/N › 步进使用的有序列表（多文件轮次优先在本轮文件内步进） */
  stepperEntries: InspectorNavEntry[]
  /** 步进列表语义标签 */
  stepperScope: 'turn-files' | 'session'
  stepperIndex: number
  previousId: string | undefined
  nextId: string | undefined
}

function entryGroupKey(artifact: SessionArtifact): string {
  if (artifact.presentation === 'file_change')
    return `${artifact.messageId}\0file\0${artifact.path}`
  if (artifact.kind === 'command') {
    return `${artifact.messageId}\0cmd\0${artifact.path}\0${formatCommandChipLabel(artifact.step, artifact).label}`
  }
  return `${artifact.messageId}\0tool\0${artifact.id}`
}

function diffPriority(entry: InspectorNavEntry): number {
  const { artifact } = entry
  if (artifact.pending) return 0
  if (artifact.status === 'failed') return 1
  if (isFileChangeArtifact(artifact) && artifact.fileChangeKind === 'deleted') return 2
  if (artifact.status === 'superseded' || artifact.status === 'rejected') return 4
  return 3
}

function compareDiffEntries(a: InspectorNavEntry, b: InspectorNavEntry): number {
  const pa = diffPriority(a)
  const pb = diffPriority(b)
  if (pa !== pb) return pa - pb
  const sizeA = (a.diffStats?.added ?? 0) + (a.diffStats?.removed ?? 0)
  const sizeB = (b.diffStats?.added ?? 0) + (b.diffStats?.removed ?? 0)
  return sizeB - sizeA
}

function createNavEntry(artifact: SessionArtifact): InspectorNavEntry {
  const label =
    artifact.kind === 'command'
      ? (formatCommandSummary(artifact.command) ?? artifact.title)
      : artifact.title
  return {
    id: artifact.id,
    artifact,
    artifactIds: [artifact.id],
    label,
    detail: artifact.kind === 'command' ? label : artifact.path,
    revisionCount: 1,
    ...(isFileChangeArtifact(artifact) && artifact.diffStats
      ? { diffStats: { ...artifact.diffStats } }
      : {}),
    ...(isFileChangeArtifact(artifact) && artifact.diffTruncated ? { diffTruncated: true } : {}),
    turnNumber: artifact.turnNumber,
    messageId: artifact.messageId,
  }
}

function deduplicateArtifacts(
  artifacts: readonly SessionArtifact[],
  selectedId: string,
): InspectorNavEntry[] {
  const byKey = new Map<string, InspectorNavEntry>()

  for (const artifact of artifacts) {
    const key = entryGroupKey(artifact)
    const next = createNavEntry(artifact)
    const existing = byKey.get(key)

    if (!existing) {
      byKey.set(key, next)
      continue
    }

    existing.artifactIds.push(artifact.id)
    existing.revisionCount += 1
    existing.id = next.id
    existing.artifact = artifact
    existing.label = next.label
    existing.detail = next.detail
    if (isFileChangeArtifact(artifact)) {
      if (artifact.diffStats) {
        existing.diffStats = {
          added: (existing.diffStats?.added ?? 0) + artifact.diffStats.added,
          removed: (existing.diffStats?.removed ?? 0) + artifact.diffStats.removed,
        }
      }
      if (artifact.diffTruncated) existing.diffTruncated = true
    }
  }

  const entries = Array.from(byKey.values())
  for (const entry of entries) {
    if (entry.artifactIds.includes(selectedId)) {
      const selectedArtifact = artifacts.find((item) => item.id === selectedId)
      if (selectedArtifact) {
        entry.artifact = selectedArtifact
      }
    }
  }
  return entries
}

export function buildInspectorNav(
  artifacts: readonly SessionArtifact[],
  selected: SessionArtifact,
): InspectorNavModel {
  const allEntries = deduplicateArtifacts(artifacts, selected.id)
  const currentTurnFiles: InspectorNavEntry[] = []
  const currentTurnTools: InspectorNavEntry[] = []
  const otherTurnEntries: InspectorNavEntry[] = []

  for (const entry of allEntries) {
    if (entry.messageId === selected.messageId) {
      if (entry.artifact.presentation === 'file_change') currentTurnFiles.push(entry)
      else currentTurnTools.push(entry)
    } else {
      otherTurnEntries.push(entry)
    }
  }

  currentTurnFiles.sort(compareDiffEntries)

  const active =
    allEntries.find((entry) => entry.artifactIds.includes(selected.id)) ?? createNavEntry(selected)

  const stepWithinTurnFiles = selected.presentation === 'file_change' && currentTurnFiles.length > 1
  const sessionEntries = [...allEntries].sort((a, b) => {
    if (a.turnNumber !== b.turnNumber) return b.turnNumber - a.turnNumber
    const aIsDiff = a.artifact.presentation === 'file_change'
    const bIsDiff = b.artifact.presentation === 'file_change'
    if (aIsDiff !== bIsDiff) return aIsDiff ? -1 : 1
    if (aIsDiff && bIsDiff) return compareDiffEntries(a, b)
    return 0
  })
  const stepperEntries = stepWithinTurnFiles ? currentTurnFiles : sessionEntries
  const stepperScope: InspectorNavModel['stepperScope'] = stepWithinTurnFiles
    ? 'turn-files'
    : 'session'
  const rawIndex = stepperEntries.findIndex((entry) => entry.artifactIds.includes(selected.id))
  const stepperIndex = rawIndex >= 0 ? rawIndex : 0
  const count = stepperEntries.length
  const previousId = count > 1 ? stepperEntries[(stepperIndex - 1 + count) % count]?.id : undefined
  const nextId = count > 1 ? stepperEntries[(stepperIndex + 1) % count]?.id : undefined

  return {
    active,
    currentTurnFiles,
    currentTurnTools,
    otherTurnEntries,
    stepperEntries,
    stepperScope,
    stepperIndex,
    previousId,
    nextId,
  }
}

interface BaseTurnGroup<T extends SessionArtifact> {
  messageId: string
  turnNumber: number
  prompt?: string
  artifacts: T[]
  hasPending: boolean
  hasFailed: boolean
  defaultArtifactId: string
}

function groupArtifactsByTurn<T extends SessionArtifact>(
  artifacts: readonly T[],
  ensureSelected?: T,
): Array<{
  messageId: string
  turnNumber: number
  prompt?: string
  artifacts: T[]
  hasPending: boolean
  hasFailed: boolean
}> {
  const byTurn = new Map<string, T[]>()
  for (const artifact of artifacts) {
    const bucket = byTurn.get(artifact.messageId)
    if (bucket) bucket.push(artifact)
    else byTurn.set(artifact.messageId, [artifact])
  }
  if (ensureSelected && !byTurn.has(ensureSelected.messageId)) {
    byTurn.set(ensureSelected.messageId, [ensureSelected])
  }

  return Array.from(byTurn.entries())
    .map(([messageId, turnArtifacts]) => {
      const sample = turnArtifacts[0]!
      const prompt = turnArtifacts.find((item) => item.turnPrompt)?.turnPrompt
      return {
        messageId,
        turnNumber: sample.turnNumber,
        ...(prompt ? { prompt } : {}),
        artifacts: turnArtifacts,
        hasPending: turnArtifacts.some((item) => item.pending),
        hasFailed: turnArtifacts.some((item) => item.status === 'failed'),
      }
    })
    .sort((a, b) => b.turnNumber - a.turnNumber)
}

export interface ReviewTurnGroup extends BaseTurnGroup<FileChangeArtifact> {
  /** 该轮去重且按优先级排序后的文件条目 */
  files: InspectorNavEntry[]
}

export interface ReviewTurnModel {
  /** 所有含文件补丁的轮次（按 turnNumber 倒序，最新在前） */
  turns: ReviewTurnGroup[]
  /** 当前选中补丁所在的轮次 */
  activeTurn: ReviewTurnGroup
  /** 当前选中补丁对应的去重文件条目 */
  activeFile: InspectorNavEntry
}

export function buildReviewTurnModel(
  artifacts: readonly FileChangeArtifact[],
  selected: FileChangeArtifact,
): ReviewTurnModel {
  const turns: ReviewTurnGroup[] = groupArtifactsByTurn(artifacts, selected).map((group) => {
    const files = deduplicateArtifacts(group.artifacts, selected.id).sort(compareDiffEntries)
    const defaultEntry = files[0] ?? createNavEntry(group.artifacts[0]!)
    return { ...group, files, defaultArtifactId: defaultEntry.id }
  })

  const activeTurn = turns.find((turn) => turn.messageId === selected.messageId) ?? turns[0]!
  const activeFile =
    activeTurn.files.find((entry) => entry.artifactIds.includes(selected.id)) ??
    createNavEntry(selected)

  return { turns, activeTurn, activeFile }
}

export interface RunTurnGroup extends BaseTurnGroup<ExecutionArtifact> {
  items: InspectorNavEntry[]
}

export function buildRunTurnGroups(
  artifacts: readonly ExecutionArtifact[],
  selectedId?: string,
): RunTurnGroup[] {
  return groupArtifactsByTurn(artifacts).map((group) => {
    const items = deduplicateArtifacts(group.artifacts, selectedId ?? '')
    const preferred =
      group.artifacts.find((item) => item.pending) ??
      group.artifacts.find((item) => item.status === 'failed') ??
      group.artifacts.at(-1) ??
      group.artifacts[0]!
    return { ...group, items, defaultArtifactId: preferred.id }
  })
}

export function findSameTargetRevisions(
  artifacts: readonly SessionArtifact[],
  selected: SessionArtifact,
): SessionArtifact[] {
  if (selected.presentation === 'file_change') {
    const matches = artifacts.filter(
      (item) =>
        item.messageId === selected.messageId &&
        item.presentation === 'file_change' &&
        item.path === selected.path,
    )
    return matches.length > 1 ? matches : []
  }
  if (selected.kind === 'command') {
    const targetKey = `${selected.path}\0${formatCommandChipLabel(selected.step, selected).label}`
    const matches = artifacts.filter(
      (item) =>
        item.messageId === selected.messageId &&
        item.kind === 'command' &&
        `${item.path}\0${formatCommandChipLabel(item.step, item).label}` === targetKey,
    )
    return matches.length > 1 ? matches : []
  }
  return []
}
