import { useState } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger, StatusBadge } from '@/components'
import { cn } from '@/lib'
import type { SessionArtifact, ToolStep } from '../state/artifacts'
import {
  summarizeTurnDeliverables,
  type DeliverableFile,
  type FileChangeKind,
} from '../state/deliverables'
import { DiffStatsBadges, FileActionIcon, SmartPath } from './ProcessPrimitives'
import { processCollapsibleContentClass } from './process-styles'

const maxCollapsedFiles = 5

const fileChangeLabels: Record<FileChangeKind, string> = {
  added: '新建',
  modified: '修改',
  deleted: '删除',
}

function StatusPill({ tone, label }: { tone: 'warning' | 'danger'; label: string }) {
  return (
    <StatusBadge tone={tone} compact>
      {tone === 'warning' ? (
        <span
          className="size-1.5 shrink-0 rounded-full bg-warning motion-safe:animate-status-pulse"
          aria-hidden="true"
        />
      ) : null}
      {label}
    </StatusBadge>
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
      data-slot={standalone ? 'deliverables-single' : 'deliverables-row'}
      className={cn(
        'group flex w-full max-w-full min-w-0 items-center border text-start transition-[background-color,border-color] duration-100 max-[600px]:min-h-9',
        standalone
          ? 'min-h-9 gap-2 rounded-lg border-border bg-muted px-2.5 py-1.5 hover:border-input hover:bg-accent'
          : 'min-h-[30px] gap-[7px] rounded-md border-transparent py-1 ps-1.5 pe-2 text-xs text-foreground hover:bg-accent',
        selected && 'border-primary-text/25 bg-primary-soft',
        rowTone === 'warning' && 'border-warning-border bg-warning-soft',
      )}
      data-tone={rowTone}
      data-selected={selected || undefined}
      aria-pressed={selected}
      onClick={() => onInspectArtifact(file.latestArtifactId)}
    >
      <span
        data-slot="deliverables-icon-slot"
        className="inline-grid size-4 shrink-0 place-items-center"
        title={fileChangeLabels[file.changeKind]}
      >
        <FileActionIcon
          action={file.changeKind}
          data-slot="deliverables-file-icon"
          className="size-[15px]"
        />
      </span>
      <span data-slot="deliverables-row-main" className="flex min-w-0 flex-1 items-center gap-1.5">
        <SmartPath path={file.path} />
        {file.editCount > 1 ? (
          <span
            className="shrink-0 rounded-sm bg-accent px-1 font-mono text-[11px] leading-4 text-muted-foreground tabular-nums"
            title={`本轮共修改 ${file.editCount} 次`}
          >
            ×{file.editCount}
          </span>
        ) : null}
      </span>
      <span className="ms-auto inline-flex max-w-[54%] min-w-0 shrink-0 items-center gap-[7px]">
        {rowTone !== 'neutral' ? (
          <StatusPill tone={rowTone} label={rowTone === 'warning' ? '待审批' : '失败'} />
        ) : null}
        <DiffStatsBadges
          stats={{ added: file.added, removed: file.removed }}
          truncated={file.diffTruncated}
        />
        <span
          className="inline-flex shrink-0 items-center text-muted-foreground opacity-45 transition-[opacity,color] duration-100 group-hover:text-primary-text group-hover:opacity-100 group-data-[selected=true]:text-primary-text group-data-[selected=true]:opacity-100"
          aria-hidden="true"
        >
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
      <div
        data-slot="deliverables"
        className="@container/dlv-wrap mt-3.5 min-w-0 first:mt-0"
        role="region"
        aria-label="文件修改"
      >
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
    <section
      data-slot="deliverables"
      className="@container/dlv-wrap mt-3.5 min-w-0 first:mt-0"
      aria-label="文件修改"
    >
      <Collapsible
        open={!collapsed}
        onOpenChange={(next) => setCollapsed(!next)}
        data-slot="deliverables-card"
        className={cn(
          'min-w-0 overflow-hidden rounded-lg border bg-card',
          summary.overallTone === 'warning' ? 'border-warning-border' : 'border-border',
        )}
        data-tone={summary.overallTone}
        data-collapsed={collapsed}
      >
        <div
          data-slot="deliverables-head"
          className={cn(
            'flex min-h-9 items-center justify-between gap-2.5 border-b bg-accent py-[5px] ps-3 pe-2 max-[600px]:min-h-9',
            collapsed ? 'border-b-transparent' : 'border-b-border',
          )}
        >
          <CollapsibleTrigger
            data-slot="deliverables-toggle"
            className="group flex min-w-0 flex-1 items-center gap-2 text-start text-xs text-muted-foreground transition-colors duration-100 hover:text-foreground"
          >
            <ChevronRight
              data-slot="deliverables-chevron"
              className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none group-aria-expanded:rotate-90"
              aria-hidden="true"
            />
            <span
              data-slot="deliverables-summary"
              className="flex min-w-0 flex-wrap items-center gap-2"
            >
              <span className="inline-flex items-center gap-[5px] whitespace-nowrap text-muted-foreground tabular-nums">
                <span className="font-medium text-foreground">{summary.files.length} 个文件</span>
                <DiffStatsBadges
                  stats={{ added: summary.totalAdded, removed: summary.totalRemoved }}
                  truncated={summary.totalDiffTruncated}
                />
              </span>
              {summary.pendingCount > 0 ? (
                <StatusPill tone="warning" label={`${summary.pendingCount} 项待审批`} />
              ) : null}
            </span>
          </CollapsibleTrigger>

          {summary.primaryInspectId ? (
            <button
              type="button"
              className="inline-grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-primary-text"
              aria-label="在随行审阅台查看"
              title="在随行审阅台查看"
              onClick={() => onInspectArtifact(summary.primaryInspectId!)}
            >
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <CollapsibleContent className={processCollapsibleContentClass}>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] bg-card px-1 py-[5px]">
            <div
              data-slot="deliverables-list"
              className={cn(
                'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px',
                isScrollableFiles &&
                  'thin-scroll max-h-[min(300px,42dvh)] overflow-y-auto border-b border-border pb-1 [scrollbar-gutter:stable]',
              )}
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
                data-slot="deliverables-more"
                className="mt-0.5 flex h-[26px] w-full items-center justify-center gap-1 rounded-md text-xs font-medium text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
                aria-expanded={showAllFiles}
                onClick={() => setShowAllFiles((value) => !value)}
              >
                {showAllFiles ? '收起文件列表' : `展开其余 ${hiddenFileCount} 个文件`}
              </button>
            ) : null}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
