import { ArrowUp, Crosshair, Square } from 'lucide-react'
import type { Message, Run } from '@/api'
import { Button, Spinner, StatusDot, Tooltip, TooltipContent, TooltipTrigger } from '@/components'
import { type SessionArtifact } from '@/features/workbench'
import { formatCommandSummary, splitDisplayPath } from '../state/process'
import { DiffStatsBadges } from './ProcessPrimitives'

const dockBtnClass = 'pointer-coarse:h-9'
const dockIconClass = 'rounded-full text-muted-foreground hover:text-foreground'

function PendingArtifactSummary({ artifact }: { artifact: SessionArtifact }) {
  if (artifact.kind === 'command') {
    const label = formatCommandSummary(artifact.command) ?? artifact.title
    return (
      <>
        <span>执行 </span>
        <code title={label}>{label}</code>
      </>
    )
  }
  if (artifact.kind === 'mcp') {
    const label = artifact.mcp
      ? `${artifact.mcp.serverName} / ${artifact.mcp.toolName}`
      : artifact.title
    return (
      <>
        <span>调用 </span>
        <code title={label}>{label}</code>
      </>
    )
  }
  if (artifact.kind === 'acp') {
    const label = artifact.acp
      ? `${artifact.acp.profileName} / ${artifact.acp.title}`
      : artifact.title
    return (
      <>
        <span>代理操作 </span>
        <code title={label}>{label}</code>
        <DiffStatsBadges
          className="ms-1.5"
          stats={artifact.diffStats}
          truncated={artifact.diffTruncated}
          announce
        />
      </>
    )
  }
  const action =
    artifact.tool === 'create_file' ? '创建' : artifact.tool === 'delete_file' ? '删除' : '修改'
  return (
    <>
      <span>{action} </span>
      <code title={artifact.title}>{splitDisplayPath(artifact.title).file}</code>
      <DiffStatsBadges
        className="ms-1.5"
        stats={artifact.diffStats}
        truncated={artifact.diffTruncated}
        announce
      />
      {artifact.diffTruncated ? (
        <span className="ms-1 text-xs text-muted-foreground">（截断预览）</span>
      ) : null}
    </>
  )
}

export function ActionDock({
  active,
  run,
  latestMessage,
  pendingArtifact,
  inspectorOpen,
  inlineApprovalVisible = true,
  reconnecting,
  cancelDisabled,
  onCancel,
  onReconnect,
  onInspectArtifact,
  onLocateTurn,
  onJumpToApproval,
}: {
  active: boolean
  run: Run | null | undefined
  latestMessage: Message | undefined
  pendingArtifact: SessionArtifact | undefined
  inspectorOpen: boolean
  inlineApprovalVisible?: boolean | undefined
  reconnecting: boolean
  cancelDisabled: boolean
  onCancel: () => void
  onReconnect: () => void
  onInspectArtifact: (id: string) => void
  onLocateTurn: (turnNumber: number) => void
  onJumpToApproval?: (() => void) | undefined
}) {
  if (!active && !reconnecting) return null

  if (pendingArtifact) {
    // Single-Focus Approval: when the inline approval card is visible in the main thread and connected,
    // suppress duplicate dock noise (including when the workbench already focuses the pending approval).
    if (!reconnecting && inlineApprovalVisible) {
      return null
    }

    if (inspectorOpen && !reconnecting) {
      return (
        <div
          className="action-dock flex cursor-default flex-wrap items-center justify-between gap-2 bg-muted px-3 py-1.5 text-sm text-muted-foreground"
          data-tone="quiet"
          role="region"
          aria-label="待审批停靠条"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <StatusDot kind="warn" />
            <span className="min-w-0 truncate text-muted-foreground [&_code]:font-mono [&_code]:text-xs [&_code]:text-foreground">
              工作台正聚焦待审批项{' '}
              <code title={pendingArtifact.title}>
                {splitDisplayPath(pendingArtifact.title).file}
              </code>{' '}
              — 可直接输入修改意见取代
            </span>
          </div>
          <div className="ms-auto flex shrink-0 flex-wrap items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className={dockIconClass}
                    aria-label={`定位到第 ${pendingArtifact.turnNumber} 轮`}
                    onClick={() => onLocateTurn(pendingArtifact.turnNumber)}
                  />
                }
              >
                <Crosshair className="size-4" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top">{`定位到第 ${pendingArtifact.turnNumber} 轮`}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      )
    }

    const isCommand = pendingArtifact.kind === 'command'
    const isMcp = pendingArtifact.kind === 'mcp'
    const isAcp = pendingArtifact.kind === 'acp'
    const inspectLabel = isCommand
      ? '查看命令'
      : isAcp && pendingArtifact.diff
        ? '审阅变更'
        : isMcp || isAcp
          ? '查看调用'
          : '审阅补丁'

    return (
      <div
        data-slot="approval-offscreen-anchor"
        className="action-dock flex cursor-default flex-wrap items-center justify-between gap-2 border-warning-border bg-warning-soft px-3 py-[7px] text-sm"
        data-tone="warning"
        role="region"
        aria-label="待审批停靠条"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {reconnecting ? (
            <Spinner className="shrink-0" aria-hidden="true" />
          ) : (
            <span
              className="size-2 shrink-0 rounded-full bg-warning motion-safe:animate-status-pulse"
              aria-hidden="true"
            />
          )}
          <span className="shrink-0 font-semibold text-warning-text">
            {reconnecting ? '正在重连… 审批已暂停' : '待审批'}
          </span>
          <span className="min-w-0 truncate text-foreground [&_code]:font-mono [&_code]:text-xs">
            <PendingArtifactSummary artifact={pendingArtifact} />
          </span>
        </div>
        <div className="ms-auto flex shrink-0 flex-wrap items-center gap-1.5">
          {reconnecting ? (
            <Button variant="outline" size="sm" className={dockBtnClass} onClick={onReconnect}>
              立即重连
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                className={`${dockBtnClass} text-muted-foreground hover:bg-foreground/7 hover:text-foreground`}
                onClick={() => onInspectArtifact(pendingArtifact.id)}
              >
                {inspectLabel}
              </Button>
              <Button
                size="sm"
                className={dockBtnClass}
                onClick={() =>
                  onJumpToApproval ? onJumpToApproval() : onLocateTurn(pendingArtifact.turnNumber)
                }
              >
                <span>回到审批处</span>
                <ArrowUp className="size-3.5 shrink-0" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>
    )
  }

  if (!reconnecting) return null

  const commandRunning = Boolean(
    active &&
    latestMessage?.toolSteps?.some(
      (step) => step.tool === 'run_command' && step.status === 'applying',
    ),
  )
  const cancelling = run?.status === 'cancelling'
  const stopLabel = cancelling ? '正在停止' : commandRunning ? '停止任务' : '停止生成'

  return (
    <div
      className="action-dock flex cursor-default flex-wrap items-center justify-between gap-2 border-warning-border bg-warning-soft px-3 py-[7px] text-sm"
      data-tone="warning"
      role="region"
      aria-label="任务运行停靠条"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Spinner className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate text-foreground">正在重连…</span>
      </div>
      <div className="ms-auto flex shrink-0 flex-wrap items-center gap-1.5">
        <Button variant="outline" size="sm" className={dockBtnClass} onClick={onReconnect}>
          立即重连
        </Button>
        {active ? (
          <Button
            variant="outline"
            size="sm"
            className={dockBtnClass}
            aria-label={stopLabel}
            disabled={cancelDisabled || cancelling}
            onClick={onCancel}
          >
            <Square className="size-3.5" aria-hidden="true" />
            <span>{stopLabel}</span>
          </Button>
        ) : null}
      </div>
    </div>
  )
}
