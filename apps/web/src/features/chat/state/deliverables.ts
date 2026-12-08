import {
  artifactId,
  isFileMutationTool,
  type SessionArtifact,
  type StepStatusTone,
  type ToolStep,
} from './artifacts'
import { formatCommandChipLabel } from './process'

export type FileChangeKind = 'added' | 'modified' | 'deleted'
export type EffectiveDeliverableStatus = 'completed' | 'failed' | 'waiting_approval'

export interface DeliverableFile {
  path: string
  changeKind: FileChangeKind
  status: EffectiveDeliverableStatus
  editCount: number
  added: number
  removed: number
  diffTruncated: boolean
  latestArtifactId: string
  artifactIds: string[]
}

export interface TurnDeliverablesSummary {
  files: DeliverableFile[]
  totalAdded: number
  totalRemoved: number
  totalDiffTruncated: boolean
  pendingCount: number
  overallTone: Extract<StepStatusTone, 'neutral' | 'warning' | 'danger'>
  primaryInspectId?: string
}

const fileChangeByTool: Record<Extract<SessionArtifact, { kind: 'diff' }>['tool'], FileChangeKind> =
  {
    create_file: 'added',
    edit_file: 'modified',
    delete_file: 'deleted',
  }

function isEffectiveStatus(status: ToolStep['status']): status is EffectiveDeliverableStatus {
  return status === 'completed' || status === 'failed' || status === 'waiting_approval'
}

function commandMergeKey(artifact: Extract<SessionArtifact, { kind: 'command' }>): string {
  return `${artifact.path}\0${formatCommandChipLabel(artifact.step, artifact).label}`
}

function filePriority(file: DeliverableFile): number {
  if (file.status === 'waiting_approval') return 0
  if (file.status === 'failed') return 1
  return file.changeKind === 'deleted' ? 2 : 3
}

function compareDeliverableFiles(a: DeliverableFile, b: DeliverableFile): number {
  return filePriority(a) - filePriority(b) || b.added + b.removed - (a.added + a.removed)
}

export function summarizeTurnDeliverables(
  messageId: string,
  steps: readonly ToolStep[] | undefined,
  artifactsById: ReadonlyMap<string, SessionArtifact> | undefined,
): TurnDeliverablesSummary {
  const fileMap = new Map<string, DeliverableFile>()

  if (steps?.length && artifactsById) {
    steps.forEach((step, index) => {
      if (!isFileMutationTool(step.tool) || !isEffectiveStatus(step.status)) return
      const artifact = artifactsById.get(artifactId(messageId, index))
      if (!artifact || artifact.kind !== 'diff' || !isEffectiveStatus(artifact.status)) return

      const nextKind = fileChangeByTool[artifact.tool]
      const added = artifact.diffStats?.added ?? 0
      const removed = artifact.diffStats?.removed ?? 0
      const existing = fileMap.get(artifact.path)
      if (!existing) {
        fileMap.set(artifact.path, {
          path: artifact.path,
          changeKind: nextKind,
          status: artifact.status,
          editCount: 1,
          added,
          removed,
          diffTruncated: Boolean(artifact.diffTruncated),
          latestArtifactId: artifact.id,
          artifactIds: [artifact.id],
        })
        return
      }
      existing.editCount += 1
      existing.added += added
      existing.removed += removed
      existing.diffTruncated = existing.diffTruncated || Boolean(artifact.diffTruncated)
      existing.status = artifact.status
      existing.latestArtifactId = artifact.id
      existing.artifactIds.push(artifact.id)
      if (nextKind === 'deleted') existing.changeKind = 'deleted'
      else if (existing.changeKind === 'deleted' && nextKind === 'added')
        existing.changeKind = 'modified'
    })
  }

  const files = Array.from(fileMap.values()).sort(compareDeliverableFiles)
  const totalAdded = files.reduce((sum, file) => sum + file.added, 0)
  const totalRemoved = files.reduce((sum, file) => sum + file.removed, 0)
  const totalDiffTruncated = files.some((file) => file.diffTruncated)
  const pendingCount = files.filter((file) => file.status === 'waiting_approval').length
  const overallTone: TurnDeliverablesSummary['overallTone'] =
    pendingCount > 0 ? 'warning' : files[0]?.status === 'failed' ? 'danger' : 'neutral'
  const primaryInspectId = files[0]?.latestArtifactId

  return {
    files,
    totalAdded,
    totalRemoved,
    totalDiffTruncated,
    pendingCount,
    overallTone,
    ...(primaryInspectId ? { primaryInspectId } : {}),
  }
}

export function findSameTargetRevisions(
  artifacts: readonly SessionArtifact[],
  selected: SessionArtifact,
): SessionArtifact[] {
  if (selected.kind !== 'diff' && selected.kind !== 'command') return []
  const targetKey = selected.kind === 'diff' ? selected.path : commandMergeKey(selected)
  const matches = artifacts.filter((item) => {
    if (item.messageId !== selected.messageId || item.kind !== selected.kind) return false
    return item.kind === 'diff' ? item.path === targetKey : commandMergeKey(item) === targetKey
  })
  return matches.length > 1 ? matches : []
}
