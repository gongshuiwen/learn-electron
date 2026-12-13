import { useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, GitBranch, List, RefreshCw } from 'lucide-react'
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
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  InlineBanner,
  SegmentedControl,
  Skeleton,
  SmartPath,
  type DiffReaderHandle,
} from '@/components'
import { analyzeDiff, cn, computeDiffStats, isMarkdownPath, type DiffDocument } from '@/lib'
import { expandGitReviewItems, GIT_STATUS_BADGE, type GitReviewItem } from '../state/git-items'
import type { WorkbenchQuoteRef } from '../state/quote'
import type { WorkbenchController } from '../state/use-workbench'
import { useWorkspaceGitDiffQuery, useWorkspaceGitStatusQuery } from '../state/workspace-queries'
import { ArtifactStatusPill, DiffFileBarActions, TruncatedDiffBanner } from './InspectorArtifactNav'

type GitScopeFilter = 'all' | 'unstaged' | 'staged'

function GitItemRow({
  item,
  active,
  onSelect,
}: {
  item: GitReviewItem
  active: boolean
  onSelect: () => void
}) {
  const badge = GIT_STATUS_BADGE[item.status]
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
      title={`${item.path} · ${item.scope === 'staged' ? '已暂存' : '未暂存'}`}
      onClick={onSelect}
    >
      <span className={cn('w-3 shrink-0 font-mono text-[11px] font-semibold', badge.tone)}>
        {badge.tag}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <SmartPath path={item.path} />
      </span>
    </button>
  )
}

function GitSection({
  title,
  items,
  activeKey,
  onSelect,
}: {
  title: string
  items: readonly GitReviewItem[]
  activeKey: string | undefined
  onSelect: (item: GitReviewItem) => void
}) {
  if (!items.length) return null
  return (
    <div className="flex flex-col gap-0.5">
      <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground tabular-nums">
        {title} ({items.length})
      </div>
      {items.map((item) => (
        <GitItemRow
          key={item.key}
          item={item}
          active={activeKey === item.key}
          onSelect={() => onSelect(item)}
        />
      ))}
    </div>
  )
}

function GitMenuGroup({ title, items }: { title: string; items: readonly GitReviewItem[] }) {
  if (!items.length) return null
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="tabular-nums">
        {title} ({items.length})
      </DropdownMenuLabel>
      {items.map((item) => {
        const badge = GIT_STATUS_BADGE[item.status]
        return (
          <DropdownMenuRadioItem
            key={item.key}
            value={item.key}
            closeOnClick
            className="gap-1.5 py-1 text-xs"
          >
            <span className={cn('w-3 shrink-0 font-mono text-[11px] font-semibold', badge.tone)}>
              {badge.tag}
            </span>
            <span className="min-w-0 flex-1 truncate">
              <SmartPath path={item.path} />
            </span>
          </DropdownMenuRadioItem>
        )
      })}
    </DropdownMenuGroup>
  )
}

export function GitTab({
  projectId,
  workbench,
  onQuote,
}: {
  projectId: string
  workbench: WorkbenchController
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const statusQuery = useWorkspaceGitStatusQuery(projectId, true)
  const [scopeFilter, setScopeFilter] = useState<GitScopeFilter>('all')

  const groups = useMemo(
    () => expandGitReviewItems(statusQuery.data?.entries ?? []),
    [statusQuery.data?.entries],
  )
  const hasBothScopes = groups.staged.length > 0 && groups.unstaged.length > 0
  const effectiveFilter: GitScopeFilter = hasBothScopes ? scopeFilter : 'all'

  const { visibleStaged, visibleUnstaged, visibleItems } = useMemo(() => {
    const staged = effectiveFilter === 'unstaged' ? [] : groups.staged
    const unstaged = effectiveFilter === 'staged' ? [] : groups.unstaged
    return {
      visibleStaged: staged,
      visibleUnstaged: unstaged,
      visibleItems: effectiveFilter === 'all' ? groups.all : [...staged, ...unstaged],
    }
  }, [effectiveFilter, groups])

  const filterOptions = useMemo(
    () =>
      [
        { value: 'all', label: `全部 (${groups.all.length})` },
        { value: 'unstaged', label: `未暂存 (${groups.unstaged.length})` },
        { value: 'staged', label: `已暂存 (${groups.staged.length})` },
      ] as const,
    [groups.all.length, groups.unstaged.length, groups.staged.length],
  )

  const activeItem = useMemo(() => {
    if (!visibleItems.length) return undefined
    if (workbench.selectedGitPath) {
      const targetScope = workbench.selectedGitStaged ? 'staged' : 'unstaged'
      return (
        visibleItems.find(
          (item) => item.path === workbench.selectedGitPath && item.scope === targetScope,
        ) ??
        visibleItems.find((item) => item.path === workbench.selectedGitPath) ??
        visibleItems[0]
      )
    }
    return visibleItems[0]
  }, [visibleItems, workbench.selectedGitPath, workbench.selectedGitStaged])

  const activeIndex = activeItem
    ? Math.max(
        0,
        visibleItems.findIndex((item) => item.key === activeItem.key),
      )
    : 0

  const diffQuery = useWorkspaceGitDiffQuery(
    projectId,
    activeItem ? { path: activeItem.path, scope: activeItem.scope } : null,
    Boolean(statusQuery.data?.available && activeItem),
  )

  const [activeHunk, setActiveHunk] = useState(0)
  const readerRef = useRef<DiffReaderHandle>(null)
  const [readingOverride, setReadingOverride] = useState<{ key: string; reading: boolean } | null>(
    null,
  )

  const diffDoc = useMemo<DiffDocument | undefined>(() => {
    if (!activeItem || !diffQuery.data) return undefined
    return {
      path: activeItem.path,
      tool: 'git_diff',
      diff: diffQuery.data.diff,
      diffTruncated: diffQuery.data.truncated,
    }
  }, [activeItem, diffQuery.data])

  const diffAnalysis = useMemo(() => (diffDoc?.diff ? analyzeDiff(diffDoc) : undefined), [diffDoc])
  const diffStats = useMemo(
    () => (diffDoc?.diff ? computeDiffStats(diffDoc.diff) : undefined),
    [diffDoc],
  )

  const readerKey = activeItem ? `git:${activeItem.key}` : 'git:none'
  const defaultReading = Boolean(
    diffDoc?.diff && isMarkdownPath(diffDoc.path) && !diffDoc.diffTruncated,
  )
  const mdReading = readingOverride?.key === readerKey ? readingOverride.reading : defaultReading
  const hasTextDiff = Boolean(diffDoc?.diff)
  const singleSide = Boolean(diffAnalysis?.singleSide)

  function selectItem(item: GitReviewItem) {
    setActiveHunk(0)
    workbench.selectGitFile(item.path, item.scope === 'staged')
  }

  function stepItem(delta: number) {
    if (visibleItems.length <= 1) return
    const next = visibleItems[(activeIndex + delta + visibleItems.length) % visibleItems.length]
    if (next) selectItem(next)
  }

  const branchName = statusQuery.data?.branch ?? 'HEAD'

  const subbar = (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-2.5 py-1">
      <div className="flex min-w-0 items-center gap-1.5">
        {hasBothScopes ? (
          <SegmentedControl
            compact
            aria-label="Git 变更范围"
            options={filterOptions}
            value={effectiveFilter}
            onChange={setScopeFilter}
            className="h-7 border border-border/80"
          />
        ) : statusQuery.data?.available ? (
          <span
            title={`当前分支：${branchName}`}
            className="inline-flex h-7 max-w-[180px] min-w-0 items-center gap-1 rounded-md border border-border/80 bg-background px-2 font-mono text-xs text-muted-foreground"
          >
            <GitBranch className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{branchName}</span>
          </span>
        ) : null}

        {visibleItems.length > 0 && activeItem ? (
          <>
            <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
            <div
              className="flex shrink-0 items-center gap-0.5"
              role="group"
              aria-label="Git 文件导航"
            >
              {visibleItems.length > 1 ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="h-7 w-6 text-muted-foreground hover:text-foreground"
                  aria-label="上一个 Git 文件"
                  title="上一个 Git 文件"
                  onClick={() => stepItem(-1)}
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                </Button>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="切换 Git 变更文件"
                  title={`切换 Git 变更文件（${branchName} · ${visibleItems.length} 项）`}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-transparent px-1.5 text-xs font-medium text-muted-foreground tabular-nums transition-colors duration-100 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-ring aria-expanded:border-input aria-expanded:bg-selected aria-expanded:text-foreground pointer-coarse:h-9"
                >
                  <List className="size-3.5 shrink-0" aria-hidden="true" />
                  {visibleItems.length > 1 ? (
                    <span className="font-mono text-xs tabular-nums">
                      {activeIndex + 1}/{visibleItems.length}
                    </span>
                  ) : (
                    <span className="text-xs tabular-nums">1 文件</span>
                  )}
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[min(320px,calc(100vw-24px))] max-w-[min(320px,calc(100vw-24px))]"
                >
                  <DropdownMenuRadioGroup
                    value={activeItem.key}
                    onValueChange={(next) => {
                      const found = visibleItems.find((item) => item.key === next)
                      if (found) selectItem(found)
                    }}
                  >
                    <GitMenuGroup title="已暂存更改" items={visibleStaged} />
                    {visibleStaged.length > 0 && visibleUnstaged.length > 0 ? (
                      <DropdownMenuSeparator />
                    ) : null}
                    <GitMenuGroup title="未暂存更改" items={visibleUnstaged} />
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              {visibleItems.length > 1 ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="h-7 w-6 text-muted-foreground hover:text-foreground"
                  aria-label="下一个 Git 文件"
                  title="下一个 Git 文件"
                  onClick={() => stepItem(1)}
                >
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <div className="ms-auto flex shrink-0 items-center gap-1.5">
        <DiffLayoutControls
          layout={workbench.diffLayout}
          wrap={workbench.diffWrap}
          showLayout={hasTextDiff && !mdReading && !singleSide}
          showWrap={hasTextDiff && !mdReading}
          onChangeLayout={(next) => {
            readerRef.current?.rememberPosition()
            workbench.setDiffLayout(next)
          }}
          onChangeWrap={(next) => {
            readerRef.current?.rememberPosition()
            workbench.setDiffWrap(next)
          }}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 text-muted-foreground hover:text-foreground"
          aria-label="刷新 Git 状态"
          title="刷新 Git 状态"
          onClick={() => {
            void statusQuery.refetch()
            void diffQuery.refetch()
          }}
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  )

  if (statusQuery.isPending) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {subbar}
        <div className="grid gap-2 p-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    )
  }

  if (statusQuery.isError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {subbar}
        <div className="p-4">
          <InlineBanner kind="error" flush>
            <span>无法读取工作区 Git 状态：{statusQuery.error.message}</span>
          </InlineBanner>
        </div>
      </div>
    )
  }

  if (!statusQuery.data?.available) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <EmptyState
          title="未检测到 Git 仓库"
          hint={
            statusQuery.data?.reason === 'git_not_found'
              ? '当前运行环境未找到 git 命令，可切换到「文件」直接浏览源码。'
              : '当前项目目录未初始化 Git，可切换到「文件」直接浏览源码。'
          }
        />
      </div>
    )
  }

  if (!groups.all.length) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {subbar}
        <EmptyState
          title="工作区暂无未提交变更"
          hint={
            statusQuery.data.branch
              ? `当前分支 ${statusQuery.data.branch} 保持干净。`
              : '当前工作区与 HEAD 一致。'
          }
          action={
            <Button variant="outline" size="sm" onClick={() => void statusQuery.refetch()}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              刷新 Git 状态
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {subbar}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          data-slot="git-docked-list"
          aria-label="Git 变更文件列表"
          className="thin-scroll hidden w-[224px] shrink-0 flex-col gap-2 overflow-y-auto border-e border-border bg-card/50 p-2 @min-[700px]/workbench:flex"
        >
          <div className="flex items-center justify-between gap-1 px-2 py-1 text-[11px] font-medium text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1 truncate">
              <GitBranch className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate font-mono">{branchName}</span>
            </span>
            <span className="shrink-0 font-mono tabular-nums">{visibleItems.length}</span>
          </div>
          <GitSection
            title="已暂存更改"
            items={visibleStaged}
            activeKey={activeItem?.key}
            onSelect={selectItem}
          />
          <GitSection
            title="未暂存更改"
            items={visibleUnstaged}
            activeKey={activeItem?.key}
            onSelect={selectItem}
          />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            data-slot="review-file-bar"
            className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-2.5 py-1.5"
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {activeItem ? (
                <>
                  <span
                    className={cn(
                      'shrink-0 font-mono text-xs font-semibold',
                      GIT_STATUS_BADGE[activeItem.status].tone,
                    )}
                  >
                    {GIT_STATUS_BADGE[activeItem.status].tag}
                  </span>
                  <code
                    title={activeItem.path}
                    className="min-w-0 truncate font-mono text-xs leading-5 text-muted-foreground"
                  >
                    {activeItem.path}
                  </code>
                  {activeItem.scope === 'staged' ? (
                    <ArtifactStatusPill tone="active" label="已暂存" />
                  ) : null}
                  <DiffStatsBadges
                    stats={diffStats}
                    truncated={Boolean(diffQuery.data?.truncated)}
                  />
                </>
              ) : null}
            </div>

            <DiffFileBarActions
              canOpenSource={Boolean(activeItem && activeItem.status !== 'deleted')}
              onOpenSource={() => {
                if (activeItem) workbench.openFile(activeItem.path)
              }}
              diffPath={activeItem?.path}
              diffSnippet={diffQuery.data?.diff}
              quoteLabel="引用当前 Git Diff 到对话"
              onQuote={onQuote}
            />
          </div>

          <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-auto">
            {diffQuery.isPending ? (
              <div className="grid gap-2 p-4">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-28 w-full" />
              </div>
            ) : diffQuery.isError ? (
              <div className="p-4">
                <InlineBanner kind="error" flush>
                  <span>读取 Git Diff 失败：{diffQuery.error.message}</span>
                </InlineBanner>
              </div>
            ) : diffDoc?.diff ? (
              <>
                {diffDoc.diffTruncated ? (
                  <TruncatedDiffBanner pending={false} limitLabel="64 KiB" />
                ) : null}
                <DiffReader
                  key={readerKey}
                  readerRef={readerRef}
                  hideLayoutControls
                  onReadingChange={(reading) => setReadingOverride({ key: readerKey, reading })}
                  file={diffDoc}
                  analysis={diffAnalysis}
                  layout={workbench.diffLayout}
                  wrap={workbench.diffWrap}
                  activeHunk={activeHunk}
                  onActiveHunkChange={setActiveHunk}
                  onChangeLayout={workbench.setDiffLayout}
                  onChangeWrap={workbench.setDiffWrap}
                  label="工作区 Git 差异"
                />
              </>
            ) : (
              <EmptyState
                title="无文本差异"
                hint={
                  diffQuery.data?.binary
                    ? '该文件为二进制变更，暂不支持行级文本差异展示。'
                    : '该文件当前没有可展示的差异行。'
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
