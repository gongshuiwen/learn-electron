import { Crosshair, Square } from 'lucide-react'
import type { Message, Run } from '@/api'
import { Button, Spinner, Tooltip, TooltipContent, TooltipTrigger } from '@/components'
import { fileApprovalLabels, type ApprovalDecision, type SessionArtifact } from '../state/artifacts'
import { formatCommandSummary, splitDisplayPath } from '../state/process'

const dockBtnClass = 'max-[600px]:h-9'
const dockIconClass =
  'size-(--icon-btn-sm) rounded-full text-muted-foreground hover:text-foreground'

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
  const action =
    artifact.tool === 'create_file' ? '创建' : artifact.tool === 'delete_file' ? '删除' : '修改'
  return (
    <>
      <span>{action} </span>
      <code title={artifact.title}>{splitDisplayPath(artifact.title).file}</code>
      {artifact.diffStats ? (
        <span
          className="ms-1.5 inline-flex items-center gap-1 font-mono text-xs tabular-nums"
          aria-label={`新增 ${artifact.diffStats.added} 行，删除 ${artifact.diffStats.removed} 行`}
        >
          <span className="text-success">
            +{artifact.diffStats.added}
            {artifact.diffTruncated ? '…' : ''}
          </span>
          <span className="text-destructive-text">
            -{artifact.diffStats.removed}
            {artifact.diffTruncated ? '…' : ''}
          </span>
        </span>
      ) : null}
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
  reconnecting,
  cancelDisabled,
  decideApproval,
  onCancel,
  onReconnect,
  onInspectArtifact,
  onLocateTurn,
}: {
  active: boolean
  run: Run | null | undefined
  latestMessage: Message | undefined
  pendingArtifact: SessionArtifact | undefined
  inspectorOpen: boolean
  reconnecting: boolean
  cancelDisabled: boolean
  decideApproval: ApprovalDecision
  onCancel: () => void
  onReconnect: () => void
  onInspectArtifact: (id: string) => void
  onLocateTurn: (turnNumber: number) => void
}) {
  if (!active && !reconnecting) return null

  if (pendingArtifact) {
    if (inspectorOpen && !reconnecting) {
      return (
        <div
          className="action-dock flex cursor-default flex-wrap items-center justify-between gap-2 bg-muted px-3 py-1.5 text-sm text-muted-foreground"
          data-tone="quiet"
          role="region"
          aria-label="待审批停靠条"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
            <span className="min-w-0 truncate text-muted-foreground [&_code]:font-mono [&_code]:text-xs [&_code]:text-foreground">
              审阅台正聚焦待审批项{' '}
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
    const approveLabel = isCommand
      ? '批准并执行'
      : isMcp
        ? '批准并调用'
        : fileApprovalLabels[pendingArtifact.tool].confirm
    const inspectLabel = isCommand ? '查看命令' : isMcp ? '查看调用' : '审阅补丁'

    return (
      <div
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
          {reconnecting ? (
            <Button
              variant="outline"
              size="sm"
              className={`${dockBtnClass} bg-card`}
              onClick={onReconnect}
            >
              立即重连
            </Button>
          ) : null}
          {!inspectorOpen ? (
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
                variant="ghost"
                size="sm"
                className={`${dockBtnClass} text-muted-foreground hover:bg-destructive-soft hover:text-destructive-text`}
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('reject')}
              >
                拒绝
              </Button>
              <Button
                size="sm"
                className={dockBtnClass}
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('approve')}
              >
                {approveLabel}
              </Button>
            </>
          ) : null}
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
        <Button
          variant="outline"
          size="sm"
          className={`${dockBtnClass} bg-card`}
          onClick={onReconnect}
        >
          立即重连
        </Button>
        {active ? (
          <Button
            variant="outline"
            size="sm"
            className={`${dockBtnClass} bg-card`}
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
