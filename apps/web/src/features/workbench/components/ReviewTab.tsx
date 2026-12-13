import { useMemo, useRef, useState } from 'react'
import { ChevronDown, Crosshair, GitBranch, Maximize2 } from 'lucide-react'
import type { Run } from '@/api'
import {
  Button,
  DiffLayoutControls,
  DiffReader,
  DiffStatsBadges,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuTrigger,
  EmptyState,
  SmartPath,
  StatusDot,
  type DiffReaderHandle,
} from '@/components'
import { cn, isMarkdownPath } from '@/lib'
import {
  fileApprovalLabels,
  hasArtifactDiff,
  resolveArtifactStatus,
  type ApprovalDecision,
  type FileChangeArtifact,
} from '../state/artifacts'
import {
  buildReviewTurnModel,
  type InspectorNavEntry,
  type ReviewTurnGroup,
} from '../state/inspector-nav'
import type { WorkbenchQuoteRef } from '../state/quote'
import { useArtifactReviewControls, type WorkbenchController } from '../state/use-workbench'
import {
  ArtifactApprovalFooter,
  ArtifactFilePager,
  ArtifactRevisionBar,
  ArtifactStatusPill,
  DiffFileBarActions,
  EntryKindIcon,
  EntryStatusDot,
  TruncatedDiffBanner,
  TurnMenuRadioItem,
} from './InspectorArtifactNav'

function DockedFileRow({
  entry,
  active,
  recovering,
  onSelect,
}: {
  entry: InspectorNavEntry
  active: boolean
  recovering?: Run['status'] | undefined
  onSelect: (id: string) => void
}) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-xs transition-colors',
        active
          ? 'bg-selected font-medium text-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
      aria-current={active ? 'true' : undefined}
      title={`${entry.detail} · 第 ${entry.turnNumber} 轮`}
      onClick={() => onSelect(entry.id)}
    >
      <EntryStatusDot artifact={entry.artifact} recovering={recovering} />
      <EntryKindIcon artifact={entry.artifact} />
      <span className="min-w-0 flex-1 truncate font-mono">
        <SmartPath path={entry.artifact.path} />
      </span>
      {entry.revisionCount > 1 ? (
        <span className="shrink-0 rounded-sm bg-accent px-1 font-mono text-[11px] leading-4 text-muted-foreground tabular-nums">
          ×{entry.revisionCount}
        </span>
      ) : null}
      {entry.diffStats ? (
        <DiffStatsBadges stats={entry.diffStats} truncated={Boolean(entry.diffTruncated)} />
      ) : null}
    </button>
  )
}

function ReviewTurnPicker({
  turns,
  activeTurn,
  onSelectArtifact,
}: {
  turns: readonly ReviewTurnGroup[]
  activeTurn: ReviewTurnGroup
  onSelectArtifact: (id: string) => void
}) {
  if (turns.length <= 1) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot="review-turn-trigger"
        aria-label="切换审阅轮次"
        title={`当前：第 ${activeTurn.turnNumber} 轮（${activeTurn.files.length} 个文件）`}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-background px-2 text-xs font-medium text-foreground tabular-nums transition-colors duration-100 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected pointer-coarse:h-9"
      >
        {activeTurn.hasPending ? (
          <StatusDot kind="warn" pulse />
        ) : activeTurn.hasFailed ? (
          <StatusDot kind="danger" />
        ) : null}
        <span>第 {activeTurn.turnNumber} 轮</span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[min(320px,calc(100vw-24px))] max-w-[min(320px,calc(100vw-24px))]"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>选择审阅轮次（共 {turns.length} 轮）</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={activeTurn.messageId}
            onValueChange={(next) => {
              const target = turns.find((turn) => turn.messageId === next)
              if (target) onSelectArtifact(target.defaultArtifactId)
            }}
          >
            {turns.map((turn) => (
              <TurnMenuRadioItem
                key={turn.messageId}
                value={turn.messageId}
                turnNumber={turn.turnNumber}
                countLabel={`${turn.files.length} 个文件`}
                prompt={turn.prompt}
                hasPending={turn.hasPending}
                hasFailed={turn.hasFailed}
              />
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function TurnPatchReview({
  workbench,
  selected,
  turnModel,
  recovering,
  decideApproval,
  onLocateTurn,
  onQuote,
}: {
  workbench: WorkbenchController
  selected: FileChangeArtifact
  turnModel: ReturnType<typeof buildReviewTurnModel>
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onLocateTurn: (turnNumber: number) => void
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const { isProjectWorkspace, diffLayout, diffWrap } = workbench
  const { turns, activeTurn } = turnModel
  const activeTurnArtifacts = activeTurn.artifacts
  const status = resolveArtifactStatus(selected, recovering)
  const isAcp = selected.kind === 'acp'
  const canFullscreen = hasArtifactDiff(selected)
  const canOpenSource = Boolean(
    isProjectWorkspace &&
    selected.fileChangeKind !== 'deleted' &&
    selected.path &&
    selected.path !== '.',
  )
  const heading = selected.pending
    ? isAcp
      ? '审批代理文件修改'
      : fileApprovalLabels[selected.tool].heading
    : isAcp && selected.acp
      ? `${selected.acp.profileName} / ${selected.acp.title}`
      : selected.title
  const approveLabel = isAcp ? '批准并继续' : fileApprovalLabels[selected.tool].confirm
  const { diffAnalysis, activeHunk, setActiveHunk, onKeyDown } = useArtifactReviewControls({
    artifacts: activeTurnArtifacts,
    selected,
    onSelectArtifact: workbench.openArtifact,
  })
  // 只要会话任一轮次存在多文件变更即保持左侧停靠栏稳定，避免切轮时发生横向布局跳变。
  const showDockedList = turns.some((turn) => turn.files.length > 1)

  const readerRef = useRef<DiffReaderHandle>(null)
  const readerKey = `${selected.id}:${selected.status}`
  const defaultReading = Boolean(
    selected.diff && isMarkdownPath(selected.path) && !selected.pending && !selected.diffTruncated,
  )
  const [readingOverride, setReadingOverride] = useState<{ key: string; reading: boolean } | null>(
    null,
  )
  const mdReading = readingOverride?.key === readerKey ? readingOverride.reading : defaultReading
  const hasDiff = Boolean(selected.diff)
  const singleSide = Boolean(diffAnalysis?.singleSide)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" onKeyDown={onKeyDown}>
      {/* Left navigation (turn + locate | file pager) / Right view controls (layout + wrap + fullscreen) */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-2.5 py-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex shrink-0 items-center gap-0.5">
            {turns.length > 1 ? (
              <ReviewTurnPicker
                turns={turns}
                activeTurn={activeTurn}
                onSelectArtifact={workbench.openArtifact}
              />
            ) : (
              <span className="px-1 text-xs font-medium text-muted-foreground tabular-nums">
                第 {activeTurn.turnNumber} 轮
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 rounded-md text-muted-foreground hover:text-foreground"
              aria-label={`定位到第 ${selected.turnNumber} 轮`}
              title={`在对话中定位到第 ${selected.turnNumber} 轮`}
              onClick={() => onLocateTurn(selected.turnNumber)}
            >
              <Crosshair className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
          <ArtifactFilePager
            artifacts={activeTurnArtifacts}
            selected={selected}
            recovering={recovering}
            onSelectArtifact={workbench.openArtifact}
          />
          <ArtifactRevisionBar
            artifacts={activeTurnArtifacts}
            selected={selected}
            onSelectArtifact={workbench.openArtifact}
            inline
          />
        </div>

        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          <DiffLayoutControls
            layout={diffLayout}
            wrap={diffWrap}
            showLayout={hasDiff && !mdReading && !singleSide}
            showWrap={hasDiff && !mdReading}
            onChangeLayout={(next) => {
              readerRef.current?.rememberPosition()
              workbench.setDiffLayout(next)
            }}
            onChangeWrap={(next) => {
              readerRef.current?.rememberPosition()
              workbench.setDiffWrap(next)
            }}
          />
          {canFullscreen ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 rounded-md text-muted-foreground hover:text-foreground"
              aria-label="宽幅审阅"
              title="宽幅审阅"
              onClick={workbench.openFullscreen}
            >
              <Maximize2 className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showDockedList ? (
          <aside
            data-slot="review-docked-list"
            aria-label="本轮变更列表"
            className="thin-scroll hidden w-[224px] shrink-0 flex-col gap-0.5 overflow-y-auto border-e border-border bg-card/50 p-2 @min-[700px]/workbench:flex"
          >
            <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground tabular-nums">
              第 {activeTurn.turnNumber} 轮 · 文件 ({activeTurn.files.length})
            </div>
            {activeTurn.files.map((entry) => (
              <DockedFileRow
                key={entry.id}
                entry={entry}
                active={entry.artifactIds.includes(selected.id)}
                recovering={recovering}
                onSelect={workbench.openArtifact}
              />
            ))}
          </aside>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <section
            className="flex min-h-0 flex-1 flex-col"
            aria-label={selected.pending ? '补丁预览' : '补丁记录'}
          >
            <div
              data-slot="review-file-bar"
              className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-2.5 py-1.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <code
                  title={selected.path}
                  className="min-w-0 truncate font-mono text-xs leading-5 text-muted-foreground"
                >
                  {selected.path}
                </code>
                {selected.pending ? (
                  <h3 className="inline-flex h-5 shrink-0 items-center rounded-full border border-warning-border bg-warning-soft px-2 text-[11px] font-medium whitespace-nowrap text-warning-text">
                    {heading}
                  </h3>
                ) : (
                  <ArtifactStatusPill tone={status.tone} label={status.label} />
                )}
                {isAcp && selected.acp ? (
                  <span className="shrink-0 rounded-full bg-secondary px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground">
                    {selected.acp.profileName}
                  </span>
                ) : null}
                <DiffStatsBadges
                  stats={selected.diffStats}
                  truncated={Boolean(selected.diffTruncated)}
                />
              </div>

              <DiffFileBarActions
                canOpenSource={canOpenSource}
                onOpenSource={() => workbench.openFile(selected.path)}
                diffPath={selected.path}
                diffSnippet={hasArtifactDiff(selected) ? selected.diff : undefined}
                quoteLabel="引用当前补丁到对话"
                onQuote={onQuote}
              />
            </div>

            <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-auto">
              {selected.diff ? (
                <>
                  {selected.diffTruncated ? (
                    <TruncatedDiffBanner pending={selected.pending} />
                  ) : null}
                  <DiffReader
                    key={readerKey}
                    readerRef={readerRef}
                    hideLayoutControls
                    onReadingChange={(reading) => setReadingOverride({ key: readerKey, reading })}
                    file={selected}
                    analysis={diffAnalysis}
                    layout={diffLayout}
                    wrap={diffWrap}
                    activeHunk={activeHunk}
                    onActiveHunkChange={setActiveHunk}
                    onChangeLayout={workbench.setDiffLayout}
                    onChangeWrap={workbench.setDiffWrap}
                    onOpenFullscreen={workbench.openFullscreen}
                    label={selected.pending ? '补丁差异' : '已应用补丁'}
                  />
                </>
              ) : (
                <div className="flex flex-col gap-1 px-3.5 py-3">
                  {selected.summary ? (
                    <p className="text-xs leading-5 text-foreground/85">{selected.summary}</p>
                  ) : null}
                  <p className="text-xs leading-5 text-muted-foreground">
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
                acpOptions={isAcp ? selected.approvalOptions : undefined}
                recovering={recovering}
                decideApproval={decideApproval}
              />
            ) : null}
          </section>
        </div>
      </div>
    </div>
  )
}

export function ReviewTab({
  workbench,
  recovering,
  decideApproval,
  onLocateTurn,
  onQuote,
}: {
  workbench: WorkbenchController
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onLocateTurn: (turnNumber: number) => void
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const turnModel = useMemo(
    () =>
      workbench.selectedReview && workbench.reviewArtifacts.length > 0
        ? buildReviewTurnModel(workbench.reviewArtifacts, workbench.selectedReview)
        : null,
    [workbench.reviewArtifacts, workbench.selectedReview],
  )

  if (workbench.selectedReview && turnModel) {
    return (
      <TurnPatchReview
        workbench={workbench}
        selected={workbench.selectedReview}
        turnModel={turnModel}
        recovering={recovering}
        decideApproval={decideApproval}
        onLocateTurn={onLocateTurn}
        onQuote={onQuote}
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <EmptyState
        title="暂无 Agent 文件修改"
        hint={
          workbench.isProjectWorkspace
            ? '待 Agent 提出或写入文件补丁后，这里会按轮次集中展示审阅与审批；现在也可以查看工作区 Git 或浏览源码。'
            : '当前对话尚无 Agent 文件补丁记录。'
        }
        action={
          workbench.isProjectWorkspace ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => workbench.setActiveTab('git')}>
                <GitBranch className="size-3.5" aria-hidden="true" />
                查看工作区 Git
              </Button>
              <Button variant="ghost" size="sm" onClick={() => workbench.setActiveTab('files')}>
                浏览项目文件
              </Button>
            </div>
          ) : undefined
        }
      />
    </div>
  )
}
