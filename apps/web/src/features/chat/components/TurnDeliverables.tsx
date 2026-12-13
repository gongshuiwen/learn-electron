import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, ChevronRight, CircleAlert, ShieldCheck } from 'lucide-react'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  StatusBadge,
  StatusDot,
} from '@/components'
import { cn } from '@/lib'
import type { SessionArtifact, ToolStep } from '../state/artifacts'
import {
  summarizeTurnDeliverables,
  type DeliverableCommand,
  type DeliverableFile,
  type FileChangeKind,
} from '../state/deliverables'
import { formatDuration } from '../state/process'
import { DiffStatsBadges, FileActionIcon, ProcessCommandIcon, SmartPath } from './ProcessPrimitives'
import { processCollapsibleContentClass, processDurationClass } from './process-styles'

const maxCollapsedFiles = 5

const fileChangeLabels: Record<FileChangeKind, string> = {
  added: '新建',
  modified: '修改',
  deleted: '删除',
}

function StatusPill({ tone, label }: { tone: 'warning' | 'danger' | 'success'; label: string }) {
  return (
    <StatusBadge tone={tone} compact>
      {tone === 'warning' ? <StatusDot kind="warn" pulse /> : null}
      {tone === 'success' ? <Check className="size-3 shrink-0" aria-hidden="true" /> : null}
      {label}
    </StatusBadge>
  )
}

function rowClass(
  tone: 'neutral' | 'warning' | 'danger' | 'success',
  selected: boolean,
  standalone = false,
) {
  return cn(
    'group flex w-full max-w-full min-w-0 items-center border text-start transition-[background-color,border-color] duration-100 pointer-coarse:min-h-9',
    standalone
      ? 'min-h-9 gap-2 rounded-lg border-border bg-muted px-2.5 py-1.5 hover:border-input hover:bg-accent'
      : 'min-h-[30px] gap-[7px] rounded-md border-transparent py-1 ps-1.5 pe-2 text-xs text-foreground hover:bg-accent',
    selected && 'border-input bg-selected',
    tone === 'warning' && 'border-warning-border bg-warning-soft',
    !standalone && tone === 'danger' && 'border-destructive-border/60 bg-destructive-soft/45',
  )
}

function RepeatBadge({ count, title }: { count: number; title: string }) {
  if (count <= 1) return null
  return (
    <span
      className="shrink-0 rounded-sm bg-accent px-1 font-mono text-xs leading-4 text-muted-foreground tabular-nums"
      title={title}
    >
      ×{count}
    </span>
  )
}

function RowTail({ standalone = false, children }: { standalone?: boolean; children: ReactNode }) {
  return (
    <span className="ms-auto inline-flex max-w-[54%] min-w-0 shrink-0 items-center gap-[7px]">
      {children}
      <span
        className="inline-flex shrink-0 items-center text-muted-foreground opacity-45 transition-[opacity,color] duration-100 group-hover:text-primary-text group-hover:opacity-100 group-data-[selected=true]:text-primary-text group-data-[selected=true]:opacity-100"
        aria-hidden="true"
      >
        <ArrowUpRight className={standalone ? 'size-3.5 shrink-0' : 'size-3 shrink-0'} />
      </span>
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
      data-slot={standalone ? 'deliverables-single' : 'deliverables-row'}
      className={rowClass(rowTone, selected, standalone)}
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
        <RepeatBadge count={file.editCount} title={`本轮共修改 ${file.editCount} 次`} />
      </span>
      <RowTail standalone={standalone}>
        {rowTone !== 'neutral' ? (
          <StatusPill tone={rowTone} label={rowTone === 'warning' ? '待审批' : '失败'} />
        ) : null}
        <DiffStatsBadges
          stats={{ added: file.added, removed: file.removed }}
          truncated={file.diffTruncated}
        />
      </RowTail>
    </button>
  )
}

function VerificationRow({
  command,
  selected,
  onInspectArtifact,
}: {
  command: DeliverableCommand
  selected: boolean
  onInspectArtifact: (id: string) => void
}) {
  const rowTone =
    command.status === 'waiting_approval'
      ? 'warning'
      : command.status === 'failed'
        ? 'danger'
        : 'success'
  const duration = formatDuration(command.durationMs)
  const pillLabel =
    command.status === 'waiting_approval'
      ? '待审批'
      : command.status === 'failed'
        ? '失败'
        : command.recovered
          ? '自愈通过'
          : '通过'
  return (
    <button
      type="button"
      data-slot="deliverables-verification-row"
      className={rowClass(rowTone, selected)}
      data-tone={rowTone}
      data-selected={selected || undefined}
      aria-pressed={selected}
      onClick={() => onInspectArtifact(command.latestArtifactId)}
    >
      <span
        data-slot="deliverables-icon-slot"
        className={cn(
          'inline-grid size-4 shrink-0 place-items-center',
          rowTone === 'danger'
            ? 'text-destructive-text'
            : rowTone === 'warning'
              ? 'text-warning'
              : 'text-success',
        )}
        aria-hidden="true"
      >
        {rowTone === 'danger' ? (
          <CircleAlert className="size-3.5 shrink-0" />
        ) : (
          <ProcessCommandIcon className="size-3.5 shrink-0" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="min-w-0 truncate font-mono text-foreground" title={command.title}>
          {command.label}
        </span>
        <RepeatBadge count={command.attemptCount} title={`共运行 ${command.attemptCount} 次`} />
      </span>
      <RowTail>
        <StatusPill tone={rowTone} label={pillLabel} />
        {duration ? <span className={processDurationClass}>{duration}</span> : null}
      </RowTail>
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
  if (!summary.hasRenderableReceipt) return null

  const isSelectedAny = (artifactIds: readonly string[]) =>
    selectedArtifactId !== undefined && artifactIds.includes(selectedArtifactId)

  // Only superseded operations with zero effective file edits or unresolved failures: quiet 1-line reassurance strip.
  if (
    summary.files.length === 0 &&
    summary.unresolvedFailureCount === 0 &&
    summary.supersededCount > 0
  ) {
    return (
      <div
        data-slot="deliverables"
        className="@container/dlv-wrap mt-3 min-w-0 first:mt-0"
        role="region"
        aria-label="本轮交付与验证凭据"
      >
        <div
          data-slot="deliverables-superseded-note"
          className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground"
        >
          <ShieldCheck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 truncate tabular-nums">
            另有 {summary.supersededCount} 项原计划操作已按插话取消，未写入工作区
          </span>
        </div>
      </div>
    )
  }

  // Single file with no verification commands and no superseded note: auto-degrade to headerless compact bar.
  if (
    summary.files.length === 1 &&
    summary.verifications.length === 0 &&
    summary.supersededCount === 0
  ) {
    const file = summary.files[0]!
    return (
      <div
        data-slot="deliverables"
        className="@container/dlv-wrap mt-3.5 min-w-0 first:mt-0"
        role="region"
        aria-label="本轮交付与验证凭据"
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
      aria-label="本轮交付与验证凭据"
    >
      <Collapsible
        open={!collapsed}
        onOpenChange={(next) => setCollapsed(!next)}
        data-slot="deliverables-card"
        className={cn(
          'min-w-0 overflow-hidden rounded-lg border bg-card',
          summary.overallTone === 'warning'
            ? 'border-warning-border'
            : summary.overallTone === 'danger'
              ? 'border-destructive-border'
              : 'border-border',
        )}
        data-tone={summary.overallTone}
        data-collapsed={collapsed}
      >
        <div
          data-slot="deliverables-head"
          className={cn(
            'flex min-h-9 items-center justify-between gap-2.5 border-b bg-accent py-[5px] ps-3 pe-2',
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
              {summary.files.length > 0 ? (
                <span className="inline-flex items-center gap-[5px] whitespace-nowrap text-muted-foreground tabular-nums">
                  <span className="font-medium text-foreground">{summary.files.length} 个文件</span>
                  <DiffStatsBadges
                    stats={{ added: summary.totalAdded, removed: summary.totalRemoved }}
                    truncated={summary.totalDiffTruncated}
                  />
                </span>
              ) : null}
              {summary.verifications.length > 0 ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground tabular-nums">
                  {summary.files.length > 0 ? <span aria-hidden="true">·</span> : null}
                  <span
                    className={cn(
                      'font-medium',
                      summary.verifications.some((cmd) => cmd.status === 'failed')
                        ? 'text-destructive-text'
                        : 'text-foreground',
                    )}
                  >
                    {summary.verifications.length} 项验证
                  </span>
                </span>
              ) : null}
              {summary.pendingCount > 0 ? (
                <StatusPill tone="warning" label={`${summary.pendingCount} 项待审批`} />
              ) : null}
            </span>
          </CollapsibleTrigger>

          {summary.primaryInspectId ? (
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-primary-text"
              aria-label="在随行审阅台查看"
              title="在随行审阅台查看"
              onClick={() => onInspectArtifact(summary.primaryInspectId!)}
            >
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Button>
          ) : null}
        </div>

        <CollapsibleContent className={processCollapsibleContentClass}>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] bg-card px-1 py-[5px]">
            {summary.files.length > 0 ? (
              <>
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
                  <Button
                    variant="ghost"
                    size="xs"
                    data-slot="deliverables-more"
                    className="mt-0.5 h-[26px] w-full rounded-md text-muted-foreground hover:text-foreground"
                    aria-expanded={showAllFiles}
                    onClick={() => setShowAllFiles((value) => !value)}
                  >
                    {showAllFiles ? '收起文件列表' : `展开其余 ${hiddenFileCount} 个文件`}
                  </Button>
                ) : null}
              </>
            ) : null}

            {summary.verifications.length > 0 ? (
              <div
                data-slot="deliverables-verifications"
                className={cn(
                  'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px',
                  summary.files.length > 0 && 'mt-1 border-t border-border pt-1',
                )}
              >
                {summary.verifications.map((command) => (
                  <VerificationRow
                    key={command.key}
                    command={command}
                    selected={isSelectedAny(command.artifactIds)}
                    onInspectArtifact={onInspectArtifact}
                  />
                ))}
              </div>
            ) : null}

            {summary.supersededCount > 0 ? (
              <div
                data-slot="deliverables-superseded-note"
                className={cn(
                  'flex min-w-0 items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground',
                  (summary.files.length > 0 || summary.verifications.length > 0) &&
                    'mt-1 border-t border-dashed border-border pt-1.5',
                )}
              >
                <ShieldCheck className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                <span className="min-w-0 truncate tabular-nums">
                  另有 {summary.supersededCount} 项原计划操作已按插话取消，未写入工作区
                </span>
              </div>
            ) : null}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
