import { Fragment, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  CircleAlert,
  FileDiff,
  FolderOpen,
  LoaderCircle,
  Terminal,
  X,
  type LucideIcon,
} from 'lucide-react'
import type { ApprovalRequest, Run, ToolSteps } from '@/api'
import { Button } from '@/components'
import { parseUnifiedDiff } from '../diff'

export type ApprovalDecision =
  | ((decision: ApprovalRequest['decision']) => Promise<boolean>)
  | undefined

type ToolStep = ToolSteps[number]

const toolLabels: Record<ToolStep['tool'], string> = {
  list_files: '列目录',
  search_text: '搜索文本',
  read_file: '读文件',
  edit_file: '修改文件',
  create_file: '创建文件',
  delete_file: '删除文件',
  run_command: '执行命令',
}

const fileApprovalLabels = {
  edit_file: {
    heading: '审批文件修改',
    confirm: '批准并写入',
    done: '已写入',
    applying: '正在写入',
  },
  create_file: {
    heading: '审批创建文件',
    confirm: '批准并创建',
    done: '已创建',
    applying: '正在创建',
  },
  delete_file: {
    heading: '审批删除文件',
    confirm: '批准并删除',
    done: '已删除',
    applying: '正在删除',
  },
} as const

const toolStatuses: Record<ToolStep['status'], string> = {
  running: '进行中',
  waiting_approval: '待审批',
  applying: '正在写入',
  completed: '已完成',
  rejected: '已拒绝',
  failed: '失败',
  interrupted: '已中断',
}

function ProjectPath({ path, className }: { path: string; className?: string }) {
  const parts = path.split(/(?<=[/\\])/u)
  return (
    <code className={className}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </code>
  )
}

function ProjectDiff({ diff, label }: { diff: string; label: string }) {
  const rows = parseUnifiedDiff(diff)
  return (
    <div className="project-diff" role="region" aria-label={label} tabIndex={0}>
      <pre>
        <code>
          {rows.map((row, index) => (
            <span
              className="project-diff-line"
              data-change={row.marker}
              key={`${index}:${row.marker}`}
            >
              <span className="project-diff-number" aria-hidden="true">
                {row.number ?? ''}
              </span>
              <span className="project-diff-marker">{row.marker === '@@' ? '' : row.marker}</span>
              <span>{row.text}</span>
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}

export function ProjectAgentStart({ workspaceName }: { workspaceName: string }) {
  return (
    <div className="project-agent-start">
      <div className="project-agent-start-icon">
        <FolderOpen aria-hidden="true" />
      </div>
      <h2>你想在项目里做什么？</h2>
      <p className="project-agent-start-name">{workspaceName}</p>
    </div>
  )
}

function ApprovalCard({
  label,
  title,
  icon: Icon,
  target,
  approve,
  children,
  decideApproval,
}: {
  label: string
  title: string
  icon: LucideIcon
  target?: ReactNode
  approve: string
  children: ReactNode
  decideApproval: ApprovalDecision
}) {
  return (
    <section className="project-approval" aria-label={label}>
      <div className="project-approval-header">
        <Icon aria-hidden="true" />
        <div>
          <h3>{title}</h3>
          {target}
        </div>
      </div>
      {children}
      <div className="project-approval-actions">
        <Button
          variant="ghost"
          disabled={!decideApproval}
          onClick={() => void decideApproval?.('reject')}
        >
          拒绝
        </Button>
        <Button disabled={!decideApproval} onClick={() => void decideApproval?.('approve')}>
          {approve}
        </Button>
      </div>
    </section>
  )
}

function isFileMutation(tool: ToolStep['tool']): tool is keyof typeof fileApprovalLabels {
  return tool === 'edit_file' || tool === 'create_file' || tool === 'delete_file'
}

function stepDescription(step: ToolStep, recovering?: Run['status']): string {
  let status = toolStatuses[step.status]
  if (step.status === 'applying') {
    if (recovering) status = recovering === 'cancelling' ? '停止状态待确认' : '执行状态待确认'
    else if (step.tool === 'run_command') status = '正在执行'
    else if (isFileMutation(step.tool)) status = fileApprovalLabels[step.tool].applying
  }
  const name = toolLabels[step.tool]
  const target = step.path ? `${name} ${step.path}` : name
  return `${target} · ${status}${step.summary ? ' · ' + step.summary : ''}`
}

function ToolStepsDisclosure({
  steps,
  summary,
  recovering,
}: {
  steps: readonly ToolStep[]
  summary: string
  recovering?: Run['status'] | undefined
}) {
  if (!steps.length) return null
  return (
    <details className="project-steps">
      <summary>
        <ChevronRight aria-hidden="true" />
        <span>{summary}</span>
      </summary>
      <ul aria-label="工具步骤">
        {steps.map((step, index) => (
          <li key={index}>
            <span>
              {stepDescription(step, index === steps.length - 1 ? recovering : undefined)}
            </span>
            {step.appliedDiff ? (
              <details className="project-steps project-applied">
                <summary>
                  <ChevronRight aria-hidden="true" />
                  查看补丁
                </summary>
                {step.path ? (
                  <ProjectPath path={step.path} className="project-applied-path" />
                ) : null}
                <ProjectDiff diff={step.appliedDiff} label="已应用补丁" />
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  )
}

function CommandStepStatus({
  step,
  recovering,
}: {
  step: ToolStep
  recovering?: Run['status'] | undefined
}) {
  const cwd = step.path ?? '.'
  const inFlight = step.status === 'applying' || step.status === 'running'
  const cancelling = recovering === 'cancelling'
  const state = inFlight
    ? cancelling
      ? 'stopping'
      : 'running'
    : step.status === 'completed' || step.status === 'failed' || step.status === 'rejected'
      ? step.status
      : 'interrupted'

  let Icon: LucideIcon = CircleAlert
  let label = '命令结果待核对'
  let defaultSummary = '服务中断时命令正在执行。请核对实际结果。'
  if (inFlight) {
    Icon = recovering ? Terminal : LoaderCircle
    label = cancelling ? '停止状态待确认' : recovering ? '执行状态待确认' : '正在执行'
    defaultSummary = ''
  } else if (step.status === 'completed') {
    Icon = Check
    label = '执行完成'
    defaultSummary = '命令已结束'
  } else if (step.status === 'failed') {
    Icon = CircleAlert
    label = '执行失败'
    defaultSummary = '命令执行未成功'
  } else if (step.status === 'rejected') {
    Icon = X
    label = '已拒绝执行'
    defaultSummary = '命令未启动'
  } else if (step.summary && !step.summary.includes('待核对')) {
    label = '命令已中断'
    defaultSummary = step.summary
  }

  const summary = step.summary || defaultSummary
  const showInlineSummary =
    !inFlight && Boolean(step.summary) && (step.status === 'completed' || step.status === 'failed')

  return (
    <section className="command-step" data-command-state={state} aria-label="命令执行状态">
      <p className="project-outcome-status command-status" role="status">
        <Icon
          className={inFlight && !recovering ? 'status-spinner' : undefined}
          aria-hidden="true"
        />
        <span>{label}</span>
        {showInlineSummary ? (
          <span className="command-status-summary"> · {step.summary}</span>
        ) : null}
      </p>
      {inFlight ? (
        <dl className="command-fields command-active-directory">
          <div>
            <dt>工作目录</dt>
            <dd>
              <ProjectPath path={cwd} />
            </dd>
          </div>
        </dl>
      ) : (
        <details className="project-steps command-record">
          <summary>
            <ChevronRight aria-hidden="true" />
            查看执行记录
          </summary>
          <dl className="command-fields">
            <div>
              <dt>工作目录</dt>
              <dd>
                <ProjectPath path={cwd} />
              </dd>
            </div>
            {summary ? (
              <div>
                <dt>摘要</dt>
                <dd>{summary}</dd>
              </div>
            ) : null}
          </dl>
        </details>
      )}
    </section>
  )
}

function FileMutationOutcome({
  step,
  recovering,
}: {
  step: ToolStep & { tool: keyof typeof fileApprovalLabels }
  recovering?: Run['status'] | undefined
}) {
  const labels = fileApprovalLabels[step.tool]
  const inFlight = step.status === 'applying' || step.status === 'running'
  const approved = step.status === 'completed'
  const decision = approved
    ? 'approved'
    : step.status === 'rejected'
      ? 'rejected'
      : step.status === 'failed'
        ? 'failed'
        : step.status === 'interrupted'
          ? 'expired'
          : 'applying'

  const Icon: LucideIcon = approved
    ? Check
    : inFlight
      ? LoaderCircle
      : step.status === 'rejected'
        ? X
        : CircleAlert
  const statusLabel = approved
    ? labels.done
    : inFlight
      ? recovering
        ? '写入状态待确认'
        : labels.applying
      : step.status === 'rejected'
        ? '已拒绝修改'
        : step.status === 'failed'
          ? '文件操作失败'
          : '操作已中断'

  return (
    <div className="project-outcome" data-agent-decision={decision}>
      <p className="project-outcome-status" role="status">
        <Icon
          className={inFlight && !recovering ? 'status-spinner' : undefined}
          aria-hidden="true"
        />
        <span>{statusLabel}</span>
        {step.path ? <ProjectPath path={step.path} className="project-outcome-path" /> : null}
      </p>
      {step.summary ? <p className="project-outcome-summary">{step.summary}</p> : null}
      {step.appliedDiff ? (
        <details className="project-steps project-applied">
          <summary>
            <ChevronRight aria-hidden="true" />
            查看补丁
          </summary>
          {step.path ? <ProjectPath path={step.path} className="project-applied-path" /> : null}
          <ProjectDiff diff={step.appliedDiff} label="已应用补丁" />
        </details>
      ) : null}
    </div>
  )
}

export function AgentToolActivity({
  steps,
  approval,
  recovering,
  decideApproval,
}: {
  steps: readonly ToolStep[] | undefined
  approval: NonNullable<ToolStep['approval']> | undefined
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
}) {
  if (!steps?.length) return null
  const latest = steps.at(-1)!
  const priorSteps = steps.slice(0, -1)

  if (approval) {
    const isCommand = latest.tool === 'run_command' && 'program' in approval
    const fileLabels = isFileMutation(latest.tool)
      ? fileApprovalLabels[latest.tool]
      : fileApprovalLabels.edit_file
    return (
      <>
        <ToolStepsDisclosure
          steps={priorSteps}
          summary={`已完成 ${priorSteps.length} 个前期步骤`}
        />
        <ApprovalCard
          label={isCommand ? '命令预览' : '补丁预览'}
          title={isCommand ? '审批命令执行' : fileLabels.heading}
          icon={isCommand ? Terminal : FileDiff}
          target={!isCommand && latest.path ? <ProjectPath path={latest.path} /> : undefined}
          approve={isCommand ? '批准并执行' : fileLabels.confirm}
          decideApproval={decideApproval}
        >
          {isCommand ? (
            <>
              <dl className="command-fields command-preview">
                <div>
                  <dt>程序</dt>
                  <dd aria-label="程序">
                    <ProjectPath path={approval.program} />
                  </dd>
                </div>
                <div>
                  <dt>参数</dt>
                  <dd>
                    {approval.args.length ? (
                      <ol aria-label="命令参数">
                        {approval.args.map((argument, index) => (
                          <li key={index}>
                            <code>{argument}</code>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <span className="command-empty-args">无参数</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>工作目录</dt>
                  <dd>
                    <ProjectPath path={latest.path ?? '.'} />
                  </dd>
                </div>
              </dl>
              <p className="command-permission">
                正式执行使用当前 Windows 用户权限，可访问项目目录之外的文件和网络。
              </p>
            </>
          ) : 'diff' in approval ? (
            <ProjectDiff diff={approval.diff} label="补丁差异" />
          ) : null}
        </ApprovalCard>
      </>
    )
  }

  if (latest.tool === 'run_command') {
    return (
      <>
        <ToolStepsDisclosure
          steps={priorSteps}
          summary={`已执行 ${priorSteps.length} 个前期步骤`}
        />
        <CommandStepStatus step={latest} recovering={recovering} />
      </>
    )
  }

  if (isFileMutation(latest.tool)) {
    return (
      <>
        <ToolStepsDisclosure
          steps={priorSteps}
          summary={`已执行 ${priorSteps.length} 个前期步骤`}
        />
        <FileMutationOutcome
          step={latest as ToolStep & { tool: keyof typeof fileApprovalLabels }}
          recovering={recovering}
        />
      </>
    )
  }

  const summary =
    steps.length === 1
      ? stepDescription(latest, recovering)
      : `已执行 ${steps.length} 个工具步骤 · ${stepDescription(latest, recovering)}`
  return <ToolStepsDisclosure steps={steps} summary={summary} recovering={recovering} />
}
