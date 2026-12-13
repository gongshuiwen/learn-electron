import { useEffect, useRef, type HTMLAttributes } from 'react'
import {
  Activity,
  Columns2,
  Eye,
  Folder,
  GitBranch,
  GitPullRequest,
  Maximize2,
  PanelRight,
  Terminal,
  X,
} from 'lucide-react'
import type { Run } from '@/api'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  StatusDot,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components'
import { cn, isMarkdownPath } from '@/lib'
import type { ApprovalDecision } from '../state/artifacts'
import { expandGitReviewItems } from '../state/git-items'
import type { WorkbenchQuoteRef } from '../state/quote'
import type { WorkbenchController, WorkbenchTab } from '../state/use-workbench'
import { useWorkspaceGitStatusQuery } from '../state/workspace-queries'
import { FilesTab } from './FilesTab'
import { GitTab } from './GitTab'
import { OutputDrawer } from './OutputDrawer'
import { PreviewTab } from './PreviewTab'
import { ReviewTab } from './ReviewTab'
import { RunsTab } from './RunsTab'

export type WorkbenchPreset = 'split' | 'wide' | 'focus'

const splitGapPx = 8

export type WorkbenchView =
  | 'drawer'
  | 'focus'
  | {
      value: number
      minWidth: number
      minPrimaryWidth: number
      handleProps: HTMLAttributes<HTMLDivElement>
    }

const presetMeta: Record<WorkbenchPreset, { label: string; hint: string }> = {
  split: { label: '标准分栏', hint: '对话与工作台均衡并排' },
  wide: { label: '宽工作台', hint: '自动收起左会话栏，为工作台让位' },
  focus: { label: '专注展开', hint: '工作台占满主区，顶栏一键返回' },
}

const workbenchTabTriggerClass =
  'h-full flex-none gap-1.5 rounded-none border-0 px-2.5 py-0 text-xs font-medium text-muted-foreground hover:text-foreground data-active:text-foreground group-data-horizontal/tabs:after:inset-x-1.5 group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-0.5 group-data-horizontal/tabs:after:bg-primary-text forced-colors:data-active:after:border-b-2 forced-colors:data-active:after:border-[Highlight] @max-[480px]/workbench:px-2'

const workbenchTabCountClass =
  'inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 text-[11px] leading-none font-normal text-muted-foreground tabular-nums [[data-active]_&]:bg-selected [[data-active]_&]:text-foreground @max-[480px]/workbench:hidden'

function PresetIcon({ preset }: { preset: WorkbenchPreset }) {
  if (preset === 'focus') return <Maximize2 className="size-3.5" aria-hidden="true" />
  if (preset === 'wide') return <PanelRight className="size-3.5" aria-hidden="true" />
  return <Columns2 className="size-3.5" aria-hidden="true" />
}

function WorkbenchBody({
  workbench,
  drawer,
  preset,
  recovering,
  decideApproval,
  onChangePreset,
  onLocateTurn,
  onQuote,
}: {
  workbench: WorkbenchController
  drawer: boolean
  preset?: WorkbenchPreset | undefined
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onChangePreset?: ((next: WorkbenchPreset) => void) | undefined
  onLocateTurn: (turnNumber: number) => void
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const isProject = workbench.isProjectWorkspace
  const closeLabel = isProject ? '收起工作台' : '收起产物画布'
  const reviewCount = new Set(
    workbench.reviewArtifacts.map((artifact) => `${artifact.messageId}\0${artifact.path}`),
  ).size
  const gitStatusQuery = useWorkspaceGitStatusQuery(workbench.projectId, isProject)
  const gitCount = gitStatusQuery.data?.available
    ? expandGitReviewItems(gitStatusQuery.data.entries).all.length
    : 0
  const runArtifacts = workbench.runArtifacts
  const runCount = runArtifacts.length
  const hasFailedRun = runArtifacts.some((item) => item.status === 'failed')
  const hasActiveRun = runArtifacts.some(
    (item) => item.status === 'applying' || item.status === 'running',
  )
  const hasPreviewReady =
    workbench.previewBlocks.length > 0 ||
    Boolean(workbench.previewFilePath) ||
    workbench.openFiles.some(isMarkdownPath)
  const hasErrorDiagnostics = workbench.diagnostics.some((diag) => diag.severity === 'error')
  const showGeneralTabs =
    !isProject && workbench.artifacts.length > 0 && workbench.previewBlocks.length > 0

  return (
    <Tabs
      value={workbench.activeTab}
      onValueChange={(next) => {
        if (
          next === 'review' ||
          next === 'files' ||
          next === 'git' ||
          next === 'preview' ||
          next === 'runs'
        ) {
          workbench.setActiveTab(next as WorkbenchTab)
        }
      }}
      className="@container/workbench flex min-h-0 flex-1 flex-col gap-0"
    >
      <div
        data-slot="inspector-topbar"
        className="flex h-10 min-h-10 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-background px-2"
      >
        <div className="no-scrollbar flex h-full min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden">
          {isProject ? (
            <TabsList
              variant="line"
              aria-label="工作台视图"
              className="h-full gap-0.5 rounded-none p-0 group-data-horizontal/tabs:h-full"
            >
              <TabsTrigger value="review" className={workbenchTabTriggerClass}>
                <GitPullRequest className="size-3.5 shrink-0" aria-hidden="true" />
                <span>审阅</span>
                {workbench.pendingReviewArtifact ? <StatusDot kind="warn" pulse /> : null}
                {reviewCount > 0 ? (
                  <span className={workbenchTabCountClass}>{reviewCount}</span>
                ) : null}
              </TabsTrigger>
              <TabsTrigger value="files" className={workbenchTabTriggerClass}>
                <Folder className="size-3.5 shrink-0" aria-hidden="true" />
                <span>文件</span>
                {workbench.openFiles.length > 0 ? (
                  <span className={workbenchTabCountClass}>{workbench.openFiles.length}</span>
                ) : null}
              </TabsTrigger>
              <TabsTrigger value="git" className={workbenchTabTriggerClass}>
                <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Git</span>
                {gitCount > 0 ? <span className={workbenchTabCountClass}>{gitCount}</span> : null}
              </TabsTrigger>
              <TabsTrigger value="preview" className={workbenchTabTriggerClass}>
                <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                <span>预览</span>
                {hasPreviewReady ? <StatusDot kind="ok" /> : null}
              </TabsTrigger>
              <TabsTrigger value="runs" className={workbenchTabTriggerClass}>
                <Activity className="size-3.5 shrink-0" aria-hidden="true" />
                <span>运行</span>
                {workbench.pendingRunArtifact ? (
                  <StatusDot kind="warn" pulse />
                ) : hasFailedRun ? (
                  <StatusDot kind="danger" />
                ) : hasActiveRun ? (
                  <StatusDot kind="active" pulse />
                ) : null}
                {runCount > 0 ? <span className={workbenchTabCountClass}>{runCount}</span> : null}
              </TabsTrigger>
            </TabsList>
          ) : showGeneralTabs ? (
            <TabsList
              variant="line"
              aria-label="产物画布视图"
              className="h-full gap-0.5 rounded-none p-0 group-data-horizontal/tabs:h-full"
            >
              <TabsTrigger value="preview" className={workbenchTabTriggerClass}>
                <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                <span>产物画布</span>
              </TabsTrigger>
              <TabsTrigger value="review" className={workbenchTabTriggerClass}>
                <GitPullRequest className="size-3.5 shrink-0" aria-hidden="true" />
                <span>工具记录</span>
                {workbench.pendingArtifact ? <StatusDot kind="warn" pulse /> : null}
              </TabsTrigger>
            </TabsList>
          ) : (
            <span className="flex items-center truncate px-1.5 text-xs font-medium text-foreground">
              {workbench.activeTab === 'review' ? '工具记录' : '产物画布'}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {isProject ? (
            <Button
              variant="ghost"
              size="xs"
              className={cn(
                'h-7 gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground',
                workbench.outputDrawerOpen && 'bg-selected text-foreground',
              )}
              aria-pressed={workbench.outputDrawerOpen}
              aria-label="切换底部输出抽屉"
              title="展开/收起底部输出抽屉 (Ctrl+`)"
              onClick={workbench.toggleOutputDrawer}
            >
              <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="@max-[480px]/workbench:hidden">输出</span>
              {hasErrorDiagnostics ? <StatusDot kind="danger" /> : null}
            </Button>
          ) : null}

          {!drawer && preset && onChangePreset ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    data-slot="workbench-preset-trigger"
                    className={cn(
                      'text-muted-foreground',
                      preset !== 'split' && 'bg-selected text-foreground',
                    )}
                    aria-label="切换工作台布局预设"
                    title={`当前：${presetMeta[preset].label}`}
                  />
                }
              >
                <PresetIcon preset={preset} />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                aria-label="工作台布局预设"
                className="thin-scroll w-[min(256px,calc(100vw-16px))] p-1.5"
              >
                <DropdownMenuRadioGroup
                  value={preset}
                  onValueChange={(next: unknown) => {
                    if (next === 'split' || next === 'wide' || next === 'focus') {
                      onChangePreset(next)
                    }
                  }}
                >
                  {(['split', 'wide', 'focus'] as const).map((option) => (
                    <DropdownMenuRadioItem
                      key={option}
                      value={option}
                      closeOnClick
                      className="items-start gap-2.5 px-2 py-1.5"
                    >
                      <span
                        className="inline-flex h-4 shrink-0 items-center text-muted-foreground"
                        aria-hidden="true"
                      >
                        <PresetIcon preset={option} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-xs leading-4 font-medium text-foreground">
                          {presetMeta[option].label}
                        </span>
                        <span className="text-[11px] leading-4 text-muted-foreground">
                          {presetMeta[option].hint}
                        </span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={workbench.close}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div data-slot="workbench-container" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {workbench.activeTab === 'review' ? (
            !isProject && runCount > 0 ? (
              <RunsTab
                workbench={workbench}
                recovering={recovering}
                decideApproval={decideApproval}
                onLocateTurn={onLocateTurn}
                onQuote={onQuote}
              />
            ) : (
              <ReviewTab
                workbench={workbench}
                recovering={recovering}
                decideApproval={decideApproval}
                onLocateTurn={onLocateTurn}
                onQuote={onQuote}
              />
            )
          ) : workbench.activeTab === 'files' && workbench.projectId ? (
            <FilesTab projectId={workbench.projectId} workbench={workbench} onQuote={onQuote} />
          ) : workbench.activeTab === 'git' && workbench.projectId ? (
            <GitTab projectId={workbench.projectId} workbench={workbench} onQuote={onQuote} />
          ) : workbench.activeTab === 'runs' && isProject ? (
            <RunsTab
              workbench={workbench}
              recovering={recovering}
              decideApproval={decideApproval}
              onLocateTurn={onLocateTurn}
              onQuote={onQuote}
            />
          ) : (
            <PreviewTab workbench={workbench} />
          )}
        </div>

        {isProject ? <OutputDrawer workbench={workbench} onQuote={onQuote} /> : null}
      </div>
    </Tabs>
  )
}

export function WorkspaceWorkbench({
  view,
  workbench,
  preset,
  recovering,
  decideApproval,
  onChangePreset,
  onLocateTurn,
  onQuote,
}: {
  view: WorkbenchView
  workbench: WorkbenchController
  preset?: WorkbenchPreset | undefined
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onChangePreset?: ((next: WorkbenchPreset) => void) | undefined
  onLocateTurn: (turnNumber: number) => void
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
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

  if (!workbench.available || !workbench.open) return null

  const panelLabel = workbench.isProjectWorkspace ? '工作台' : '产物画布'
  const resizerLabel = workbench.isProjectWorkspace ? '调整工作台宽度' : '调整产物画布宽度'

  const body = (
    <WorkbenchBody
      workbench={workbench}
      drawer={drawer}
      preset={preset}
      recovering={recovering}
      decideApproval={decideApproval}
      onChangePreset={onChangePreset}
      onLocateTurn={onLocateTurn}
      onQuote={onQuote}
    />
  )

  if (drawer) {
    return (
      <Sheet
        open
        onOpenChange={(next) => {
          if (!next) workbench.close()
        }}
      >
        <SheetContent side="right" aria-label={panelLabel}>
          <div className="flex h-full w-[min(520px,calc(100vw-24px))] flex-col border-s border-border bg-background shadow-lg">
            {body}
          </div>
        </SheetContent>
      </Sheet>
    )
  }

  if (view === 'focus') {
    return (
      <aside
        data-slot="workspace-workbench"
        data-preset="focus"
        className="workbench-surface flex min-h-0 min-w-0 flex-1 flex-col shadow-2xs"
        aria-label={panelLabel}
      >
        {body}
      </aside>
    )
  }

  return (
    <>
      <div
        className="relative z-(--z-resizer) w-2 shrink-0 cursor-col-resize touch-none before:absolute before:inset-y-(--radius-xl) before:start-[3px] before:w-0.5 before:rounded-full before:bg-primary-text before:opacity-0 before:transition-opacity before:delay-100 before:duration-150 before:content-[''] hover:before:opacity-90 focus-visible:before:opacity-100 focus-visible:before:delay-0 data-[resizing=true]:before:opacity-100 data-[resizing=true]:before:delay-0"
        ref={separator}
        role="separator"
        aria-orientation="vertical"
        aria-label={resizerLabel}
        aria-valuetext={`${view.value}%`}
        {...view.handleProps}
      />
      <aside
        data-slot="workspace-workbench"
        data-preset={preset}
        className="workbench-surface flex min-h-0 min-w-0 shrink-0 flex-col shadow-2xs"
        aria-label={panelLabel}
        style={{
          width: `clamp(${view.minWidth}px, calc(${view.value}% - ${splitGapPx}px), calc(100% - ${view.minPrimaryWidth + splitGapPx}px))`,
        }}
      >
        {body}
      </aside>
    </>
  )
}
