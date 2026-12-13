import { useEffect, useRef, type HTMLAttributes } from 'react'
import { Crosshair, Maximize2, ShieldAlert, X } from 'lucide-react'
import type { Run } from '@/api'
import { Button, InlineBanner, Sheet, SheetContent, Spinner, StatusBadge } from '@/components'
import {
  fileApprovalLabels,
  hasArtifactDiff,
  isFileChangeArtifact,
  resolveArtifactStatus,
  type ApprovalDecision,
  type SessionArtifact,
} from '../state/artifacts'
import { formatCommandSummary, formatDuration } from '../state/process'
import { useArtifactReviewControls, type DiffLayout } from '../state/use-inspector'
import { ProjectPath } from './AgentActivity'
import { DiffReader } from './DiffReader'
import {
  ArtifactApprovalFooter,
  ArtifactRevisionBar,
  CreateDirsNotice,
  InspectorArtifactNav,
  TruncatedDiffBanner,
} from './InspectorArtifactNav'
import {
  DiffStatsBadges,
  FileActionIcon,
  ProcessCommandIcon,
  ProcessMcpIcon,
} from './ProcessPrimitives'
import { processDurationClass } from './process-styles'

function emptyOutputMessage(selected: SessionArtifact): string {
  const noun = selected.kind === 'acp' ? '代理操作' : selected.kind === 'mcp' ? '工具调用' : '命令'
  if (selected.status === 'rejected') {
    if (selected.kind === 'acp') return '该代理操作已被拒绝，未允许继续执行。'
    if (selected.kind === 'mcp') return '该工具调用已被拒绝，未发送至 MCP 服务器。'
    return '该命令已被拒绝，未启动进程。'
  }
  if (selected.status === 'superseded') {
    return `该${noun}已被后续追问取代，未${selected.kind === 'command' ? '启动进程' : '执行'}。`
  }
  return selected.kind === 'command' ? '命令未产生额外终端输出。' : '工具未返回额外文本输出。'
}

function InspectorBody({
  artifacts,
  selected,
  diffLayout,
  diffWrap,
  recovering,
  decideApproval,
  onSelectArtifact,
  onChangeDiffLayout,
  onChangeDiffWrap,
  onOpenFullscreen,
  onLocateTurn,
  onClose,
}: {
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact
  diffLayout: DiffLayout
  diffWrap: boolean
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onSelectArtifact: (id: string) => void
  onChangeDiffLayout: (layout: DiffLayout) => void
  onChangeDiffWrap: (wrap: boolean) => void
  onOpenFullscreen?: (() => void) | undefined
  onLocateTurn: (turnNumber: number) => void
  onClose: () => void
}) {
  const status = resolveArtifactStatus(selected, recovering)
  const isCommand = selected.kind === 'command'
  const isMcp = selected.kind === 'mcp'
  const isAcp = selected.kind === 'acp'
  const isExternalTool = isMcp || isAcp
  const isDiff = selected.kind === 'diff'
  const acpDiffFile = isAcp && hasArtifactDiff(selected) ? selected : undefined
  const canFullscreen = Boolean(hasArtifactDiff(selected) && onOpenFullscreen)
  const commandSummary = isCommand ? formatCommandSummary(selected.command) : undefined
  const durationLabel = formatDuration(selected.step.durationMs)
  const heading = selected.pending
    ? isCommand
      ? '审批命令执行'
      : isAcp
        ? '审批代理工具调用'
        : isMcp
          ? '审批工具调用'
          : fileApprovalLabels[selected.tool].heading
    : isMcp
      ? selected.path || selected.title
      : isAcp
        ? selected.acp
          ? `${selected.acp.profileName} / ${selected.acp.title}`
          : selected.title
        : (commandSummary ?? selected.title)
  const regionLabel = isCommand
    ? selected.pending
      ? '命令预览'
      : '命令记录'
    : isExternalTool
      ? selected.pending
        ? '工具调用预览'
        : '工具调用记录'
      : selected.pending
        ? '补丁预览'
        : '补丁记录'
  const approveLabel = isCommand
    ? '批准并执行'
    : isAcp
      ? '批准并继续'
      : isMcp
        ? '批准并调用'
        : fileApprovalLabels[selected.tool].confirm
  const toolArgs =
    isMcp && selected.mcp?.argsPreview
      ? { text: selected.mcp.argsPreview, truncated: Boolean(selected.mcp.argsTruncated) }
      : isAcp && selected.acp?.inputPreview
        ? { text: selected.acp.inputPreview, truncated: Boolean(selected.acp.inputTruncated) }
        : undefined
  const { diffAnalysis, activeHunk, setActiveHunk, onKeyDown } = useArtifactReviewControls({
    artifacts,
    selected,
    onSelectArtifact,
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <div
        data-slot="inspector-topbar"
        className="flex h-10 min-h-10 shrink-0 items-center justify-between gap-1.5 px-2"
      >
        <InspectorArtifactNav
          artifacts={artifacts}
          selected={selected}
          recovering={recovering}
          onSelectArtifact={onSelectArtifact}
        />
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={`定位到第 ${selected.turnNumber} 轮`}
            title={`定位到第 ${selected.turnNumber} 轮`}
            onClick={() => onLocateTurn(selected.turnNumber)}
          >
            <Crosshair aria-hidden="true" />
          </Button>
          {canFullscreen ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label="宽幅审阅"
              title="宽幅审阅"
              onClick={onOpenFullscreen}
            >
              <Maximize2 aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label="收起审阅台"
            title="收起审阅台"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      <section className="flex min-h-0 flex-1 flex-col" aria-label={regionLabel}>
        <div className="flex shrink-0 flex-col gap-1 px-3 pt-0.5 pb-2">
          {selected.pending || !isDiff ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {isFileChangeArtifact(selected) ? (
                <FileActionIcon action={selected.fileChangeKind} className="size-4 shrink-0" />
              ) : isCommand ? (
                <ProcessCommandIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <ProcessMcpIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
              <h3
                className="min-w-0 truncate text-sm leading-5 font-semibold text-foreground"
                title={heading}
              >
                {heading}
              </h3>
              <StatusBadge tone={status.tone} compact>
                {status.label}
              </StatusBadge>
              {isDiff || acpDiffFile ? (
                <DiffStatsBadges
                  stats={
                    selected.kind === 'diff' || selected.kind === 'acp'
                      ? selected.diffStats
                      : undefined
                  }
                  truncated={Boolean(
                    selected.kind === 'diff' || selected.kind === 'acp'
                      ? selected.diffTruncated
                      : false,
                  )}
                />
              ) : null}
              {durationLabel ? <span className={processDurationClass}>{durationLabel}</span> : null}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <code
                title={selected.path}
                className="min-w-0 flex-1 truncate font-mono text-xs leading-5 text-muted-foreground"
              >
                {selected.path}
              </code>
              <StatusBadge tone={status.tone} compact>
                {status.label}
              </StatusBadge>
              <DiffStatsBadges
                stats={selected.diffStats}
                truncated={Boolean(selected.diffTruncated)}
              />
              {durationLabel ? <span className={processDurationClass}>{durationLabel}</span> : null}
            </div>
          )}

          {isDiff && selected.pending ? (
            <code
              title={selected.path}
              className="block font-mono text-xs leading-5 text-muted-foreground wrap-anywhere"
            >
              {selected.path}
            </code>
          ) : null}

          {isDiff ? (
            <CreateDirsNotice dirs={selected.createDirs} pending={selected.pending} />
          ) : null}

          {isDiff && selected.summary ? (
            <p className="text-xs leading-5 text-muted-foreground">{selected.summary}</p>
          ) : null}

          <ArtifactRevisionBar
            artifacts={artifacts}
            selected={selected}
            onSelectArtifact={onSelectArtifact}
            className="mt-0.5"
          />
        </div>

        <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-auto">
          {isCommand || isExternalTool ? (
            <div className="grid gap-3 p-3.5">
              <dl className="command-fields">
                {isCommand ? (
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
                ) : isMcp && selected.mcp ? (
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
                ) : isAcp && selected.acp ? (
                  <>
                    <div>
                      <dt>ACP 代理</dt>
                      <dd>{selected.acp.profileName}</dd>
                    </div>
                    <div>
                      <dt>工具</dt>
                      <dd>
                        <code>{selected.acp.toolName}</code>
                      </dd>
                    </div>
                    {selected.acp.kind ? (
                      <div>
                        <dt>类别</dt>
                        <dd>{selected.acp.kind}</dd>
                      </div>
                    ) : null}
                    {selected.acp.locations?.length ? (
                      <div>
                        <dt>涉及位置</dt>
                        <dd>
                          <ol>
                            {selected.acp.locations.map((loc, index) => (
                              <li key={index}>
                                <ProjectPath path={loc} />
                              </li>
                            ))}
                          </ol>
                        </dd>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {selected.summary ? (
                  <div>
                    <dt>摘要</dt>
                    <dd>{selected.summary}</dd>
                  </div>
                ) : null}
              </dl>

              {toolArgs ? (
                <div
                  className="overflow-hidden rounded-lg border border-border bg-card"
                  role="region"
                  aria-label="调用参数"
                  tabIndex={0}
                >
                  <div className="flex items-center justify-between bg-accent px-3 py-1.5 text-xs text-muted-foreground">
                    <span>调用参数</span>
                    {toolArgs.truncated ? <span>已截断</span> : null}
                  </div>
                  <pre className="thin-scroll m-0 overflow-x-auto p-3 font-mono text-sm leading-6 text-foreground">
                    <code>{toolArgs.text}</code>
                  </pre>
                </div>
              ) : null}

              {selected.pending ? (
                <InlineBanner kind="warn" flush className="leading-[1.6]">
                  <ShieldAlert aria-hidden="true" />
                  <span>
                    {isAcp
                      ? '外部 ACP 代理请求执行该操作；可能修改项目文件、执行命令或访问网络，请核对详情后确认。'
                      : isMcp
                        ? '将向 MCP 服务器发起工具调用；外部工具可能访问网络或产生副作用，请核对参数后确认。'
                        : selected.command?.via === 'cmd_script'
                          ? '将通过 Windows cmd.exe 以当前用户权限执行批处理脚本，可访问项目目录之外的文件和网络。'
                          : '正式执行使用当前 Windows 用户权限，可访问项目目录之外的文件和网络。'}
                  </span>
                </InlineBanner>
              ) : null}

              {selected.status === 'applying' ? (
                <p
                  className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground"
                  role="status"
                >
                  {!recovering ? <Spinner aria-hidden="true" /> : null}
                  <span>{status.label}</span>
                </p>
              ) : null}

              {acpDiffFile ? (
                <div className="flex min-h-[220px] flex-col overflow-hidden rounded-lg border border-border bg-background">
                  {acpDiffFile.diffTruncated ? (
                    <TruncatedDiffBanner pending={acpDiffFile.pending} />
                  ) : null}
                  <DiffReader
                    key={acpDiffFile.id + ':' + acpDiffFile.status}
                    file={acpDiffFile}
                    analysis={diffAnalysis}
                    layout={diffLayout}
                    wrap={diffWrap}
                    activeHunk={activeHunk}
                    onActiveHunkChange={setActiveHunk}
                    onChangeLayout={onChangeDiffLayout}
                    onChangeWrap={onChangeDiffWrap}
                    onOpenFullscreen={onOpenFullscreen}
                    label={acpDiffFile.pending ? '补丁差异' : '已应用补丁'}
                  />
                </div>
              ) : null}

              {selected.output ? (
                <div
                  className="overflow-hidden rounded-lg border border-border bg-card"
                  role="region"
                  aria-label={isExternalTool ? '工具输出' : '命令输出'}
                  tabIndex={0}
                >
                  <div className="flex items-center justify-between bg-accent px-3 py-1.5 text-xs text-muted-foreground">
                    <span>{isExternalTool ? '工具输出' : '命令输出'}</span>
                    <span>{status.label}</span>
                  </div>
                  <pre className="thin-scroll m-0 overflow-x-auto p-3 font-mono text-sm leading-6 text-foreground">
                    <code>{selected.output}</code>
                  </pre>
                </div>
              ) : !acpDiffFile && !selected.pending && selected.status !== 'applying' ? (
                <p className="text-sm leading-6 text-muted-foreground">
                  {emptyOutputMessage(selected)}
                </p>
              ) : null}
            </div>
          ) : selected.diff ? (
            <>
              {selected.diffTruncated ? <TruncatedDiffBanner pending={selected.pending} /> : null}
              <DiffReader
                key={selected.id + ':' + selected.status}
                file={selected}
                analysis={diffAnalysis}
                layout={diffLayout}
                wrap={diffWrap}
                activeHunk={activeHunk}
                onActiveHunkChange={setActiveHunk}
                onChangeLayout={onChangeDiffLayout}
                onChangeWrap={onChangeDiffWrap}
                onOpenFullscreen={onOpenFullscreen}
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
          <ArtifactApprovalFooter
            hint="不满意也可直接在左侧提修改意见"
            approveLabel={approveLabel}
            acpOptions={selected.kind === 'acp' ? selected.approvalOptions : undefined}
            recovering={recovering}
            decideApproval={decideApproval}
          />
        ) : null}
      </section>
    </div>
  )
}

const splitGapPx = 8

export type InspectorView =
  | 'drawer'
  | {
      value: number
      minWidth: number
      minPrimaryWidth: number
      handleProps: HTMLAttributes<HTMLDivElement>
    }

export function ArtifactInspector({
  view,
  artifacts,
  selected,
  diffLayout,
  diffWrap,
  recovering,
  decideApproval,
  onSelectArtifact,
  onChangeDiffLayout,
  onChangeDiffWrap,
  onOpenFullscreen,
  onLocateTurn,
  onClose,
}: {
  view: InspectorView
  artifacts: readonly SessionArtifact[]
  selected: SessionArtifact | undefined
  diffLayout: DiffLayout
  diffWrap: boolean
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onSelectArtifact: (id: string) => void
  onChangeDiffLayout: (layout: DiffLayout) => void
  onChangeDiffWrap: (wrap: boolean) => void
  onOpenFullscreen?: (() => void) | undefined
  onLocateTurn: (turnNumber: number) => void
  onClose: () => void
}) {
  const separator = useRef<HTMLDivElement>(null)
  const drawer = view === 'drawer'
  const wasDrawer = useRef(drawer)
  useEffect(() => {
    // Re-docking can replace the element that originally opened the drawer.
    if (wasDrawer.current && !drawer && document.activeElement === document.body) {
      separator.current?.focus({ preventScroll: true })
    }
    wasDrawer.current = drawer
  }, [drawer])

  if (!selected || !artifacts.length) return null

  const body = (
    <InspectorBody
      artifacts={artifacts}
      selected={selected}
      diffLayout={diffLayout}
      diffWrap={diffWrap}
      recovering={recovering}
      decideApproval={decideApproval}
      onSelectArtifact={onSelectArtifact}
      onChangeDiffLayout={onChangeDiffLayout}
      onChangeDiffWrap={onChangeDiffWrap}
      onOpenFullscreen={onOpenFullscreen}
      onLocateTurn={onLocateTurn}
      onClose={onClose}
    />
  )

  if (drawer) {
    return (
      <Sheet
        open
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
      >
        <SheetContent side="right" aria-label="随行审阅台">
          <div className="flex h-full w-[min(460px,calc(100vw-24px))] flex-col border-s border-border bg-background shadow-lg">
            {body}
          </div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <>
      <div
        className="relative z-(--z-resizer) w-2 shrink-0 cursor-col-resize touch-none before:absolute before:inset-y-(--radius-xl) before:start-[3px] before:w-0.5 before:rounded-full before:bg-primary-text before:opacity-0 before:transition-opacity before:delay-100 before:duration-150 before:content-[''] hover:before:opacity-90 focus-visible:before:opacity-100 focus-visible:before:delay-0 data-[resizing=true]:before:opacity-100 data-[resizing=true]:before:delay-0"
        ref={separator}
        role="separator"
        aria-orientation="vertical"
        aria-label="调整审阅台宽度"
        aria-valuetext={`${view.value}%`}
        {...view.handleProps}
      />
      <aside
        className="workbench-surface flex min-h-0 min-w-0 shrink-0 flex-col shadow-2xs"
        aria-label="随行审阅台"
        style={{
          width: `clamp(${view.minWidth}px, calc(${view.value}% - ${splitGapPx}px), calc(100% - ${view.minPrimaryWidth + splitGapPx}px))`,
        }}
      >
        {body}
      </aside>
    </>
  )
}
