import { Crosshair, LoaderCircle, Square } from 'lucide-react'
import type { Message, Run } from '@/api'
import {
  fileApprovalLabels,
  isFileMutationTool,
  toolLabels,
  type ApprovalDecision,
  type SessionArtifact,
} from '../state/artifacts'
import { activeThinkingEntry, formatCommandSummary, formatStepTarget } from '../state/process'

function describePendingArtifact(artifact: SessionArtifact): string {
  if (artifact.kind === 'command') {
    const label = formatCommandSummary(artifact.command) ?? artifact.title
    return `执行 ${label}`
  }
  const action =
    artifact.tool === 'create_file' ? '创建' : artifact.tool === 'delete_file' ? '删除' : '修改'
  const stats = artifact.diffStats
    ? ` (+${artifact.diffStats.added}${artifact.diffTruncated ? '…' : ''} -${artifact.diffStats.removed}${artifact.diffTruncated ? '…' : ''})`
    : ''
  const truncatedNote = artifact.diffTruncated ? '（截断预览）' : ''
  return `${action} ${artifact.title}${stats}${truncatedNote}`
}

function describeActivePhase({
  run,
  latestMessage,
  reconnecting,
}: {
  run: Run | null | undefined
  latestMessage: Message | undefined
  reconnecting: boolean
}): string {
  if (reconnecting) return '正在重连…'
  if (run?.status === 'cancelling') return '正在停止…'
  const latestStep = latestMessage?.toolSteps?.at(-1)
  if (latestStep?.status === 'applying') {
    if (latestStep.tool === 'run_command') {
      const cmd = formatCommandSummary(latestStep.command)
      return cmd ? `正在执行 ${cmd}…` : '正在执行命令…'
    }
    if (isFileMutationTool(latestStep.tool)) {
      const label = fileApprovalLabels[latestStep.tool].applying
      return latestStep.path ? `${label} ${latestStep.path}…` : `${label}…`
    }
  }
  if (latestStep?.status === 'running') {
    const label = toolLabels[latestStep.tool]
    const target = formatStepTarget(latestStep)
    return target ? `正在${label} ${target}…` : `正在${label}…`
  }
  if (activeThinkingEntry(latestMessage) || (latestMessage?.thinking && !latestMessage.content)) {
    return '正在思考…'
  }
  return '正在生成回复…'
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
    const isCommand = pendingArtifact.kind === 'command'
    const approveLabel = isCommand ? '批准并执行' : fileApprovalLabels[pendingArtifact.tool].confirm
    const inspectLabel = isCommand ? '查看命令' : '审阅补丁'

    return (
      <div className="action-dock" data-tone="warning" role="region" aria-label="待审批停靠条">
        <div className="action-dock-status">
          {reconnecting ? (
            <LoaderCircle className="size-3.5 shrink-0 status-spinner" aria-hidden="true" />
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
            <Crosshair className="size-3.5" aria-hidden="true" />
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
                className="action-dock-btn"
                onClick={() => onInspectArtifact(pendingArtifact.id)}
              >
                {inspectLabel}
              </button>
              <button
                type="button"
                className="action-dock-btn action-dock-btn-muted"
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('reject')}
              >
                拒绝
              </button>
              {canUpgradeAutoEdit ? (
                <button
                  type="button"
                  className="action-dock-btn"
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

  const latestStep = latestMessage?.toolSteps?.at(-1)
  const commandRunning = Boolean(
    active && latestStep?.tool === 'run_command' && latestStep.status === 'applying',
  )
  const cancelling = run?.status === 'cancelling'
  const stopLabel = cancelling ? '正在停止' : commandRunning ? '停止任务' : '停止生成'
  const phase = describeActivePhase({ run, latestMessage, reconnecting })

  return (
    <div
      className="action-dock"
      data-tone={reconnecting ? 'warning' : 'active'}
      role="region"
      aria-label="任务运行停靠条"
    >
      <div className="action-dock-status">
        <LoaderCircle className="size-3.5 shrink-0 status-spinner" aria-hidden="true" />
        <span className="action-dock-label">{phase}</span>
      </div>
      <div className="action-dock-actions">
        {reconnecting ? (
          <button type="button" className="action-dock-btn" onClick={onReconnect}>
            立即重连
          </button>
        ) : null}
        {active ? (
          <button
            type="button"
            className="action-dock-btn"
            aria-label={stopLabel}
            disabled={cancelDisabled || cancelling}
            onClick={onCancel}
          >
            <Square className="size-3" aria-hidden="true" />
            <span>{stopLabel}</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}
