import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  FolderTree,
  Lock,
  MessageSquareQuote,
  RefreshCw,
  WrapText,
  X,
} from 'lucide-react'
import type { WorkspaceGitEntry, WorkspaceTreeEntry } from '@/api'
import {
  Button,
  CodeViewer,
  EmptyState,
  InlineBanner,
  SearchField,
  SegmentedControl,
  Skeleton,
  SmartPath,
} from '@/components'
import { cn, isMarkdownPath, pathBaseName } from '@/lib'
import { GIT_STATUS_BADGE } from '../state/git-items'
import { createWorkbenchQuoteRef, type WorkbenchQuoteRef } from '../state/quote'
import type { WorkbenchController } from '../state/use-workbench'
import {
  useWorkspaceFileQuery,
  useWorkspaceGitStatusQuery,
  useWorkspaceSearchQuery,
  useWorkspaceTreeQuery,
} from '../state/workspace-queries'

type ExplorerMode = 'tree' | 'search'

const explorerModeOptions = [
  { value: 'tree', label: '目录' },
  { value: 'search', label: '搜索' },
] as const

function TreeEntryRow({
  projectId,
  entry,
  depth,
  activePath,
  gitByPath,
  onSelectFile,
  onRestrictedClick,
}: {
  projectId: string
  entry: WorkspaceTreeEntry
  depth: number
  activePath: string | null
  gitByPath: ReadonlyMap<string, WorkspaceGitEntry>
  onSelectFile: (path: string) => void
  onRestrictedClick: (path: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const isDir = entry.kind === 'dir'
  const isLocked = Boolean(entry.locked)
  const childQuery = useWorkspaceTreeQuery(projectId, entry.path, isDir && !isLocked && expanded)
  const gitEntry = gitByPath.get(entry.path)
  const isActive = !isDir && activePath === entry.path

  function handleClick() {
    if (isLocked) {
      onRestrictedClick(entry.path)
      return
    }
    if (isDir) {
      setExpanded((current) => !current)
      return
    }
    onSelectFile(entry.path)
  }

  return (
    <li>
      <button
        type="button"
        aria-expanded={isDir && !isLocked ? expanded : undefined}
        aria-disabled={isLocked || undefined}
        aria-current={isActive ? 'true' : undefined}
        title={
          isLocked
            ? `${entry.path}（${entry.lockedReason ?? '受安全策略保护，工作台禁止读取'}）`
            : entry.path
        }
        className={cn(
          'flex w-full items-center gap-1.5 rounded-md py-1 pe-2 text-start text-xs transition-colors',
          isLocked
            ? 'cursor-not-allowed text-muted-foreground/65 hover:bg-accent/50'
            : isActive
              ? 'bg-selected font-medium text-foreground'
              : 'text-foreground/90 hover:bg-accent hover:text-foreground',
        )}
        style={{ paddingInlineStart: `${8 + depth * 12}px` }}
        onClick={handleClick}
      >
        {isDir ? (
          isLocked ? (
            <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : expanded ? (
            <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          )
        ) : isLocked ? (
          <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        {isDir && !isLocked ? (
          expanded ? (
            <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          )
        ) : null}
        <span className="min-w-0 flex-1 truncate font-mono">{entry.name}</span>
        {isLocked ? (
          <span className="shrink-0 text-[10px] text-muted-foreground">已锁定</span>
        ) : gitEntry ? (
          <span
            className={cn(
              'shrink-0 font-mono text-[11px] font-semibold',
              GIT_STATUS_BADGE[gitEntry.status].tone,
            )}
          >
            {GIT_STATUS_BADGE[gitEntry.status].tag}
          </span>
        ) : null}
      </button>
      {isDir && expanded && !isLocked ? (
        <ul className="m-0 list-none p-0">
          {childQuery.isPending ? (
            <li
              className="py-1 text-[11px] text-muted-foreground"
              style={{ paddingInlineStart: `${22 + depth * 12}px` }}
            >
              正在加载…
            </li>
          ) : childQuery.isError ? (
            <li
              className="py-1 text-[11px] text-destructive-text"
              style={{ paddingInlineStart: `${22 + depth * 12}px` }}
            >
              读取失败
            </li>
          ) : childQuery.data?.entries.length ? (
            childQuery.data.entries.map((child) => (
              <TreeEntryRow
                key={child.path}
                projectId={projectId}
                entry={child}
                depth={depth + 1}
                activePath={activePath}
                gitByPath={gitByPath}
                onSelectFile={onSelectFile}
                onRestrictedClick={onRestrictedClick}
              />
            ))
          ) : (
            <li
              className="py-1 text-[11px] text-muted-foreground"
              style={{ paddingInlineStart: `${22 + depth * 12}px` }}
            >
              空目录
            </li>
          )}
        </ul>
      ) : null}
    </li>
  )
}

function ExplorerPanel({
  projectId,
  activeFilePath,
  gitByPath,
  onSelectFile,
  onSelectSearchMatch,
}: {
  projectId: string
  activeFilePath: string | null
  gitByPath: ReadonlyMap<string, WorkspaceGitEntry>
  onSelectFile: (path: string) => void
  onSelectSearchMatch: (path: string, line: number) => void
}) {
  const [mode, setMode] = useState<ExplorerMode>('tree')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [restrictedNotice, setRestrictedNotice] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchInput.trim()), 200)
    return () => clearTimeout(timer)
  }, [searchInput])

  const rootTreeQuery = useWorkspaceTreeQuery(projectId, undefined, mode === 'tree')
  const searchQuery = useWorkspaceSearchQuery(
    projectId,
    debouncedQuery,
    caseSensitive,
    mode === 'search',
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-9 min-h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-muted px-2">
        <SegmentedControl
          compact
          aria-label="文件浏览器模式"
          options={explorerModeOptions}
          value={mode}
          onChange={setMode}
        />
        {mode === 'tree' ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label="刷新目录树"
            title="刷新目录树"
            onClick={() => void rootTreeQuery.refetch()}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {restrictedNotice ? (
        <div className="shrink-0 border-b border-border/70 bg-muted/60 px-2.5 py-1.5 text-[11px] leading-4 text-muted-foreground">
          <div className="flex items-start justify-between gap-1.5">
            <span>{`「${restrictedNotice}」受安全边界保护，禁止读取。`}</span>
            <button
              type="button"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label="关闭提示"
              onClick={() => setRestrictedNotice(null)}
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'tree' ? (
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
          {rootTreeQuery.isPending ? (
            <div className="grid gap-1.5 p-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : rootTreeQuery.isError ? (
            <div className="p-2 text-xs text-destructive-text">
              目录读取失败：{rootTreeQuery.error.message}
            </div>
          ) : rootTreeQuery.data?.entries.length ? (
            <ul className="m-0 list-none p-0" aria-label="项目目录树">
              {rootTreeQuery.data.entries.map((entry) => (
                <TreeEntryRow
                  key={entry.path}
                  projectId={projectId}
                  entry={entry}
                  depth={0}
                  activePath={activeFilePath}
                  gitByPath={gitByPath}
                  onSelectFile={onSelectFile}
                  onRestrictedClick={setRestrictedNotice}
                />
              ))}
            </ul>
          ) : (
            <div className="p-3 text-xs text-muted-foreground">工作区目录为空。</div>
          )}
          {rootTreeQuery.data?.truncated ? (
            <p className="px-2 pt-2 text-[11px] text-muted-foreground">
              目录项过多，已按上限截断展示。
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex shrink-0 items-center gap-1 border-b border-border/60 p-2">
            <SearchField
              value={searchInput}
              placeholder="搜索工作区文本（至少 2 字符）"
              aria-label="搜索工作区文本"
              className="min-w-0 flex-1"
              onChange={(event) => setSearchInput(event.currentTarget.value)}
              onClear={() => setSearchInput('')}
            />
            <Button
              variant="ghost"
              size="icon-xs"
              className={cn(
                'shrink-0 font-mono text-[11px] text-muted-foreground',
                caseSensitive && 'bg-selected text-foreground',
              )}
              aria-pressed={caseSensitive}
              aria-label="区分大小写"
              title="区分大小写"
              onClick={() => setCaseSensitive((current) => !current)}
            >
              Aa
            </Button>
          </div>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
            {debouncedQuery.length < 2 ? (
              <p className="p-2 text-xs text-muted-foreground">输入关键词以检索项目源码。</p>
            ) : searchQuery.isPending ? (
              <div className="grid gap-1.5 p-2">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ) : searchQuery.isError ? (
              <p className="p-2 text-xs text-destructive-text">
                检索失败：{searchQuery.error.message}
              </p>
            ) : searchQuery.data?.matches.length ? (
              <ul className="m-0 list-none space-y-1 p-0" aria-label="工作区搜索结果">
                {searchQuery.data.matches.map((match, idx) => (
                  <li key={`${match.path}:${match.line}:${idx}`}>
                    <button
                      type="button"
                      className="flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-start transition-colors hover:bg-accent"
                      onClick={() => onSelectSearchMatch(match.path, match.line)}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2 text-xs">
                        <SmartPath path={match.path} className="min-w-0 flex-1" />
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          L{match.line}
                        </span>
                      </div>
                      <code className="block truncate font-mono text-[11px] text-muted-foreground">
                        {match.text.slice(0, match.matchStart)}
                        <mark className="rounded-xs bg-primary-soft px-0.5 text-foreground">
                          {match.text.slice(match.matchStart, match.matchEnd)}
                        </mark>
                        {match.text.slice(match.matchEnd)}
                      </code>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-2 text-xs text-muted-foreground">未找到匹配结果。</p>
            )}
            {searchQuery.data?.truncated ? (
              <p className="px-2 pt-2 text-[11px] text-muted-foreground">
                命中数较多，已仅展示前 {searchQuery.data.matches.length} 条。
              </p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}

export function FilesTab({
  projectId,
  workbench,
  onQuote,
}: {
  projectId: string
  workbench: WorkbenchController
  onQuote?: ((ref: WorkbenchQuoteRef) => void) | undefined
}) {
  const { openFiles, activeFilePath, highlightLine, selectedRange, diffWrap: wrap } = workbench
  const [narrowExplorerOpen, setNarrowExplorerOpen] = useState(false)

  const gitStatusQuery = useWorkspaceGitStatusQuery(projectId, true)
  const gitByPath = useMemo(() => {
    const map = new Map<string, WorkspaceGitEntry>()
    for (const entry of gitStatusQuery.data?.entries ?? []) {
      if (!map.has(entry.path)) map.set(entry.path, entry)
    }
    return map
  }, [gitStatusQuery.data?.entries])

  const fileQuery = useWorkspaceFileQuery(projectId, activeFilePath, Boolean(activeFilePath))

  const quoteButtonLabel = selectedRange
    ? selectedRange.start === selectedRange.end
      ? `引用 L${selectedRange.start}`
      : `引用 L${selectedRange.start}–L${selectedRange.end}`
    : '引用文件'

  function handleQuoteCurrentFile() {
    if (!onQuote || !activeFilePath) return
    const content = fileQuery.data?.content
    let snippet: string | undefined
    if (content && selectedRange) {
      const lines = content.split(/\r?\n/u)
      snippet = lines.slice(selectedRange.start - 1, selectedRange.end).join('\n')
    }
    onQuote(
      createWorkbenchQuoteRef({
        kind: 'file',
        path: activeFilePath,
        startLine: selectedRange?.start,
        endLine: selectedRange?.end,
        language: fileQuery.data?.language,
        snippet,
      }),
    )
  }

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {narrowExplorerOpen ? (
        <button
          type="button"
          aria-label="关闭文件树遮罩"
          className="absolute inset-0 z-(--z-edge) bg-background/40 @min-[700px]/workbench:hidden"
          onClick={() => setNarrowExplorerOpen(false)}
        />
      ) : null}

      {/* Single Explorer instance: docked sidebar (>= 700px) or floating overlay (< 700px) */}
      <aside
        data-slot="files-docked-explorer"
        aria-label="项目文件树"
        className={cn(
          'flex-col border-e border-border @min-[700px]/workbench:static @min-[700px]/workbench:z-auto @min-[700px]/workbench:flex @min-[700px]/workbench:w-[228px] @min-[700px]/workbench:shrink-0 @min-[700px]/workbench:bg-card/50 @min-[700px]/workbench:shadow-none',
          narrowExplorerOpen
            ? 'absolute inset-y-0 start-0 z-(--z-float) flex w-[min(264px,86%)] bg-sidebar shadow-lg'
            : 'hidden',
        )}
      >
        <div className="flex h-9 min-h-9 shrink-0 items-center justify-between border-b border-border/70 px-2.5 @min-[700px]/workbench:hidden">
          <span className="text-xs font-medium text-foreground">项目文件</span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label="收起文件树"
            onClick={() => setNarrowExplorerOpen(false)}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <ExplorerPanel
          projectId={projectId}
          activeFilePath={activeFilePath}
          gitByPath={gitByPath}
          onSelectFile={(path) => {
            workbench.openFile(path)
            setNarrowExplorerOpen(false)
          }}
          onSelectSearchMatch={(path, line) => {
            workbench.openFile(path, { line })
            setNarrowExplorerOpen(false)
          }}
        />
      </aside>

      {/* Right Code Reader Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Multi-file tab strip */}
        <div
          data-slot="workbench-file-tabbar"
          className="flex h-9 min-h-9 shrink-0 items-center border-b border-border bg-muted"
        >
          <Button
            variant="ghost"
            size="icon-xs"
            className="ms-1 shrink-0 text-muted-foreground @min-[700px]/workbench:hidden"
            aria-label="展开项目文件树"
            aria-expanded={narrowExplorerOpen}
            title="目录与搜索"
            onClick={() => setNarrowExplorerOpen((current) => !current)}
          >
            <FolderTree aria-hidden="true" />
          </Button>

          <div
            role="tablist"
            aria-label="已打开文件标签"
            className="no-scrollbar flex h-full min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden"
          >
            {openFiles.length > 0 ? (
              openFiles.map((filePath) => {
                const active = filePath === activeFilePath
                const name = pathBaseName(filePath)
                return (
                  <div
                    key={filePath}
                    className={cn(
                      'group relative flex h-9 shrink-0 items-center border-e border-border/60 text-xs transition-colors',
                      active
                        ? 'bg-background font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={active}
                      title={filePath}
                      className="flex h-full max-w-[160px] items-center gap-1.5 ps-2.5 pe-1 font-mono focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                      onClick={() => workbench.openFile(filePath)}
                    >
                      <span className="truncate">{name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`关闭 ${name}`}
                      className="me-1 grid size-4 shrink-0 place-items-center rounded-sm text-muted-foreground opacity-70 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100"
                      onClick={(event) => {
                        event.stopPropagation()
                        workbench.closeFileTab(filePath)
                      }}
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary-text"
                      />
                    ) : null}
                  </div>
                )
              })
            ) : (
              <span className="flex items-center px-2.5 text-xs text-muted-foreground">
                未打开文件
              </span>
            )}
          </div>
        </div>

        {activeFilePath ? (
          <>
            <div className="flex h-8 min-h-8 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background px-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <SmartPath path={activeFilePath} className="min-w-0" />
                {fileQuery.data?.lineCount !== undefined ? (
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {fileQuery.data.lineCount} 行
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {isMarkdownPath(activeFilePath) ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="h-6 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => workbench.openFile(activeFilePath, { preview: true })}
                  >
                    <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>预览</span>
                  </Button>
                ) : null}
                {onQuote ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    data-slot="files-quote-button"
                    className="h-6 shrink-0 gap-1 px-2 text-xs tabular-nums"
                    disabled={fileQuery.isPending || fileQuery.isError || fileQuery.data?.binary}
                    onClick={handleQuoteCurrentFile}
                  >
                    <MessageSquareQuote className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{quoteButtonLabel}</span>
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className={cn(
                    'shrink-0 text-muted-foreground',
                    wrap && 'bg-selected text-foreground',
                  )}
                  aria-pressed={wrap}
                  aria-label="自动换行"
                  title="自动换行"
                  onClick={() => workbench.setDiffWrap(!wrap)}
                >
                  <WrapText aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="shrink-0 text-muted-foreground"
                  aria-label="刷新文件"
                  title="刷新文件"
                  onClick={() => void fileQuery.refetch()}
                >
                  <RefreshCw aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
              {fileQuery.isPending ? (
                <div className="grid gap-2 p-4">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-4/5" />
                </div>
              ) : fileQuery.isError ? (
                <div className="p-4">
                  <InlineBanner kind="error" flush>
                    <span>无法读取文件：{fileQuery.error.message}</span>
                  </InlineBanner>
                </div>
              ) : fileQuery.data?.binary ? (
                <EmptyState
                  title="二进制文件"
                  hint="当前文件包含非 UTF-8 二进制内容，工作台仅支持只读浏览文本源码。"
                />
              ) : fileQuery.data ? (
                <>
                  {fileQuery.data.truncated ? (
                    <InlineBanner kind="warn" strip role="note" className="shrink-0 px-3">
                      <span>文件超过 256 KiB 上限，当前仅展示前段只读内容。</span>
                    </InlineBanner>
                  ) : null}
                  <CodeViewer
                    key={activeFilePath}
                    content={fileQuery.data.content}
                    language={fileQuery.data.language}
                    wrap={wrap}
                    highlightLine={highlightLine}
                    selectedRange={selectedRange}
                    label={`源码预览 · ${activeFilePath}`}
                    onPickLine={(line, shiftKey) => {
                      if (shiftKey && selectedRange) {
                        const anchor = selectedRange.start
                        workbench.selectFileRange({
                          start: Math.min(anchor, line),
                          end: Math.max(anchor, line),
                        })
                        return
                      }
                      if (
                        selectedRange &&
                        selectedRange.start === line &&
                        selectedRange.end === line
                      ) {
                        workbench.selectFileRange(null)
                        return
                      }
                      workbench.selectFileRange({ start: line, end: line })
                    }}
                  />
                </>
              ) : null}
            </div>
          </>
        ) : (
          <EmptyState
            title="选择项目文件以阅读"
            hint="点击目录树浏览源码或执行全文搜索，选中代码行区间后可一键引用到左侧对话。"
            action={
              <Button
                variant="outline"
                size="sm"
                className="@min-[700px]/workbench:hidden"
                onClick={() => setNarrowExplorerOpen(true)}
              >
                <FolderTree className="size-3.5" aria-hidden="true" />
                打开项目目录
              </Button>
            }
          />
        )}
      </div>
    </div>
  )
}
