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

export interface DeliverableCommand {
  key: string
  label: string
  title: string
  path: string
  status: EffectiveDeliverableStatus
  summary?: string | undefined
  durationMs?: number | undefined
  attemptCount: number
  recovered: boolean
  latestArtifactId: string
  artifactIds: string[]
}

export interface TurnDeliverablesSummary {
  files: DeliverableFile[]
  verifications: DeliverableCommand[]
  totalAdded: number
  totalRemoved: number
  totalDiffTruncated: boolean
  pendingCount: number
  unresolvedFailureCount: number
  supersededCount: number
  hasRenderableReceipt: boolean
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

function commandPriority(command: DeliverableCommand): number {
  if (command.status === 'waiting_approval') return 0
  if (command.status === 'failed') return 1
  return 2
}

export function summarizeTurnDeliverables(
  messageId: string,
  steps: readonly ToolStep[] | undefined,
  artifactsById: ReadonlyMap<string, SessionArtifact> | undefined,
): TurnDeliverablesSummary {
  const fileMap = new Map<string, DeliverableFile>()
  const commandMap = new Map<string, DeliverableCommand & { hadFailure: boolean }>()
  let supersededCount = 0

  if (steps?.length) {
    steps.forEach((step, index) => {
      if (step.status === 'superseded') {
        supersededCount += 1
        return
      }
      if (!artifactsById || !isEffectiveStatus(step.status)) return
      const artifact = artifactsById.get(artifactId(messageId, index))
      if (!artifact || !isEffectiveStatus(artifact.status)) return

      if (isFileMutationTool(step.tool) && artifact.kind === 'diff') {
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
        return
      }

      if (step.tool === 'run_command' && artifact.kind === 'command') {
        const key = commandMergeKey(artifact)
        const formatted = formatCommandChipLabel(artifact.step, artifact)
        const existing = commandMap.get(key)
        if (!existing) {
          commandMap.set(key, {
            key,
            label: formatted.label,
            title: formatted.title,
            path: artifact.path,
            status: artifact.status,
            ...(step.summary ? { summary: step.summary } : {}),
            ...(step.durationMs !== undefined ? { durationMs: step.durationMs } : {}),
            attemptCount: 1,
            hadFailure: artifact.status === 'failed',
            recovered: false,
            latestArtifactId: artifact.id,
            artifactIds: [artifact.id],
          })
          return
        }
        existing.attemptCount += 1
        existing.hadFailure = existing.hadFailure || artifact.status === 'failed'
        existing.status = artifact.status
        existing.recovered = existing.hadFailure && artifact.status === 'completed'
        existing.summary = step.summary
        existing.durationMs = step.durationMs
        existing.latestArtifactId = artifact.id
        existing.artifactIds.push(artifact.id)
      }
    })
  }

  const files = Array.from(fileMap.values()).sort(compareDeliverableFiles)
  const verifications: DeliverableCommand[] = Array.from(commandMap.values())
    .sort((a, b) => commandPriority(a) - commandPriority(b))
    .map(({ hadFailure: _hadFailure, ...command }) => command)
  const totalAdded = files.reduce((sum, file) => sum + file.added, 0)
  const totalRemoved = files.reduce((sum, file) => sum + file.removed, 0)
  const totalDiffTruncated = files.some((file) => file.diffTruncated)
  const pendingCount =
    files.filter((file) => file.status === 'waiting_approval').length +
    verifications.filter((command) => command.status === 'waiting_approval').length
  const unresolvedFailureCount =
    files.filter((file) => file.status === 'failed').length +
    verifications.filter((command) => command.status === 'failed').length
  const hasRenderableReceipt = files.length > 0 || unresolvedFailureCount > 0 || supersededCount > 0
  const overallTone: TurnDeliverablesSummary['overallTone'] =
    pendingCount > 0 ? 'warning' : unresolvedFailureCount > 0 ? 'danger' : 'neutral'
  const primaryInspectId = files[0]?.latestArtifactId ?? verifications[0]?.latestArtifactId

  return {
    files,
    verifications,
    totalAdded,
    totalRemoved,
    totalDiffTruncated,
    pendingCount,
    unresolvedFailureCount,
    supersededCount,
    hasRenderableReceipt,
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
