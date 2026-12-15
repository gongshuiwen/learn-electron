import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import type { Run } from '@/api'
import { Button, Spinner, StatusDot } from '@/components'
import { cn, parseDiffHunks } from '@/lib'
import {
  ApprovalActionButtons,
  fileApprovalLabels,
  fileChangeVerb,
  isAcpCommandStep,
  isFileChangeArtifact,
  isFileMutationTool,
  toolLabels,
  type ApprovalDecision,
  type SessionArtifact,
  type ToolStep,
} from '@/features/workbench'
import { formatCommandSummary } from '../state/process'
import { FileTypeIcon } from './FileTypeIcon'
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
  if (
    step.tool === 'run_command' ||
    artifact?.presentation === 'command' ||
    isAcpCommandStep(step)
  ) {
    return '批准并执行'
  }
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

function InspectLinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="inline-flex shrink-0 items-center gap-0.5 rounded-sm px-1 py-0.5 text-[11px] text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
      onClick={onClick}
    >
      <span>{label}</span>
      <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
    </button>
  )
}

function ProcessApprovalFooter({
  step,
  artifact,
  inspectorFocused,
  recovering,
  decideApproval,
  onVisibilityChange,
  metaText,
  inspectLink,
}: {
  step: ToolStep
  artifact?: SessionArtifact | undefined
  inspectorFocused: boolean
  recovering?: Run['status'] | undefined
  decideApproval?: ApprovalDecision | undefined
  onVisibilityChange?: ((visible: boolean) => void) | undefined
  metaText?: string | undefined
  inspectLink?: { label: string; onClick: () => void } | undefined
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
  const showActions = !inspectorFocused && !recovering

  return (
    <div
      ref={footerRef}
      data-slot="process-inline-approval"
      role="region"
      aria-label="待审批操作"
      className="process-approval-foot"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        <span className="inline-flex min-w-0 items-center gap-1.5">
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
                ? '工作台正聚焦待审批项'
                : '等待确认'}
          </span>
        </span>
        {metaText ? (
          <span className="min-w-0 truncate text-[11px] text-muted-foreground tabular-nums">
            {metaText}
          </span>
        ) : null}
        {showActions && inspectLink ? (
          <InspectLinkButton label={inspectLink.label} onClick={inspectLink.onClick} />
        ) : null}
      </div>

      {showActions ? (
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
      ) : inspectLink ? (
        <InspectLinkButton label={inspectLink.label} onClick={inspectLink.onClick} />
      ) : null}
    </div>
  )
}

interface ApprovalPresentation {
  kind: 'file' | 'command' | 'tool'
  icon: ReactNode
  verb: string
  target: ReactNode
  multilineRow?: boolean | undefined
  trailing?: ReactNode | undefined
  preview?: ReactNode | undefined
  metaText?: string | undefined
  inspectLabel?: string | undefined
}

function resolveApprovalPresentation({
  step,
  artifact,
  miniDiff,
  diffTruncated,
}: {
  step: ToolStep
  artifact?: SessionArtifact | undefined
  miniDiff: MiniDiffPreview | null
  diffTruncated: boolean
}): ApprovalPresentation {
  const approval = step.approval

  if (step.tool === 'run_command') {
    const command =
      artifact?.kind === 'command'
        ? artifact.command
        : approval && 'program' in approval
          ? approval
          : step.command
    const commandText = formatCommandSummary(command) ?? artifact?.title ?? '执行命令'
    const cwd = step.path && step.path !== '.' ? step.path : '工作区根目录'
    const viaHint =
      command?.via === 'cmd_script'
        ? '通过 cmd.exe 受控执行'
        : command?.via === 'node_shim'
          ? '本机 Node 直接执行'
          : undefined

    return {
      kind: 'command',
      icon: <ProcessCommandIcon className="size-3.5" />,
      verb: '运行',
      target: (
        <code className="min-w-0 font-mono text-xs whitespace-pre-wrap text-foreground wrap-anywhere">
          {commandText}
        </code>
      ),
      multilineRow: true,
      metaText: viaHint ? `工作目录：${cwd} · ${viaHint}` : `工作目录：${cwd}`,
      inspectLabel: '详情',
    }
  }

  if (isFileChangeArtifact(artifact) || isFileMutationTool(step.tool)) {
    const path =
      (isFileChangeArtifact(artifact) ? artifact.path : undefined) ??
      step.path ??
      toolLabels[step.tool]
    const diffStats =
      artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
        ? artifact.diffStats
        : undefined
    const dirHint = step.createDirs?.length ? `新建目录 ${step.createDirs.length} 个` : undefined
    const lineHint = miniDiff
      ? miniDiff.truncated
        ? `${miniDiff.lines.length} / ${miniDiff.totalLines} 行`
        : `共 ${miniDiff.totalLines} 行`
      : undefined
    const metaText = [lineHint, dirHint].filter(Boolean).join(' · ') || undefined

    return {
      kind: 'file',
      icon: <FileTypeIcon path={path} />,
      verb: fileChangeVerb(step.tool, artifact),
      target: <SmartPath path={path} className="min-w-0 flex-1" />,
      trailing: <DiffStatsBadges stats={diffStats} truncated={diffTruncated} />,
      preview: miniDiff ? (
        <div className="bg-muted py-1" data-slot="process-mini-diff">
          {miniDiff.lines.map((row, index) => (
            <div
              key={index}
              className="process-mini-diff-line grid min-w-0 grid-cols-[3ch_1.4ch_minmax(0,1fr)] gap-1.5 px-2.5 py-px font-mono text-[11px] leading-[1.56]"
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
      ) : undefined,
      metaText,
      inspectLabel: miniDiff ? '完整补丁' : '详情',
    }
  }

  const isAcp = step.tool === 'acp_tool'
  const isAcpCommand = isAcp && (artifact?.presentation === 'command' || isAcpCommandStep(step))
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
      ? isAcpCommand
        ? acpMeta.title
        : `${acpMeta.profileName} / ${acpMeta.title}`
      : (artifact?.title ?? toolLabels[step.tool])
    : mcpMeta
      ? `${mcpMeta.serverName} / ${mcpMeta.toolName}`
      : (artifact?.title ?? toolLabels[step.tool])
  const previewText = isAcp ? acpMeta?.inputPreview : mcpMeta?.argsPreview

  return {
    kind: isAcpCommand ? 'command' : 'tool',
    icon: isAcpCommand ? (
      <ProcessCommandIcon className="size-3.5" />
    ) : (
      <ProcessMcpIcon className="size-3.5" />
    ),
    verb: isAcpCommand ? '运行' : '调用',
    target: (
      <code className="min-w-0 truncate font-mono text-xs text-foreground" title={targetLabel}>
        {targetLabel}
      </code>
    ),
    preview: previewText ? (
      <pre className="thin-scroll m-0 max-h-[140px] overflow-y-auto overscroll-contain bg-muted px-2.5 py-1.5 font-mono text-[11px] leading-[1.56] whitespace-pre-wrap text-muted-foreground wrap-anywhere">
        <code>{previewText}</code>
      </pre>
    ) : undefined,
    inspectLabel: '详情',
  }
}

export function ProcessInlineApproval({
  artifactId,
  step,
  artifact,
  inspectorFocused,
  recovering,
  decideApproval,
  onInspectArtifact,
  onVisibilityChange,
}: {
  artifactId: string
  step: ToolStep
  artifact?: SessionArtifact | undefined
  inspectorFocused: boolean
  recovering?: Run['status'] | undefined
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onVisibilityChange?: ((visible: boolean) => void) | undefined
}) {
  const [previewOpen, setPreviewOpen] = useState(true)
  const onInspect = onInspectArtifact ? () => onInspectArtifact(artifactId) : undefined

  const diffText =
    artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
      ? artifact.diff
      : step.approval && 'diff' in step.approval
        ? step.approval.diff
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

  const {
    kind,
    icon,
    verb,
    target,
    multilineRow = false,
    trailing,
    preview,
    metaText,
    inspectLabel,
  } = resolveApprovalPresentation({ step, artifact, miniDiff, diffTruncated })
  const hasPreview = Boolean(preview)

  const rowMain = (
    <span
      className={cn('flex min-w-0 flex-1 gap-1.5', multilineRow ? 'items-start' : 'items-center')}
    >
      <span className={cn('process-item-icon', multilineRow && 'mt-0.5')} aria-hidden="true">
        {icon}
      </span>
      <span
        className={cn(
          'flex min-w-0 flex-1 gap-1.5',
          multilineRow ? 'items-baseline' : 'items-center',
        )}
      >
        <span className="shrink-0 text-foreground">{verb}</span>
        {target}
      </span>
    </span>
  )

  const rowEnd = (
    <span className={cn('flex shrink-0 items-center gap-[7px]', multilineRow && 'mt-0.5')}>
      {trailing}
      {hasPreview ? (
        <ChevronRight className="process-chev" aria-hidden="true" />
      ) : onInspect ? (
        <ArrowUpRight className="process-inspect-icon" aria-hidden="true" />
      ) : (
        <span className="w-[13px] shrink-0" aria-hidden="true" />
      )}
    </span>
  )

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]" data-kind={kind}>
      {hasPreview || onInspect ? (
        <button
          type="button"
          className={cn('process-item-row', multilineRow && 'items-start')}
          data-slot="process-approval-row"
          aria-expanded={hasPreview ? previewOpen : undefined}
          onClick={() => {
            if (hasPreview) setPreviewOpen((open) => !open)
            else onInspect?.()
          }}
        >
          {rowMain}
          {rowEnd}
        </button>
      ) : (
        <div
          className={cn('process-item-row', multilineRow && 'items-start')}
          data-slot="process-approval-row"
        >
          {rowMain}
          {rowEnd}
        </div>
      )}

      <div className="process-approval-card" data-slot="process-approval-card">
        {hasPreview && previewOpen ? preview : null}
        <ProcessApprovalFooter
          step={step}
          artifact={artifact}
          inspectorFocused={inspectorFocused}
          recovering={recovering}
          decideApproval={decideApproval}
          onVisibilityChange={onVisibilityChange}
          metaText={metaText}
          inspectLink={
            onInspect && inspectLabel ? { label: inspectLabel, onClick: onInspect } : undefined
          }
        />
      </div>
    </div>
  )
}
