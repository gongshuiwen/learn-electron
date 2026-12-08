import { useState } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import type { SessionArtifact, ToolStep } from '../state/artifacts'
import {
  summarizeTurnDeliverables,
  type DeliverableFile,
  type FileChangeKind,
} from '../state/deliverables'
import {
  CollapsibleDisclosure,
  DiffStatsBadges,
  FileActionIcon,
  SmartPath,
} from './ProcessPrimitives'

const maxCollapsedFiles = 5

const fileChangeLabels: Record<FileChangeKind, string> = {
  added: '新建',
  modified: '修改',
  deleted: '删除',
}

function StatusPill({ tone, label }: { tone: 'warning' | 'danger'; label: string }) {
  return (
    <span className="process-chip-status" data-tone={tone}>
      {tone === 'warning' ? (
        <span className="process-chip-status-dot dlv-pulse-dot" aria-hidden="true" />
      ) : null}
      {label}
    </span>
  )
}

function LedgerFileRow({
  file,
  selected,
  standalone = false,
  onInspectArtifact,
}: {
  file: DeliverableFile
  selected: boolean
  standalone?: boolean
  onInspectArtifact: (id: string) => void
}) {
  const rowTone =
    file.status === 'waiting_approval' ? 'warning' : file.status === 'failed' ? 'danger' : 'neutral'

  return (
    <button
      type="button"
      className={standalone ? 'dlv-single' : 'dlv-row'}
      data-tone={rowTone}
      data-selected={selected || undefined}
      aria-pressed={selected}
      onClick={() => onInspectArtifact(file.latestArtifactId)}
    >
      <span className="dlv-file-icon-slot" title={fileChangeLabels[file.changeKind]}>
        <FileActionIcon action={file.changeKind} className="dlv-file-icon" />
      </span>
      <span className="dlv-row-main">
        <SmartPath path={file.path} />
        {file.editCount > 1 ? (
          <span className="dlv-edit-count" title={`本轮共修改 ${file.editCount} 次`}>
            ×{file.editCount}
          </span>
        ) : null}
      </span>
      <span className="dlv-row-right">
        {rowTone !== 'neutral' ? (
          <StatusPill tone={rowTone} label={rowTone === 'warning' ? '待审批' : '失败'} />
        ) : null}
        <DiffStatsBadges
          stats={{ added: file.added, removed: file.removed }}
          truncated={file.diffTruncated}
        />
        <span className="dlv-row-open" aria-hidden="true">
          <ArrowUpRight className={standalone ? 'size-3.5 shrink-0' : 'size-3 shrink-0'} />
        </span>
      </span>
    </button>
  )
}

export function TurnDeliverables({
  messageId,
  steps,
  streaming,
  artifactsById,
  selectedArtifactId,
  onInspectArtifact,
}: {
  messageId: string
  steps?: readonly ToolStep[] | undefined
  streaming: boolean
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [showAllFiles, setShowAllFiles] = useState(false)

  if (streaming || !onInspectArtifact || !steps?.length || !artifactsById) return null

  const summary = summarizeTurnDeliverables(messageId, steps, artifactsById)
  if (!summary.files.length) return null

  const isSelectedAny = (artifactIds: readonly string[]) =>
    selectedArtifactId !== undefined && artifactIds.includes(selectedArtifactId)

  // 单文件自动退化为无顶栏极简横条
  if (summary.files.length === 1) {
    const file = summary.files[0]!
    return (
      <div className="dlv-wrap" role="region" aria-label="文件修改">
        <LedgerFileRow
          file={file}
          selected={isSelectedAny(file.artifactIds)}
          standalone
          onInspectArtifact={onInspectArtifact}
        />
      </div>
    )
  }

  const visibleFiles = showAllFiles ? summary.files : summary.files.slice(0, maxCollapsedFiles)
  const hiddenFileCount = Math.max(0, summary.files.length - visibleFiles.length)
  const isScrollableFiles = showAllFiles && summary.files.length > maxCollapsedFiles

  return (
    <section className="dlv-wrap" aria-label="文件修改">
      <div className="dlv-card" data-tone={summary.overallTone} data-collapsed={collapsed}>
        <div className="dlv-head">
          <button
            type="button"
            className="dlv-head-toggle"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            <ChevronRight className="process-chevron dlv-chevron" aria-hidden="true" />
            <span className="dlv-head-summary">
              <span className="dlv-head-metric">
                <span>{summary.files.length} 个文件</span>
                <DiffStatsBadges
                  stats={{ added: summary.totalAdded, removed: summary.totalRemoved }}
                  truncated={summary.totalDiffTruncated}
                />
              </span>
              {summary.pendingCount > 0 ? (
                <StatusPill tone="warning" label={`${summary.pendingCount} 项待审批`} />
              ) : null}
            </span>
          </button>

          {summary.primaryInspectId ? (
            <button
              type="button"
              className="dlv-review-btn"
              aria-label="在随行审阅台查看"
              title="在随行审阅台查看"
              onClick={() => onInspectArtifact(summary.primaryInspectId!)}
            >
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <CollapsibleDisclosure open={!collapsed}>
          <div className="dlv-body">
            <div
              className={isScrollableFiles ? 'dlv-list dlv-list-scroll thin-scroll' : 'dlv-list'}
              data-scrollable={isScrollableFiles || undefined}
            >
              {visibleFiles.map((file) => (
                <LedgerFileRow
                  key={file.path}
                  file={file}
                  selected={isSelectedAny(file.artifactIds)}
                  onInspectArtifact={onInspectArtifact}
                />
              ))}
            </div>
            {summary.files.length > maxCollapsedFiles ? (
              <button
                type="button"
                className="dlv-more-btn"
                aria-expanded={showAllFiles}
                onClick={() => setShowAllFiles((value) => !value)}
              >
                {showAllFiles ? '收起文件列表' : `展开其余 ${hiddenFileCount} 个文件`}
              </button>
            ) : null}
          </div>
        </CollapsibleDisclosure>
      </div>
    </section>
  )
}
