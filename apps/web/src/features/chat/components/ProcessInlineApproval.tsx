import { useEffect, useMemo, useRef } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Run } from '@/api'
import { Button, Spinner, StatusDot } from '@/components'
import { parseDiffHunks } from '../diff'
import {
  fileApprovalLabels,
  isFileChangeArtifact,
  isFileMutationTool,
  toolLabels,
  type ApprovalDecision,
  type SessionArtifact,
  type ToolStep,
} from '../state/artifacts'
import { formatCommandSummary } from '../state/process'
import { ApprovalActionButtons } from './InspectorArtifactNav'
import {
  DiffStatsBadges,
  FileActionIcon,
  ProcessCommandIcon,
  ProcessMcpIcon,
  SmartPath,
} from './ProcessPrimitives'

const maxInlineDiffLines = 8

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
  // Prioritize changed lines when diff starts with lots of context.
  const firstChange = allRows.findIndex((row) => row.marker !== ' ')
  const start = firstChange > 2 ? firstChange - 1 : 0
  const slice = allRows.slice(start, start + maxInlineDiffLines)
  return {
    lines: slice,
    totalLines: allRows.length,
    truncated: diffTruncated || start + slice.length < allRows.length,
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
  const cardRef = useRef<HTMLDivElement>(null)
  const approval = step.approval

  useEffect(() => {
    if (!onVisibilityChange) return
    const element = cardRef.current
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
      {
        root: scrollRoot,
        threshold: 0.1,
      },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      onVisibilityChange(true)
    }
  }, [onVisibilityChange, inspectorFocused, approval?.id])

  const isFileChange = isFileChangeArtifact(artifact)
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
  const mcp =
    artifact?.kind === 'mcp'
      ? artifact.mcp
      : approval && 'mcp' in approval
        ? approval.mcp
        : step.mcp
  const acp =
    artifact?.kind === 'acp'
      ? artifact.acp
      : approval && 'acp' in approval
        ? approval.acp
        : step.acp
  const acpOptions =
    artifact?.kind === 'acp'
      ? artifact.approvalOptions
      : approval && 'options' in approval
        ? approval.options
        : undefined
  const diffStats =
    artifact && (artifact.kind === 'diff' || artifact.kind === 'acp')
      ? artifact.diffStats
      : undefined

  const isCommand = step.tool === 'run_command'
  const isMcp = step.tool === 'mcp_tool'
  const isAcp = step.tool === 'acp_tool'
  const approveLabel = isCommand
    ? '批准并执行'
    : isMcp
      ? '批准并调用'
      : isAcp
        ? '批准并继续'
        : isFileMutationTool(step.tool)
          ? fileApprovalLabels[step.tool].confirm
          : '批准'
  const inspectLabel = isCommand
    ? '查看命令'
    : isAcp && diffText
      ? '审阅变更'
      : isMcp || isAcp
        ? '查看调用'
        : '审阅补丁'
  const targetLabel = isFileChange
    ? artifact.path
    : isCommand
      ? (formatCommandSummary(command) ?? '执行命令')
      : isMcp
        ? mcp
          ? `${mcp.serverName} / ${mcp.toolName}`
          : '调用工具'
        : isAcp
          ? acp
            ? `${acp.profileName} / ${acp.title}`
            : '代理操作'
          : (step.path ?? toolLabels[step.tool])

  if (inspectorFocused && !recovering) {
    return (
      <div
        ref={cardRef}
        data-slot="process-inline-approval"
        data-approval-id={approval?.id}
        data-focused="inspector"
        className="mt-1 flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-muted px-2.5 py-1.5 text-xs text-muted-foreground"
        role="region"
        aria-label="待审批操作"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <StatusDot kind="warn" />
          <span className="min-w-0 truncate">
            审阅台正聚焦待审批项{' '}
            <code className="font-mono text-foreground" title={targetLabel}>
              {targetLabel}
            </code>
          </span>
        </span>
        {onInspectArtifact ? (
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => onInspectArtifact(artifactId)}
          >
            定位审阅台
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div
      ref={cardRef}
      data-slot="process-inline-approval"
      data-approval-id={approval?.id}
      data-focused="inline"
      data-tone="warning"
      className="mt-1 grid min-w-0 gap-2 overflow-hidden rounded-lg border border-warning-border bg-card shadow-xs"
      role="region"
      aria-label="待审批操作"
    >
      <div className="flex min-w-0 items-center justify-between gap-2 bg-warning-soft px-3 py-2 text-xs">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {recovering ? (
            <Spinner className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <span
              className="size-2 shrink-0 rounded-full bg-warning motion-safe:animate-status-pulse"
              aria-hidden="true"
            />
          )}
          <span className="shrink-0 font-semibold text-warning-text">
            {recovering ? '正在重连… 审批已暂停' : '待审批'}
          </span>
          <span
            className="inline-flex shrink-0 items-center text-muted-foreground"
            aria-hidden="true"
          >
            {isFileChange ? (
              <FileActionIcon action={artifact.fileChangeKind} className="size-3.5 shrink-0" />
            ) : isCommand ? (
              <ProcessCommandIcon className="size-3.5 shrink-0" />
            ) : isMcp || isAcp ? (
              <ProcessMcpIcon className="size-3.5 shrink-0" />
            ) : isFileMutationTool(step.tool) ? (
              <FileActionIcon action={step.tool} className="size-3.5 shrink-0" />
            ) : null}
          </span>
          {isFileChange ? (
            <SmartPath path={artifact.path} className="min-w-0 flex-1 font-medium" />
          ) : !isCommand && !isMcp && !isAcp && step.path ? (
            <SmartPath path={step.path} className="min-w-0 flex-1 font-medium" />
          ) : (
            <code
              className="min-w-0 flex-1 truncate font-mono font-medium text-foreground"
              title={targetLabel}
            >
              {targetLabel}
            </code>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {diffStats ? <DiffStatsBadges stats={diffStats} truncated={diffTruncated} /> : null}
        </span>
      </div>

      {miniDiff ? (
        <div className="process-mini-diff mx-2.5 overflow-hidden rounded-md bg-secondary font-mono text-[11px] leading-[1.5]">
          {step.createDirs?.length ? (
            <div className="px-2 py-1 text-muted-foreground">
              将新建目录：{step.createDirs.join('、')}
            </div>
          ) : null}
          {miniDiff.lines.map((row, index) => (
            <div
              key={index}
              className="process-mini-diff-line flex min-w-0 items-baseline gap-1.5 px-2"
              data-change={row.marker === ' ' ? undefined : row.marker}
            >
              <span
                className="w-3 shrink-0 text-center font-semibold select-none"
                aria-hidden="true"
              >
                {row.marker}
              </span>
              <span className="min-w-0 flex-1 truncate">{row.text || ' '}</span>
            </div>
          ))}
          {miniDiff.truncated ? (
            <div className="px-2 py-1 text-[11px] text-muted-foreground">
              共 {miniDiff.totalLines} 行变更，可在审阅台查看完整补丁
            </div>
          ) : null}
        </div>
      ) : isCommand && command ? (
        <div className="mx-2.5 grid min-w-0 gap-1 rounded-md bg-secondary px-2.5 py-2 font-mono text-xs text-foreground">
          <div className="min-w-0 truncate" title={formatCommandSummary(command)}>
            <span className="me-1.5 text-muted-foreground select-none">$</span>
            {formatCommandSummary(command)}
          </div>
          {step.path && step.path !== '.' ? (
            <div className="min-w-0 truncate text-[11px] text-muted-foreground">
              目录：{step.path}
            </div>
          ) : null}
        </div>
      ) : isMcp && mcp ? (
        <div className="mx-2.5 grid min-w-0 gap-1 rounded-md bg-secondary px-2.5 py-1.5 text-xs text-muted-foreground">
          <div className="min-w-0 truncate font-mono text-foreground">
            {mcp.serverName} · {mcp.toolName}
          </div>
          {mcp.argsPreview ? (
            <div className="line-clamp-3 font-mono text-[11px] break-all">{mcp.argsPreview}</div>
          ) : null}
        </div>
      ) : isAcp && acp ? (
        <div className="mx-2.5 grid min-w-0 gap-1 rounded-md bg-secondary px-2.5 py-1.5 text-xs text-muted-foreground">
          <div className="min-w-0 truncate font-mono text-foreground">
            {acp.profileName} · {acp.title}
          </div>
          {acp.inputPreview ? (
            <div className="line-clamp-3 font-mono text-[11px] break-all">{acp.inputPreview}</div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5">
        <span className="min-w-0 text-xs text-muted-foreground">
          {recovering ? '连接恢复后可继续审批' : '也可直接在下方输入修改意见取代此操作'}
        </span>
        <div className="ms-auto flex shrink-0 flex-wrap items-center gap-1.5">
          {onInspectArtifact ? (
            <Button
              variant="ghost"
              size="sm"
              className="pointer-coarse:h-9 text-muted-foreground hover:text-foreground"
              onClick={() => onInspectArtifact(artifactId)}
            >
              <span>{inspectLabel}</span>
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Button>
          ) : null}
          <ApprovalActionButtons
            compact
            approveLabel={approveLabel}
            acpOptions={isAcp ? acpOptions : undefined}
            decideApproval={recovering ? undefined : decideApproval}
            buttonClassName="pointer-coarse:h-9"
          />
        </div>
      </div>
    </div>
  )
}
