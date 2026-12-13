import { useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib'
import type { SessionArtifact, ToolStep } from '@/features/workbench'
import { summarizeTurnDeliverables } from '../state/deliverables'
import { FileTypeIcon } from './FileTypeIcon'
import { DiffStatsBadges, SmartPath } from './ProcessPrimitives'

const maxVisibleFiles = 5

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
  const [expanded, setExpanded] = useState(false)

  if (streaming) return null

  const summary = summarizeTurnDeliverables(messageId, steps, artifactsById)
  if (!summary.hasRenderableReceipt) return null

  const { files } = summary
  const hiddenCount = files.length > maxVisibleFiles ? files.length - maxVisibleFiles : 0
  const visibleFiles = hiddenCount > 0 && !expanded ? files.slice(0, maxVisibleFiles) : files

  return (
    <div
      data-slot="deliverables"
      role="region"
      aria-label="本轮文件修改"
      className="@container/dlv-wrap mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)] overflow-hidden rounded-[11px] border border-border bg-card"
    >
      <div
        data-slot="deliverables-header"
        className="flex min-w-0 items-center justify-between gap-2.5 py-2 ps-[13px] pe-[33px] text-xs font-medium text-muted-foreground"
      >
        <span className="min-w-0 truncate tabular-nums">修改了 {files.length} 个文件</span>
        <DiffStatsBadges
          stats={{ added: summary.totalAdded, removed: summary.totalRemoved }}
          truncated={summary.totalDiffTruncated}
          announce
        />
      </div>

      <ul
        data-slot="deliverables-list"
        data-scrollable={expanded && files.length > maxVisibleFiles ? 'true' : undefined}
        className={cn(
          'm-0 grid min-w-0 list-none gap-px px-[13px] pt-0.5 pb-2',
          expanded &&
            files.length > maxVisibleFiles &&
            'thin-scroll max-h-[280px] overflow-x-hidden overflow-y-auto',
        )}
      >
        {visibleFiles.map((file) => {
          const selected = Boolean(
            selectedArtifactId && file.artifactIds.includes(selectedArtifactId),
          )
          const stats =
            file.added > 0 || file.removed > 0
              ? { added: file.added, removed: file.removed }
              : undefined
          return (
            <li key={file.path} className="min-w-0">
              <button
                type="button"
                data-slot="deliverables-file-row"
                data-selected={selected || undefined}
                aria-pressed={selected}
                disabled={!onInspectArtifact}
                className={cn(
                  'process-dlv-row group/dlv flex min-h-[26px] w-[calc(100%+16px)] min-w-0 -mx-2 items-center justify-between gap-2 rounded-md px-2 py-0.5 text-start text-[12.5px] transition-colors duration-100 hover:bg-accent focus-visible:outline-offset-[-2px] disabled:cursor-default disabled:hover:bg-transparent',
                  selected && 'bg-selected hover:bg-selected',
                )}
                onClick={() => onInspectArtifact?.(file.latestArtifactId)}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="process-item-icon" aria-hidden="true">
                    <FileTypeIcon path={file.path} />
                  </span>
                  <SmartPath path={file.path} className="min-w-0 flex-1" />
                  {file.editCount > 1 ? (
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      ×{file.editCount}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-[7px]">
                  <DiffStatsBadges stats={stats} truncated={file.diffTruncated} />
                  <ArrowUpRight className="process-inspect-icon" aria-hidden="true" />
                </span>
              </button>
            </li>
          )
        })}
      </ul>

      {hiddenCount > 0 ? (
        <div className="border-t border-border px-[13px] py-1">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (
              <>
                <ChevronUp className="size-3.5 shrink-0" aria-hidden="true" />
                <span>收起文件列表</span>
              </>
            ) : (
              <>
                <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">展开其余 {hiddenCount} 个文件</span>
              </>
            )}
          </button>
        </div>
      ) : null}
    </div>
  )
}
