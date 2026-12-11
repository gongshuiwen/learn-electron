import { useRef, useState } from 'react'
import { Crosshair, LoaderCircle, ShieldAlert, X } from 'lucide-react'
import type { Run } from '@/api'
import {
  Button,
  iconButtonVariants,
  Sheet,
  SheetContent,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components'
import { cn } from '@/lib'
import { buildSplitDiffRows, parseUnifiedDiff } from '../diff'
import {
  fileApprovalLabels,
  resolveArtifactStatus,
  type ApprovalDecision,
  type SessionArtifact,
} from '../state/artifacts'
import { findSameTargetRevisions } from '../state/deliverables'
import { formatCommandSummary, formatDuration } from '../state/process'
import type { DiffLayout } from '../state/use-inspector'
import { ProjectPath } from './AgentActivity'
import { FileActionIcon, ProcessCommandIcon, ProcessMcpIcon } from './ProcessPrimitives'
import { processDurationClass } from './process-styles'

const revisionSuffixByStatus: Partial<Record<SessionArtifact['status'], string>> = {
  failed: '（失败）',
  rejected: '（已拒绝）',
  superseded: '（已取代）',
  interrupted: '（已中断）',
  waiting_approval: '（待审批）',
}

function DiffView({ diff, layout, label }: { diff: string; layout: DiffLayout; label: string }) {
  const rows = parseUnifiedDiff(diff)
  if (layout === 'split') {
    const splitRows = buildSplitDiffRows(rows)
    return (
      <div className="project-diff" role="region" aria-label={label} tabIndex={0}>
        <div className="project-diff-split">
          {splitRows.map((row, index) =>
            row.kind === 'hunk' ? (
              <div className="project-diff-split-hunk" key={`hunk:${index}`}>
                {row.text}
              </div>
            ) : (
              <div className="project-diff-split-row" key={`line:${index}`}>
                <div
                  className="project-diff-split-cell"
                  data-change={row.left?.marker}
                  data-empty={!row.left || undefined}
                >
                  <span className="project-diff-number" aria-hidden="true">
                    {row.left?.number ?? ''}
                  </span>
                  <span className="project-diff-marker">{row.left?.marker ?? ''}</span>
                  <span>{row.left?.text ?? ''}</span>
                </div>
                <div
                  className="project-diff-split-cell"
                  data-change={row.right?.marker}
                  data-empty={!row.right || undefined}
                >
                  <span className="project-diff-number" aria-hidden="true">
                    {row.right?.number ?? ''}
                  </span>
                  <span className="project-diff-marker">{row.right?.marker ?? ''}</span>
                  <span>{row.right?.text ?? ''}</span>
                </div>
              </div>
            ),
          )}
        </div>
      </div>
    )
  }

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

function InspectorBody({
  artifacts,
  selected,
  diffLayout,
  recovering,
  canUpgradeAutoEdit,
  decideApproval,
  onSelectArtifact,
  onChangeDiffLayout,
  onLocateTurn,
  onClose,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  diffLayout: DiffLayout
  recovering?: Run['status'] | undefined
  canUpgradeAutoEdit: boolean
  decideApproval: ApprovalDecision
  onSelectArtifact: (id: string) => void
  onChangeDiffLayout: (layout: DiffLayout) => void
  onLocateTurn: (turnNumber: number) => void
  onClose: () => void
}) {
  const status = resolveArtifactStatus(selected, recovering)
  const isCommand = selected.kind === 'command'
  const isMcp = selected.kind === 'mcp'
  const commandSummary =
    selected.kind === 'command' ? formatCommandSummary(selected.command) : undefined
  const durationLabel = formatDuration(selected.step.durationMs)
  const heading = selected.pending
    ? isCommand
      ? '审批命令执行'
      : isMcp
        ? '审批工具调用'
        : fileApprovalLabels[selected.tool].heading
    : isMcp
      ? selected.path || selected.title
      : (commandSummary ?? selected.title)
  const regionLabel = isCommand
    ? selected.pending
      ? '命令预览'
      : '命令记录'
    : isMcp
      ? selected.pending
        ? '工具调用预览'
        : '工具调用记录'
      : selected.pending
        ? '补丁预览'
        : '补丁记录'
  const approveLabel = isCommand
    ? '批准并执行'
    : isMcp
      ? '批准并调用'
      : fileApprovalLabels[selected.tool].confirm
  const sameTargetRevisions = findSameTargetRevisions(artifacts, selected)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        data-slot="inspector-topbar"
        className="flex h-(--header-height) min-h-(--header-height) shrink-0 items-center justify-between gap-2 border-b border-border px-2.5"
      >
        <Tabs
          value={selected.id}
          onValueChange={(next) => onSelectArtifact(String(next))}
          className="h-full min-w-0 flex-1 flex-row gap-0"
        >
          <TabsList
            variant="line"
            activateOnFocus
            aria-label="会话产物列表"
            className="thin-scroll w-full justify-start overflow-x-auto px-0 py-1.5 group-data-horizontal/tabs:h-full"
          >
            {artifacts.map((artifact) => {
              const itemStatus = resolveArtifactStatus(artifact, recovering)
              const tabTitle =
                artifact.kind === 'command'
                  ? (formatCommandSummary(artifact.command) ?? artifact.title)
                  : artifact.title
              return (
                <TabsTrigger
                  key={artifact.id}
                  value={artifact.id}
                  className="flex-none shrink-0 px-2 text-xs hover:bg-accent"
                  title={`${artifact.kind === 'command' ? tabTitle : artifact.path} · 第 ${artifact.turnNumber} 轮`}
                  onClick={(event) => {
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                  }}
                >
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-input data-[tone=active]:bg-primary-text data-[tone=danger]:bg-destructive-text data-[tone=success]:bg-success data-[tone=warning]:bg-warning motion-safe:data-[pulse=true]:animate-status-pulse"
                    data-tone={itemStatus.tone}
                    data-pulse={
                      artifact.pending || artifact.status === 'applying' ? 'true' : undefined
                    }
                    aria-hidden="true"
                  />
                  <span className="max-w-[144px] truncate font-mono text-xs">{tabTitle}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                    #{artifact.turnNumber}
                  </span>
                </TabsTrigger>
              )
            })}
          </TabsList>
        </Tabs>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className={cn(iconButtonVariants({ size: 'sm' }), 'rounded-md')}
            aria-label={`定位到第 ${selected.turnNumber} 轮`}
            title={`定位到第 ${selected.turnNumber} 轮`}
            onClick={() => onLocateTurn(selected.turnNumber)}
          >
            <Crosshair aria-hidden="true" />
          </button>
          <button
            type="button"
            className={cn(iconButtonVariants({ size: 'sm' }), 'rounded-md')}
            aria-label="收起审阅台"
            title="收起审阅台"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </div>

      <section className="flex min-h-0 flex-1 flex-col" aria-label={regionLabel}>
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {isCommand ? (
                <ProcessCommandIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : isMcp ? (
                <ProcessMcpIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <FileActionIcon action={selected.tool} className="size-4 shrink-0" />
              )}
              <h3 className="text-sm leading-5 font-semibold text-foreground">{heading}</h3>
              <StatusBadge tone={status.tone} compact>
                {status.label}
              </StatusBadge>
              {durationLabel ? <span className={processDurationClass}>{durationLabel}</span> : null}
            </div>
            {selected.kind === 'diff' ? (
              <>
                <ProjectPath
                  path={selected.path}
                  className="mt-0.5 block font-mono text-xs leading-5 text-muted-foreground wrap-anywhere"
                />
                {selected.createDirs?.length ? (
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground wrap-anywhere [&_code]:font-mono [&_code]:text-xs [&_code]:text-foreground">
                    {selected.pending ? '将新建目录：' : '新建目录：'}
                    <ProjectPath path={selected.createDirs.at(-1)!} />
                    {selected.createDirs.length > 1
                      ? `（共 ${selected.createDirs.length} 级）`
                      : null}
                  </p>
                ) : null}
                {selected.summary ? (
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {selected.summary}
                  </p>
                ) : null}
              </>
            ) : null}
            {sameTargetRevisions.length > 1 ? (
              <div
                className="mt-1.5 flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="本轮同项记录"
              >
                <span className="text-xs text-muted-foreground">本轮同项记录：</span>
                {sameTargetRevisions.map((rev, revIndex) => {
                  const revSuffix =
                    revisionSuffixByStatus[rev.status] ??
                    (rev.status === 'completed' && rev.kind === 'command' ? '（通过）' : '')
                  return (
                    <button
                      key={rev.id}
                      type="button"
                      className="inline-flex items-center rounded-sm border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground aria-pressed:border-primary-text/25 aria-pressed:bg-primary-soft aria-pressed:text-primary-text"
                      aria-pressed={rev.id === selected.id}
                      onClick={() => onSelectArtifact(rev.id)}
                    >
                      第 {revIndex + 1} 次{revSuffix}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>
          {selected.kind === 'diff' && selected.diff ? (
            <div
              className="inline-flex shrink-0 rounded-md border border-border bg-accent p-0.5 text-xs"
              role="group"
              aria-label="对比视图"
            >
              <button
                type="button"
                className="rounded-sm px-2 py-0.5 font-medium text-muted-foreground transition-colors duration-100 hover:text-foreground data-[active=true]:bg-card data-[active=true]:text-foreground data-[active=true]:shadow-sm"
                aria-pressed={diffLayout === 'unified'}
                data-active={diffLayout === 'unified' || undefined}
                onClick={() => onChangeDiffLayout('unified')}
              >
                行内
              </button>
              <button
                type="button"
                className="rounded-sm px-2 py-0.5 font-medium text-muted-foreground transition-colors duration-100 hover:text-foreground data-[active=true]:bg-card data-[active=true]:text-foreground data-[active=true]:shadow-sm"
                aria-pressed={diffLayout === 'split'}
                data-active={diffLayout === 'split' || undefined}
                onClick={() => onChangeDiffLayout('split')}
              >
                并排
              </button>
            </div>
          ) : null}
        </div>

        <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-auto bg-muted [&>.project-diff]:min-h-0 [&>.project-diff]:flex-1">
          {selected.kind === 'command' || selected.kind === 'mcp' ? (
            <div className="grid gap-3 p-3.5">
              <dl className="command-fields">
                {selected.kind === 'command' ? (
                  <>
                    {selected.command ? (
                      <>
                        <div>
                          <dt>程序</dt>
                          <dd aria-label="程序">
                            <ProjectPath path={selected.command.program} />
                          </dd>
                        </div>
                        <div>
                          <dt>参数</dt>
                          <dd>
                            {selected.command.args.length ? (
                              <ol aria-label="命令参数">
                                {selected.command.args.map((argument, index) => (
                                  <li key={index}>
                                    <code>{argument}</code>
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <span className="text-xs text-muted-foreground">无参数</span>
                            )}
                          </dd>
                        </div>
                      </>
                    ) : null}
                    <div>
                      <dt>工作目录</dt>
                      <dd>
                        <ProjectPath path={selected.path} />
                      </dd>
                    </div>
                    {selected.command?.via === 'node_shim' ||
                    selected.command?.via === 'cmd_script' ? (
                      <div>
                        <dt>执行方式</dt>
                        <dd>
                          {selected.command.via === 'node_shim'
                            ? '本机 Node 入口直接执行（无 shell）'
                            : '通过 Windows cmd.exe 受控执行批处理脚本'}
                        </dd>
                      </div>
                    ) : null}
                  </>
                ) : selected.mcp ? (
                  <>
                    <div>
                      <dt>MCP 服务</dt>
                      <dd>{selected.mcp.serverName}</dd>
                    </div>
                    <div>
                      <dt>工具</dt>
                      <dd>
                        <code>{selected.mcp.toolName}</code>
                      </dd>
                    </div>
                  </>
                ) : null}
                {selected.summary ? (
                  <div>
                    <dt>摘要</dt>
                    <dd>{selected.summary}</dd>
                  </div>
                ) : null}
              </dl>

              {selected.kind === 'mcp' && selected.mcp?.argsPreview ? (
                <div
                  className="overflow-hidden rounded-lg border border-border bg-card"
                  role="region"
                  aria-label="调用参数"
                  tabIndex={0}
                >
                  <div className="flex items-center justify-between border-b border-border bg-accent px-3 py-1.5 text-xs text-muted-foreground">
                    <span>调用参数</span>
                    {selected.mcp.argsTruncated ? <span>已截断</span> : null}
                  </div>
                  <pre className="thin-scroll m-0 overflow-x-auto p-3 font-mono text-sm leading-6 text-foreground">
                    <code>{selected.mcp.argsPreview}</code>
                  </pre>
                </div>
              ) : null}

              {selected.pending ? (
                <p className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2.5 text-sm leading-[1.6] text-foreground">
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0 text-warning-text"
                    aria-hidden="true"
                  />
                  <span>
                    {selected.kind === 'mcp'
                      ? '将向 MCP 服务器发起工具调用；外部工具可能访问网络或产生副作用，请核对参数后确认。'
                      : selected.command?.via === 'cmd_script'
                        ? '将通过 Windows cmd.exe 以当前用户权限执行批处理脚本，可访问项目目录之外的文件和网络。'
                        : '正式执行使用当前 Windows 用户权限，可访问项目目录之外的文件和网络。'}
                  </span>
                </p>
              ) : null}

              {selected.status === 'applying' ? (
                <p
                  className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground"
                  role="status"
                >
                  {!recovering ? (
                    <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>{status.label}</span>
                </p>
              ) : null}

              {selected.output ? (
                <div
                  className="overflow-hidden rounded-lg border border-border bg-card"
                  role="region"
                  aria-label={selected.kind === 'mcp' ? '工具输出' : '命令输出'}
                  tabIndex={0}
                >
                  <div className="flex items-center justify-between border-b border-border bg-accent px-3 py-1.5 text-xs text-muted-foreground">
                    <span>{selected.kind === 'mcp' ? '工具输出' : '命令输出'}</span>
                    <span>{status.label}</span>
                  </div>
                  <pre className="thin-scroll m-0 overflow-x-auto p-3 font-mono text-sm leading-6 text-foreground">
                    <code>{selected.output}</code>
                  </pre>
                </div>
              ) : !selected.pending && selected.status !== 'applying' ? (
                <p className="text-sm leading-6 text-muted-foreground">
                  {selected.kind === 'mcp'
                    ? selected.status === 'rejected'
                      ? '该工具调用已被拒绝，未发送至 MCP 服务器。'
                      : selected.status === 'superseded'
                        ? '该工具调用已被后续追问取代，未执行。'
                        : '工具未返回额外文本输出。'
                    : selected.status === 'rejected'
                      ? '该命令已被拒绝，未启动进程。'
                      : selected.status === 'superseded'
                        ? '该命令已被后续追问取代，未启动进程。'
                        : '命令未产生额外终端输出。'}
                </p>
              ) : null}
            </div>
          ) : selected.diff ? (
            <>
              {selected.diffTruncated ? (
                <p
                  className="flex shrink-0 items-start gap-2 border-b border-b-warning-border bg-warning-soft px-3.5 py-2 text-sm leading-5 text-foreground"
                  role="note"
                >
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0 text-warning-text"
                    aria-hidden="true"
                  />
                  <span>
                    {selected.pending
                      ? '补丁内容超过 16 KiB，当前仅展示截断预览；批准后将按完整内容执行。'
                      : '原补丁超过 16 KiB，仅保留截断预览。'}
                  </span>
                </p>
              ) : null}
              <DiffView
                diff={selected.diff}
                layout={diffLayout}
                label={selected.pending ? '补丁差异' : '已应用补丁'}
              />
            </>
          ) : (
            <div className="p-4">
              <p className="text-sm leading-6 text-muted-foreground">
                {selected.status === 'rejected'
                  ? '该文件修改已被拒绝，工作区未发生改动。'
                  : selected.status === 'superseded'
                    ? '该补丁已被你的直接追问取代，未写入工作区。'
                    : selected.status === 'interrupted'
                      ? '该文件操作已中断，请核对工作区状态。'
                      : '暂无可展示的补丁内容。'}
              </p>
            </div>
          )}
        </div>

        {selected.pending ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-3.5 py-2.5 [&_[data-slot=button]]:max-[600px]:min-h-9">
            <span className="text-xs text-muted-foreground">
              {recovering ? '正在重连… 审批已暂停' : '不满意也可直接在左侧提修改意见'}
            </span>
            <div className="ms-auto flex shrink-0 items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('reject')}
              >
                拒绝
              </Button>
              {canUpgradeAutoEdit ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!decideApproval}
                  title="批准本次操作，并将本会话切换为「自动改文件」（删除与命令仍需审批）"
                  onClick={() =>
                    void decideApproval?.('approve', { upgradeExecutionMode: 'auto_edit' })
                  }
                >
                  批准并自动改文件
                </Button>
              ) : null}
              <Button
                size="sm"
                disabled={!decideApproval}
                onClick={() => void decideApproval?.('approve')}
              >
                {approveLabel}
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}

export function ArtifactInspector({
  open,
  narrow,
  widthPercent,
  maxWidthPercent = 58,
  artifacts,
  selected,
  diffLayout,
  recovering,
  canUpgradeAutoEdit = false,
  decideApproval,
  onSelectArtifact,
  onChangeDiffLayout,
  onResizeWidth,
  onLocateTurn,
  onClose,
}: {
  open: boolean
  narrow: boolean
  widthPercent: number
  maxWidthPercent?: number
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact | undefined
  diffLayout: DiffLayout
  recovering?: Run['status'] | undefined
  canUpgradeAutoEdit?: boolean
  decideApproval: ApprovalDecision
  onSelectArtifact: (id: string) => void
  onChangeDiffLayout: (layout: DiffLayout) => void
  onResizeWidth: (widthPercent: number) => void
  onLocateTurn: (turnNumber: number) => void
  onClose: () => void
}) {
  const paneRef = useRef<HTMLElement>(null)
  const [resizing, setResizing] = useState(false)

  if (!open || !selected || !artifacts.length) return null

  const body = (
    <InspectorBody
      artifacts={artifacts}
      selected={selected}
      diffLayout={diffLayout}
      recovering={recovering}
      canUpgradeAutoEdit={canUpgradeAutoEdit}
      decideApproval={decideApproval}
      onSelectArtifact={onSelectArtifact}
      onChangeDiffLayout={onChangeDiffLayout}
      onLocateTurn={onLocateTurn}
      onClose={onClose}
    />
  )

  if (narrow) {
    return (
      <Sheet
        open
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
      >
        <SheetContent side="right" aria-label="随行审阅台">
          <div className="flex h-full w-[min(460px,calc(100vw-24px))] flex-col border-s border-border bg-sidebar shadow-lg">
            {body}
          </div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <>
      <div
        className="relative z-(--z-resizer) -ms-0.5 -me-[3px] w-[5px] shrink-0 cursor-col-resize touch-none before:absolute before:inset-y-0 before:start-0.5 before:w-0.5 before:bg-primary-text before:opacity-0 before:transition-opacity before:duration-100 before:content-[''] hover:before:opacity-100 focus-visible:before:opacity-100 data-[resizing=true]:before:opacity-100"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整审阅台宽度"
        aria-valuenow={widthPercent}
        aria-valuemin={28}
        aria-valuemax={maxWidthPercent}
        tabIndex={0}
        data-resizing={resizing || undefined}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            onResizeWidth(widthPercent + 3)
          } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            onResizeWidth(widthPercent - 3)
          } else if (event.key === 'Home') {
            event.preventDefault()
            onResizeWidth(28)
          } else if (event.key === 'End') {
            event.preventDefault()
            onResizeWidth(maxWidthPercent)
          }
        }}
        onPointerDown={(event) => {
          const container = paneRef.current?.parentElement
          if (!container) return
          event.preventDefault()
          setResizing(true)
          const rect = container.getBoundingClientRect()
          const onMove = (moveEvent: PointerEvent) => {
            const rightPx = rect.right - moveEvent.clientX
            onResizeWidth((rightPx / rect.width) * 100)
          }
          const onUp = () => {
            setResizing(false)
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
          }
          window.addEventListener('pointermove', onMove)
          window.addEventListener('pointerup', onUp)
        }}
      />
      <aside
        ref={paneRef}
        className="flex min-h-0 max-w-[60%] min-w-[280px] shrink-0 flex-col border-s border-border bg-sidebar"
        aria-label="随行审阅台"
        style={{ width: `${widthPercent}%` }}
      >
        {body}
      </aside>
    </>
  )
}
