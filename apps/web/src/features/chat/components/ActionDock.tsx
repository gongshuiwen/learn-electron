import { Crosshair, LoaderCircle, Square } from 'lucide-react'
import type { Message, Run } from '@/api'
import { fileApprovalLabels, type ApprovalDecision, type SessionArtifact } from '../state/artifacts'
import { formatCommandSummary } from '../state/process'

function describePendingArtifact(artifact: SessionArtifact): string {
  if (artifact.kind === 'command') {
    const label = formatCommandSummary(artifact.command) ?? artifact.title
    return `执行 ${label}`
  }
  if (artifact.kind === 'mcp') {
    const label = artifact.mcp
      ? `${artifact.mcp.serverName} / ${artifact.mcp.toolName}`
      : artifact.title
    return `调用 ${label}`
  }
  const action =
    artifact.tool === 'create_file' ? '创建' : artifact.tool === 'delete_file' ? '删除' : '修改'
  const stats = artifact.diffStats
    ? ` (+${artifact.diffStats.added}${artifact.diffTruncated ? '…' : ''} -${artifact.diffStats.removed}${artifact.diffTruncated ? '…' : ''})`
    : ''
  const truncatedNote = artifact.diffTruncated ? '（截断预览）' : ''
  return `${action} ${artifact.title}${stats}${truncatedNote}`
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
              审阅台正聚焦待审批项 <code>{pendingArtifact.title}</code> — 可直接输入修改意见取代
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
            {reconnecting ? '正在重连… 审批已暂停' : '等待审批'}
          </span>
          <span className="action-dock-label">
            <code>{describePendingArtifact(pendingArtifact)}</code>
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
                <button
                  type="button"
                  className="action-dock-btn action-dock-btn-auto"
                  disabled={!decideApproval}
                  title="批准本次操作，并将本会话切换为「自动改文件」（删除与命令仍需审批）"
                  onClick={() =>
                    void decideApproval?.('approve', { upgradeExecutionMode: 'auto_edit' })
                  }
                >
                  批准并自动改文件
                </button>
              ) : null}
              <button
                type="button"
                className="action-dock-btn action-dock-btn-primary"
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('approve')}
              >
                {approveLabel}
              </button>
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
