import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import type { Run } from '@/api'
import { Button, Spinner, StatusDot } from '@/components'
import { cn } from '@/lib'
import { parseDiffHunks } from '../diff'
import {
  fileApprovalLabels,
  fileChangeVerb,
  isFileChangeArtifact,
  isFileMutationTool,
  toolLabels,
  type ApprovalDecision,
  type SessionArtifact,
  type ToolStep,
} from '../state/artifacts'
import { formatCommandSummary } from '../state/process'
import { FileTypeIcon } from './FileTypeIcon'
import { ApprovalActionButtons } from './InspectorArtifactNav'
import { DiffStatsBadges, ProcessCommandIcon, ProcessMcpIcon, SmartPath } from './ProcessPrimitives'

const maxInlineDiffLines = 4

interface MiniDiffPreview {
  lines: Array<{ marker: ' ' | '−' | '+'; text: string; oldNumber?: number; number?: number }>
  totalLines: number
  truncated: boolean
}

function buildMiniDiffPreview(
  diff: string | undefined,
  diffTruncated = false,
): MiniDiffPreview | null {
  if (!diff) return null
  const hunks = parseDiffHunks(diff, diffTruncated)
  const allRows = hunks.flatMap((hunk) => hunk.rows)
  if (!allRows.length) return null
  const firstChange = allRows.findIndex((row) => row.marker !== ' ')
  const start = firstChange > 1 ? firstChange - 1 : 0
  const slice = allRows.slice(start, start + maxInlineDiffLines)
  return {
    lines: slice,
    totalLines: allRows.length,
    truncated: diffTruncated || start + slice.length < allRows.length,
  }
}

function resolveApproveActionLabel(step: ToolStep, artifact?: SessionArtifact): string {
  if (step.tool === 'run_command') return '批准并执行'
  if (step.tool === 'acp_tool') return '批准并继续'
  if (step.tool === 'mcp_tool') return '批准并调用'
  if (isFileMutationTool(step.tool)) return fileApprovalLabels[step.tool].confirm
  if (isFileChangeArtifact(artifact) && artifact.fileChangeKind === 'added') {
    return fileApprovalLabels.create_file.confirm
  }
  if (isFileChangeArtifact(artifact) && artifact.fileChangeKind === 'deleted') {
    return fileApprovalLabels.delete_file.confirm
  }
  return fileApprovalLabels.edit_file.confirm
}

export function ProcessApprovalPreview({
  artifactId,
  step,
  artifact,
  onInspectArtifact,
}: {
  artifactId: string
  step: ToolStep
  artifact?: SessionArtifact | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const [diffOpen, setDiffOpen] = useState(true)
  const approval = step.approval

  const isFileChange = isFileChangeArtifact(artifact) || isFileMutationTool(step.tool)
  const diffText =
    artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
      ? artifact.diff
      : approval && 'diff' in approval
        ? approval.diff
        : step.appliedDiff
  const diffTruncated = Boolean(
    artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
      ? artifact.diffTruncated
      : step.diffTruncated,
  )
  const miniDiff = useMemo(
    () => (diffText ? buildMiniDiffPreview(diffText, diffTruncated) : null),
    [diffText, diffTruncated],
  )

  const command =
    artifact?.kind === 'command'
      ? artifact.command
      : approval && 'program' in approval
        ? approval
        : step.command

  if (step.tool === 'run_command') {
    const commandText = formatCommandSummary(command) ?? artifact?.title ?? '执行命令'
    const cwd = step.path && step.path !== '.' ? step.path : '工作区根目录'
    const viaHint =
      command?.via === 'cmd_script'
        ? '通过 cmd.exe 受控执行'
        : command?.via === 'node_shim'
          ? '本机 Node 直接执行'
          : undefined
    return (
      <div className="process-approval-panel" data-kind="command">
        <div className="process-cmd-approval-row">
          <span className="process-item-icon mt-px text-warning-text" aria-hidden="true">
            <ProcessCommandIcon className="size-3.5" />
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="shrink-0 text-foreground">运行</span>
              <code className="min-w-0 font-mono text-xs whitespace-pre-wrap text-foreground wrap-anywhere">
                {commandText}
              </code>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-[1.45] text-muted-foreground">
              <span>工作目录：{cwd}</span>
              {viaHint ? <span>· {viaHint}</span> : null}
              {onInspectArtifact ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors duration-100 hover:text-foreground"
                  onClick={() => onInspectArtifact(artifactId)}
                >
                  <span>详情</span>
                  <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (isFileChange) {
    const path =
      (isFileChangeArtifact(artifact) ? artifact.path : undefined) ??
      step.path ??
      toolLabels[step.tool]
    const diffStats =
      artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
        ? artifact.diffStats
        : undefined
    const verb = fileChangeVerb(step.tool, artifact)

    return (
      <div className="process-approval-panel" data-kind="file">
        <button
          type="button"
          className="process-item-row process-approval-row"
          aria-expanded={miniDiff ? diffOpen : undefined}
          onClick={() => {
            if (miniDiff) setDiffOpen((open) => !open)
            else onInspectArtifact?.(artifactId)
          }}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="process-item-icon" aria-hidden="true">
              <FileTypeIcon path={path} />
            </span>
            <span className="shrink-0 text-foreground">{verb}</span>
            <SmartPath path={path} className="min-w-0 flex-1" />
          </span>
          <span className="flex shrink-0 items-center gap-[7px]">
            <DiffStatsBadges stats={diffStats} truncated={diffTruncated} />
            {miniDiff ? (
              <ChevronRight className="process-chev" aria-hidden="true" />
            ) : onInspectArtifact ? (
              <ArrowUpRight className="process-inspect-icon" aria-hidden="true" />
            ) : (
              <span className="w-[13px] shrink-0" aria-hidden="true" />
            )}
          </span>
        </button>

        {miniDiff && diffOpen ? (
          <div className="process-diff-box" data-slot="process-mini-diff">
            <div className="grid min-w-0 py-0.5">
              {miniDiff.lines.map((row, index) => (
                <div
                  key={index}
                  className="process-mini-diff-line grid min-w-0 grid-cols-[3ch_1.4ch_minmax(0,1fr)] gap-1.5 px-2 py-px font-mono text-[11px] leading-[1.56]"
                  data-change={row.marker}
                >
                  <span className="text-end text-muted-foreground/70 tabular-nums select-none">
                    {row.number ?? row.oldNumber ?? ''}
                  </span>
                  <span className="text-center font-semibold select-none">
                    {row.marker === ' ' ? '' : row.marker}
                  </span>
                  <span className="min-w-0 truncate whitespace-pre">{row.text || ' '}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border bg-secondary px-2.5 py-[3px] text-[11px] text-muted-foreground">
              <span className="tabular-nums">
                {miniDiff.truncated
                  ? `${miniDiff.lines.length} / ${miniDiff.totalLines} 行`
                  : `共 ${miniDiff.totalLines} 行`}
                {step.createDirs?.length ? ` · 新建目录 ${step.createDirs.length} 个` : ''}
              </span>
              {onInspectArtifact ? (
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
                  onClick={() => onInspectArtifact(artifactId)}
                >
                  <span>完整补丁</span>
                  <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  // MCP or non-diff ACP approval
  const isAcp = step.tool === 'acp_tool'
  const mcpMeta =
    artifact?.kind === 'mcp'
      ? artifact.mcp
      : approval && 'mcp' in approval
        ? approval.mcp
        : step.mcp
  const acpMeta =
    artifact?.kind === 'acp'
      ? artifact.acp
      : approval && 'acp' in approval
        ? approval.acp
        : step.acp
  const targetLabel = isAcp
    ? acpMeta
      ? `${acpMeta.profileName} / ${acpMeta.title}`
      : (artifact?.title ?? toolLabels[step.tool])
    : mcpMeta
      ? `${mcpMeta.serverName} / ${mcpMeta.toolName}`
      : (artifact?.title ?? toolLabels[step.tool])
  const previewText = isAcp ? acpMeta?.inputPreview : mcpMeta?.argsPreview

  return (
    <div className="process-approval-panel" data-kind="tool">
      <div className="process-cmd-approval-row">
        <span className="process-item-icon mt-px text-warning-text" aria-hidden="true">
          <ProcessMcpIcon className="size-3.5" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <div className="flex min-w-0 items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="shrink-0 text-foreground">调用</span>
              <code
                className="min-w-0 truncate font-mono text-xs text-foreground"
                title={targetLabel}
              >
                {targetLabel}
              </code>
            </span>
            {onInspectArtifact ? (
              <button
                type="button"
                className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground transition-colors duration-100 hover:text-foreground"
                onClick={() => onInspectArtifact(artifactId)}
              >
                <span>详情</span>
                <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {previewText ? (
            <pre className="m-0 max-h-[68px] overflow-hidden rounded-md border border-border bg-muted px-2 py-1 font-mono text-[11px] leading-[1.45] whitespace-pre-wrap text-muted-foreground wrap-anywhere">
              <code>{previewText}</code>
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function ProcessApprovalFooter({
  step,
  artifact,
  inspectorFocused,
  recovering,
  decideApproval,
  onVisibilityChange,
}: {
  step: ToolStep
  artifact?: SessionArtifact | undefined
  inspectorFocused: boolean
  recovering?: Run['status'] | undefined
  decideApproval?: ApprovalDecision | undefined
  onVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const footerRef = useRef<HTMLDivElement>(null)
  const approvalId = step.approval?.id

  useEffect(() => {
    if (!onVisibilityChange) return
    const element = footerRef.current
    if (!element || typeof IntersectionObserver === 'undefined') {
      onVisibilityChange(true)
      return () => onVisibilityChange(true)
    }
    const scrollRoot = element.closest<HTMLElement>('[data-slot="messages-scroll"]')
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) onVisibilityChange(entry.isIntersecting)
      },
      { root: scrollRoot, threshold: 0.1 },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      onVisibilityChange(true)
    }
  }, [onVisibilityChange, inspectorFocused, approvalId])

  const acpOptions =
    artifact?.kind === 'acp'
      ? artifact.approvalOptions
      : step.approval && 'options' in step.approval
        ? step.approval.options
        : undefined
  const approveLabel = resolveApproveActionLabel(step, artifact)

  return (
    <div
      ref={footerRef}
      data-slot="process-inline-approval"
      role="region"
      aria-label="待审批操作"
      className="process-active-approval-foot"
    >
      <div className="flex min-w-0 items-center gap-2 text-xs">
        {recovering ? (
          <Spinner className="size-3.5 shrink-0 text-warning-text" aria-hidden="true" />
        ) : (
          <StatusDot kind="warn" pulse={!inspectorFocused} />
        )}
        <span
          className={cn(
            'truncate font-medium',
            inspectorFocused ? 'text-muted-foreground' : 'text-warning-text',
          )}
        >
          {recovering
            ? '正在重连… 审批已暂停'
            : inspectorFocused
              ? '审阅台正聚焦待审批项'
              : '等待确认'}
        </span>
      </div>

      {!inspectorFocused && !recovering ? (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {acpOptions?.length ? (
            <ApprovalActionButtons
              acpOptions={acpOptions}
              approveLabel={approveLabel}
              compact
              decideApproval={decideApproval}
            />
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-[26px] rounded-[7px] px-2.5 text-xs font-medium"
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('reject')}
              >
                拒绝
              </Button>
              <Button
                type="button"
                size="xs"
                className="h-[26px] rounded-[7px] px-2.5 text-xs font-medium"
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('approve')}
              >
                {approveLabel}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
