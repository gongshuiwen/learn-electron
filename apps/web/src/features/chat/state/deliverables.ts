import {
  artifactId,
  isFileChangeArtifact,
  type FileChangeKind,
  type SessionArtifact,
  type ToolStep,
} from './artifacts'
import { formatCommandChipLabel } from './process'

export type { FileChangeKind }

export interface DeliverableFile {
  path: string
  changeKind: FileChangeKind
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
  hasRenderableReceipt: boolean
}

function commandMergeKey(artifact: Extract<SessionArtifact, { kind: 'command' }>): string {
  return `${artifact.path}\0${formatCommandChipLabel(artifact.step, artifact).label}`
}

function filePriority(file: DeliverableFile): number {
  return file.changeKind === 'deleted' ? 0 : 1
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
      if (step.status !== 'completed') return
      const artifact = artifactsById.get(artifactId(messageId, index))
      if (!artifact || artifact.status !== 'completed' || !isFileChangeArtifact(artifact)) return

      const nextKind = artifact.fileChangeKind
      const added = artifact.diffStats?.added ?? 0
      const removed = artifact.diffStats?.removed ?? 0
      const existing = fileMap.get(artifact.path)
      if (!existing) {
        fileMap.set(artifact.path, {
          path: artifact.path,
          changeKind: nextKind,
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

  return {
    files,
    totalAdded,
    totalRemoved,
    totalDiffTruncated,
    hasRenderableReceipt: files.length > 0,
  }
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
    const targetKey = commandMergeKey(selected)
    const matches = artifacts.filter(
      (item) =>
        item.messageId === selected.messageId &&
        item.kind === 'command' &&
        commandMergeKey(item) === targetKey,
    )
    return matches.length > 1 ? matches : []
  }
  return []
}
