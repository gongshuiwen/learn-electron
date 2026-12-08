import { useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Crosshair, LoaderCircle, Square } from 'lucide-react'
import type { Message, Run } from '@/api'
import { focusMenuItem, handleMenuKeyDown, useFloatingMenu } from '@/components'
import { fileApprovalLabels, type ApprovalDecision, type SessionArtifact } from '../state/artifacts'
import { formatCommandSummary, splitDisplayPath } from '../state/process'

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
          className="action-dock-stats"
          aria-label={`新增 ${artifact.diffStats.added} 行，删除 ${artifact.diffStats.removed} 行`}
        >
          <span className="action-dock-stat-add">
            +{artifact.diffStats.added}
            {artifact.diffTruncated ? '…' : ''}
          </span>
          <span className="action-dock-stat-del">
            -{artifact.diffStats.removed}
            {artifact.diffTruncated ? '…' : ''}
          </span>
        </span>
      ) : null}
      {artifact.diffTruncated ? <span className="action-dock-truncated">（截断预览）</span> : null}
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
  const { open, menuId, triggerRef, menuRef, portalHost, initialFocus, openMenu, close, onBlur } =
    useFloatingMenu()

  useLayoutEffect(() => {
    if (open && menuRef.current) focusMenuItem(menuRef.current, initialFocus)
  }, [open, initialFocus, menuRef])

  return (
    <div className="split-approve-group">
      <button type="button" className="split-approve-main" disabled={disabled} onClick={onApprove}>
        {approveLabel}
      </button>
      <button
        ref={triggerRef}
        type="button"
        className="split-approve-caret"
        aria-label="更多批准选项"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-open={open || undefined}
        disabled={disabled}
        title="更多批准选项（批准并自动改文件）"
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={(event) => {
          if (open || disabled) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
          }
        }}
      >
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </button>
      {open && portalHost
        ? createPortal(
            <div
              id={menuId}
              ref={menuRef}
              role="menu"
              aria-label="更多批准选项"
              className="details-menu-panel split-approve-menu"
              tabIndex={-1}
              onBlur={onBlur}
              onKeyDown={(event) => handleMenuKeyDown(event, () => close(false))}
            >
              <button
                type="button"
                role="menuitem"
                className="split-approve-option"
                disabled={disabled}
                onClick={() => {
                  close(false)
                  onApprove()
                }}
              >
                <span className="split-approve-option-title">{approveLabel}</span>
                <span className="split-approve-option-desc">
                  仅批准本次操作，保持当前执行权限不变
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="split-approve-option"
                data-tone="action"
                disabled={disabled}
                onClick={() => {
                  close(false)
                  onApproveAutoEdit()
                }}
              >
                <span className="split-approve-option-title">批准并自动改文件</span>
                <span className="split-approve-option-desc">
                  后续文件修改自动应用，删除与本机命令仍需审批
                </span>
              </button>
            </div>,
            portalHost,
          )
        : null}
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
          className="action-dock action-dock-quiet"
          data-tone="quiet"
          role="region"
          aria-label="待审批停靠条"
        >
          <div className="action-dock-status">
            <span className="action-dock-quiet-dot" aria-hidden="true" />
            <span className="action-dock-label">
              审阅台正聚焦待审批项{' '}
              <code title={pendingArtifact.title}>
                {splitDisplayPath(pendingArtifact.title).file}
              </code>{' '}
              — 可直接输入修改意见取代
            </span>
          </div>
          <div className="action-dock-actions">
            <button
              type="button"
              className="action-dock-icon-btn"
              aria-label={`定位到第 ${pendingArtifact.turnNumber} 轮`}
              title={`定位到第 ${pendingArtifact.turnNumber} 轮`}
              onClick={() => onLocateTurn(pendingArtifact.turnNumber)}
            >
              <Crosshair className="size-4" aria-hidden="true" />
            </button>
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
      <div className="action-dock" data-tone="warning" role="region" aria-label="待审批停靠条">
        <div className="action-dock-status">
          {reconnecting ? (
            <LoaderCircle className="size-4 shrink-0 status-spinner" aria-hidden="true" />
          ) : (
            <span className="action-dock-dot" aria-hidden="true" />
          )}
          <span className="action-dock-kind">
            {reconnecting ? '正在重连… 审批已暂停' : '待审批'}
          </span>
          <span className="action-dock-label">
            <PendingArtifactSummary artifact={pendingArtifact} />
          </span>
        </div>
        <div className="action-dock-actions">
          <button
            type="button"
            className="action-dock-icon-btn"
            aria-label={`定位到第 ${pendingArtifact.turnNumber} 轮`}
            title={`定位到第 ${pendingArtifact.turnNumber} 轮`}
            onClick={() => onLocateTurn(pendingArtifact.turnNumber)}
          >
            <Crosshair className="size-4" aria-hidden="true" />
          </button>
          {reconnecting ? (
            <button type="button" className="action-dock-btn" onClick={onReconnect}>
              立即重连
            </button>
          ) : null}
          {!inspectorOpen ? (
            <>
              <button
                type="button"
                className="action-dock-btn action-dock-btn-ghost"
                onClick={() => onInspectArtifact(pendingArtifact.id)}
              >
                {inspectLabel}
              </button>
              <button
                type="button"
                className="action-dock-btn action-dock-btn-ghost action-dock-btn-reject"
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
                  className="action-dock-btn action-dock-btn-primary"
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

  const latestStep = latestMessage?.toolSteps?.at(-1)
  const commandRunning = Boolean(
    active && latestStep?.tool === 'run_command' && latestStep.status === 'applying',
  )
  const cancelling = run?.status === 'cancelling'
  const stopLabel = cancelling ? '正在停止' : commandRunning ? '停止任务' : '停止生成'

  return (
    <div className="action-dock" data-tone="warning" role="region" aria-label="任务运行停靠条">
      <div className="action-dock-status">
        <LoaderCircle className="size-4 shrink-0 status-spinner" aria-hidden="true" />
        <span className="action-dock-label">正在重连…</span>
      </div>
      <div className="action-dock-actions">
        <button type="button" className="action-dock-btn" onClick={onReconnect}>
          立即重连
        </button>
        {active ? (
          <button
            type="button"
            className="action-dock-btn"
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
