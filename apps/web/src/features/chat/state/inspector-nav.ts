import type { DiffStats } from '../diff'
import { isFileChangeArtifact, type SessionArtifact } from './artifacts'
import { formatCommandChipLabel, formatCommandSummary } from './process'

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
    // 默认指向最新一次记录；但若用户正查看较早版本，下拉菜单展示与选中态保持指向当前记录所在条目。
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

  // 若用户正在审阅较早 revision，保持条目激活高亮与状态同步指向 selectedId 对应的 artifact。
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
  // 跨轮次步进采用与当前选中项无关的稳定顺序（最新轮次在前、同轮文件优先于命令），避免步进切换轮次时列表重排导致前后不可逆。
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
