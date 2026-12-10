import { useState } from 'react'
import { ChevronDown, Crosshair, LoaderCircle, Square } from 'lucide-react'
import type { Message, Run } from '@/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components'
import { fileApprovalLabels, type ApprovalDecision, type SessionArtifact } from '../state/artifacts'
import { formatCommandSummary, splitDisplayPath } from '../state/process'

const dockBtnBase =
  'inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-medium transition-colors duration-100 disabled:opacity-50 max-[600px]:min-h-9'
const dockBtnClass = `${dockBtnBase} border-border bg-card text-foreground hover:bg-accent`
const dockGhostBtnClass = `${dockBtnBase} border-transparent bg-transparent text-muted-foreground enabled:hover:bg-foreground/7 enabled:hover:text-foreground`
const dockRejectBtnClass = `${dockBtnBase} border-transparent bg-transparent text-muted-foreground enabled:hover:bg-destructive-soft enabled:hover:text-destructive-text`
const dockPrimaryBtnClass = `${dockBtnBase} border-transparent bg-primary text-primary-foreground enabled:hover:bg-primary/90`
const dockIconBtnClass =
  'grid size-(--icon-btn-sm) place-items-center rounded-full text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground'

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

function SplitApproveControl({
  approveLabel,
  disabled,
  onApprove,
  onApproveAutoEdit,
}: {
  approveLabel: string
  disabled: boolean
  onApprove: () => void
  onApproveAutoEdit: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <div className="inline-flex shrink-0 items-stretch overflow-hidden rounded-full bg-primary text-primary-foreground">
      <button
        type="button"
        className="inline-flex min-h-7 items-center ps-3 pe-2.5 text-sm font-medium whitespace-nowrap text-primary-foreground transition-colors duration-100 enabled:hover:bg-primary/90 enabled:active:brightness-95 disabled:opacity-50 max-[600px]:min-h-9"
        disabled={disabled}
        onClick={onApprove}
      >
        {approveLabel}
      </button>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <button
              type="button"
              className="group inline-grid min-h-7 w-7 place-items-center border-s border-primary-foreground/24 pe-0.5 text-primary-foreground transition-colors duration-100 enabled:hover:bg-primary/90 enabled:active:brightness-95 disabled:opacity-50 max-[600px]:min-h-9"
              aria-label="更多批准选项"
              data-open={open || undefined}
              disabled={disabled}
              title="更多批准选项（批准并自动改文件）"
            />
          }
        >
          <ChevronDown
            className="size-3.5 transition-transform duration-100 group-data-[open=true]:rotate-180"
            aria-hidden="true"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          aria-label="更多批准选项"
          align="end"
          sideOffset={4}
          className="w-[264px] gap-0.5 p-1.5"
        >
          <DropdownMenuItem
            className="flex-col items-start gap-0.5 rounded-md px-2.5 py-2"
            disabled={disabled}
            onClick={onApprove}
          >
            <span className="text-sm leading-5 font-medium text-foreground">{approveLabel}</span>
            <span className="text-xs leading-[1.45] text-muted-foreground">
              仅批准本次操作，保持当前执行权限不变
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex-col items-start gap-0.5 rounded-md px-2.5 py-2 data-[highlighted]:bg-primary-soft"
            data-tone="action"
            disabled={disabled}
            onClick={onApproveAutoEdit}
          >
            <span className="text-sm leading-5 font-medium text-primary-text">
              批准并自动改文件
            </span>
            <span className="text-xs leading-[1.45] text-muted-foreground">
              后续文件修改自动应用，删除与本机命令仍需审批
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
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
  canUpgradeAutoEdit = false,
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
  canUpgradeAutoEdit?: boolean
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
                  <button
                    type="button"
                    className={dockIconBtnClass}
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
            <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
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
                <button
                  type="button"
                  className={dockIconBtnClass}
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
            <button type="button" className={dockBtnClass} onClick={onReconnect}>
              立即重连
            </button>
          ) : null}
          {!inspectorOpen ? (
            <>
              <button
                type="button"
                className={dockGhostBtnClass}
                onClick={() => onInspectArtifact(pendingArtifact.id)}
              >
                {inspectLabel}
              </button>
              <button
                type="button"
                className={dockRejectBtnClass}
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('reject')}
              >
                拒绝
              </button>
              {canUpgradeAutoEdit ? (
                <SplitApproveControl
                  key={pendingArtifact.id}
                  approveLabel={approveLabel}
                  disabled={!decideApproval}
                  onApprove={() => void decideApproval?.('approve')}
                  onApproveAutoEdit={() =>
                    void decideApproval?.('approve', { upgradeExecutionMode: 'auto_edit' })
                  }
                />
              ) : (
                <button
                  type="button"
                  className={dockPrimaryBtnClass}
                  disabled={!decideApproval}
                  onClick={() => void decideApproval?.('approve')}
                >
                  {approveLabel}
                </button>
              )}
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
        <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        <span className="min-w-0 truncate text-foreground">正在重连…</span>
      </div>
      <div className="ms-auto flex shrink-0 flex-wrap items-center gap-1.5">
        <button type="button" className={dockBtnClass} onClick={onReconnect}>
          立即重连
        </button>
        {active ? (
          <button
            type="button"
            className={dockBtnClass}
            aria-label={stopLabel}
            disabled={cancelDisabled || cancelling}
            onClick={onCancel}
          >
            <Square className="size-3.5" aria-hidden="true" />
            <span>{stopLabel}</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}
