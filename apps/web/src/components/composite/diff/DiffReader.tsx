import {
  lazy,
  Suspense,
  memo,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  Maximize2,
  Rows2,
  WrapText,
} from 'lucide-react'
import {
  analyzeDiff,
  isMarkdownPath,
  pathBaseName,
  prepareMarkdown,
  type DiffAnalysis,
  type DiffDocument,
  type DiffHunk,
  type DocumentMode,
} from '@/lib'
import { Button } from '../../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu'
import { CopyButton } from '../copy-button'
import { MarkdownBlockBoundary } from '../markdown/MarkdownBlockBoundary'
import { SegmentedControl } from '../segmented-control'
import { DiffStatsBadges } from './diff-primitives'
import { DiffSource } from './DiffSource'

export type DiffLayout = 'unified' | 'split'

export interface DiffReaderHandle {
  rememberPosition: () => void
}

const MarkdownDiff = lazy(() => import('../markdown/MarkdownDiff'))

const layouts = [
  {
    value: 'unified',
    label: '行内',
    icon: <Rows2 className="size-3 opacity-80" aria-hidden="true" />,
  },
  {
    value: 'split',
    label: '并排',
    icon: <Columns2 className="size-3 opacity-80" aria-hidden="true" />,
  },
] as const

export function DiffLayoutControls({
  layout,
  wrap,
  showLayout,
  showWrap,
  onChangeLayout,
  onChangeWrap,
}: {
  layout: DiffLayout
  wrap: boolean
  showLayout: boolean
  showWrap: boolean
  onChangeLayout: (layout: DiffLayout) => void
  onChangeWrap: (wrap: boolean) => void
}) {
  if (!showLayout && !showWrap) return null
  return (
    <>
      {showLayout ? (
        <SegmentedControl
          compact
          aria-label="对比视图"
          options={layouts}
          value={layout}
          onChange={onChangeLayout}
          className="h-7 border border-border/80"
        />
      ) : null}
      {showWrap ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 rounded-md text-muted-foreground hover:text-foreground aria-pressed:bg-selected aria-pressed:text-foreground"
          aria-pressed={wrap}
          title="自动换行"
          aria-label="自动换行"
          onClick={() => onChangeWrap(!wrap)}
        >
          <WrapText className="size-3.5" aria-hidden="true" />
        </Button>
      ) : null}
    </>
  )
}

const versions = [
  { value: 'compare', label: '对照' },
  { value: 'before', label: '修改前' },
  { value: 'after', label: '修改后' },
  { value: 'source', label: '源码' },
] as const

function formatHunkRange(block: DiffHunk, mode: DocumentMode | 'source') {
  if (!block.rows.length) return block.complete ? '空文件' : '无内容行'
  const before = mode === 'before' || (mode !== 'after' && !block.newCount)
  const start = before ? block.oldStart : block.newStart
  const count = before ? block.oldCount : block.newCount
  if (!count) return '无对应行'
  return count > 1 ? `L${start}–${start + count - 1}` : `L${start}`
}

export function DiffHunkNav({
  blocks,
  current,
  mode,
  onJump,
}: {
  blocks: readonly { block: DiffHunk; title: string }[]
  current: number
  mode: DocumentMode | 'source'
  onJump: (index: number) => void
}) {
  if (blocks.length < 2) return null
  const clamped = Math.max(0, Math.min(current, blocks.length - 1))
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground"
        aria-label="上一处变更"
        title="上一处变更 (K)"
        onClick={() => onJump((clamped - 1 + blocks.length) % blocks.length)}
      >
        <ChevronUp aria-hidden="true" />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="min-h-7 rounded-md px-1 text-xs text-muted-foreground tabular-nums hover:bg-accent"
          aria-label="变更目录"
          title="变更目录"
        >
          {clamped + 1} / {blocks.length}
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {blocks.map(({ block, title }, i) => (
            <DropdownMenuItem key={i} onClick={() => onJump(i)}>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {formatHunkRange(block, mode)}
              </span>
              <span className="min-w-0 flex-1 truncate">{title}</span>
              <DiffStatsBadges stats={block.stats} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground"
        aria-label="下一处变更"
        title="下一处变更 (J)"
        onClick={() => onJump((clamped + 1) % blocks.length)}
      >
        <ChevronDown aria-hidden="true" />
      </Button>
    </>
  )
}

const HunkBody = memo(function HunkBody({
  block,
  path,
  mode,
  defer,
  layout,
  wrap,
  pureAdd,
  pureRemove,
  hideContext,
  onExpandContext,
}: {
  block: DiffHunk
  path: string
  mode: DocumentMode | null
  defer: boolean
  layout: DiffLayout
  wrap: boolean
  pureAdd: boolean
  pureRemove: boolean
  hideContext: boolean
  onExpandContext?: (() => void) | undefined
}) {
  const reading = mode !== null
  const preview = useMemo(() => (reading ? prepareMarkdown(block) : null), [block, reading])
  if (!block.rows.length)
    return <p className="p-4 text-sm text-muted-foreground">没有可展示的内容行</p>
  if (mode && preview && (mode !== 'compare' || preview.canCompare))
    return (
      <MarkdownBlockBoundary raw={block.rows.map((r) => r.marker + r.text).join('\n')}>
        <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">正在排版片段…</p>}>
          <MarkdownDiff preview={preview} mode={mode} />
        </Suspense>
      </MarkdownBlockBoundary>
    )
  return (
    <>
      {mode && (
        <p className="px-3 py-1.5 text-xs text-muted-foreground">
          此片段无法可靠渲染，已显示源码对照。
        </p>
      )}
      <DiffSource
        defer={defer}
        block={block}
        path={path}
        split={layout === 'split'}
        wrap={wrap}
        pureAdd={pureAdd}
        pureRemove={pureRemove}
        hideContext={hideContext}
        onExpandContext={onExpandContext}
      />
    </>
  )
})

function useDiffNavigation(
  count: number,
  controlledActive?: number,
  onActiveChange?: (index: number) => void,
) {
  const [localActive, setLocalActive] = useState(0)
  const [closed, setClosed] = useState<number[]>([])
  const rawActive = controlledActive ?? localActive
  const current = Math.max(0, Math.min(rawActive, count - 1))
  const scroll = useRef<HTMLDivElement>(null)
  const target = useRef<{ index: number; line?: string; offset?: number } | null>(null)
  const lastScrollTop = useRef(0)
  const lastControlled = useRef(controlledActive)

  function updateActive(next: number) {
    lastControlled.current = next
    setLocalActive(next)
    onActiveChange?.(next)
  }

  function toggle(index: number) {
    updateActive(index)
    setClosed((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]))
  }

  function jump(index: number) {
    if (count <= 0) return
    const next = (index + count) % count
    target.current = { index: next }
    setClosed((prev) => prev.filter((i) => i !== next))
    updateActive(next)
  }

  function onScroll() {
    const view = scroll.current
    if (!view || count < 2 || view.scrollTop === lastScrollTop.current) return
    lastScrollTop.current = view.scrollTop
    if (view.scrollTop + view.clientHeight >= view.scrollHeight - 1) return updateActive(count - 1)
    const top = view.getBoundingClientRect().top + 32
    let index = current
    while (index > 0 && view.children[index]!.getBoundingClientRect().top > top) index--
    while (index + 1 < count && view.children[index + 1]!.getBoundingClientRect().top <= top)
      index++
    if (index !== current) updateActive(index)
  }

  // 切换布局前记录可见源码行。切换文档模式或目标行缺失时按变更块定位。
  function rememberPosition() {
    const view = scroll.current
    if (!view || !view.scrollTop) return
    target.current = { index: current }
    const section = view.children[current]
    if (!section) return
    const top = view.getBoundingClientRect().top
    for (const row of section.querySelectorAll<HTMLElement>('[data-diff-line]')) {
      const rect = row.getBoundingClientRect()
      if (rect.bottom <= top) continue
      if (rect.top <= top && row.dataset.diffLine) {
        target.current = { index: current, line: row.dataset.diffLine, offset: rect.top - top }
      }
      break
    }
  }

  useLayoutEffect(() => {
    const view = scroll.current
    if (!view) return
    if (controlledActive !== undefined && controlledActive !== lastControlled.current) {
      lastControlled.current = controlledActive
      if (controlledActive >= 0 && controlledActive < count && !target.current) {
        target.current = { index: controlledActive }
      }
    }
    const anchor = target.current
    if (!anchor) return
    target.current = null
    const section = view.children[anchor.index]
    if (section) {
      const line = anchor.line ? section.querySelector(`[data-diff-line="${anchor.line}"]`) : null
      view.scrollTop +=
        (line ?? section).getBoundingClientRect().top -
        view.getBoundingClientRect().top -
        (line ? (anchor.offset ?? 0) : 0)
      lastScrollTop.current = view.scrollTop
    }
  })

  return { current, closed, scroll, toggle, jump, onScroll, rememberPosition }
}

export function DiffReader({
  file,
  analysis,
  layout,
  wrap,
  onChangeLayout,
  onChangeWrap,
  onOpenFullscreen,
  forcedMode,
  hideToolbar = false,
  hideLayoutControls = false,
  readerRef,
  onReadingChange,
  activeHunk,
  onActiveHunkChange,
  label,
}: {
  file: DiffDocument
  analysis?: DiffAnalysis | undefined
  layout: DiffLayout
  wrap: boolean
  onChangeLayout: (layout: DiffLayout) => void
  onChangeWrap: (wrap: boolean) => void
  onOpenFullscreen?: (() => void) | undefined
  forcedMode?: DocumentMode | 'source' | undefined
  hideToolbar?: boolean | undefined
  hideLayoutControls?: boolean | undefined
  readerRef?: Ref<DiffReaderHandle> | undefined
  onReadingChange?: ((reading: boolean) => void) | undefined
  activeHunk?: number | undefined
  onActiveHunkChange?: ((index: number) => void) | undefined
  label: string
}) {
  const markdown = isMarkdownPath(file.path)
  const resolved = useMemo(() => analysis ?? analyzeDiff(file), [analysis, file])
  const { blocks, pureAdd, pureRemove, singleSide } = resolved
  const singlePreviewMode: DocumentMode = pureRemove ? 'before' : 'after'
  const [localMode, setLocalMode] = useState<DocumentMode | 'source'>(
    markdown && !file.pending && !file.diffTruncated
      ? singleSide
        ? singlePreviewMode
        : 'compare'
      : 'source',
  )
  const [foldedContexts, setFoldedContexts] = useState<number[]>([])
  const mode = forcedMode ?? localMode
  const reading = mode !== 'source'
  const versionOptions = useMemo(
    () =>
      singleSide
        ? ([
            { value: singlePreviewMode, label: '预览' },
            { value: 'source', label: '源码' },
          ] as const)
        : versions,
    [singlePreviewMode, singleSide],
  )

  const { current, closed, scroll, toggle, jump, onScroll, rememberPosition } = useDiffNavigation(
    blocks.length,
    activeHunk,
    onActiveHunkChange,
  )
  useImperativeHandle(readerRef, () => ({ rememberPosition }))

  const multi = blocks.length > 1
  const split = !reading && !singleSide && layout === 'split'
  const totalLines = useMemo(
    () => blocks.reduce((sum, { block }) => sum + block.rows.length, 0),
    [blocks],
  )
  const copyText = useMemo(() => {
    const preferOld = mode === 'before' || pureRemove
    return blocks
      .map(({ block }) =>
        block.rows
          .filter((row) => (preferOld ? row.marker !== '+' : row.marker !== '−'))
          .map((row) => row.text)
          .join('\n'),
      )
      .filter(Boolean)
      .join('\n\n')
  }, [blocks, mode, pureRemove])
  const showMdVersions = markdown && !forcedMode
  const showLayoutToggle = !hideLayoutControls && !reading && !singleSide
  const showSingleSideLabel = !hideLayoutControls && !reading && singleSide
  const showWrapToggle = !hideLayoutControls && !reading
  const singleSideLabel =
    totalLines === 0
      ? '空文件'
      : pureAdd
        ? `新建内容 · ${totalLines} 行`
        : `${file.pending ? '待删内容' : '已删内容'} · ${totalLines} 行`
  const fileBaseName = pathBaseName(file.path)
  const showAuxBar =
    !hideToolbar &&
    (showMdVersions ||
      showLayoutToggle ||
      showSingleSideLabel ||
      showWrapToggle ||
      multi ||
      (reading && Boolean(copyText)))

  function toggleContextFold(index: number) {
    setFoldedContexts((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index],
    )
  }

  return (
    <div className="@container/reader flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      {showAuxBar && (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/60 bg-card/30 px-2.5 py-1">
          {showMdVersions && (
            <SegmentedControl
              compact
              options={versionOptions}
              value={mode}
              onChange={(value) => {
                rememberPosition()
                setLocalMode(value)
                onReadingChange?.(value !== 'source')
              }}
              aria-label="文档版本"
            />
          )}
          {showLayoutToggle && (
            <SegmentedControl
              compact
              aria-label="对比视图"
              options={layouts}
              value={layout}
              onChange={(next) => {
                rememberPosition()
                onChangeLayout(next)
              }}
            />
          )}
          {showSingleSideLabel && (
            <span
              data-slot="diff-single-side-label"
              className="px-1 text-xs text-muted-foreground tabular-nums"
            >
              {singleSideLabel}
            </span>
          )}
          <div className="ms-auto flex shrink-0 items-center gap-0.5">
            {reading && <span className="px-1 text-xs text-muted-foreground">片段预览</span>}
            {copyText && <CopyButton text={copyText} subject="内容" />}
            {showWrapToggle && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground aria-pressed:bg-selected aria-pressed:text-foreground"
                aria-pressed={wrap}
                title="自动换行"
                aria-label="自动换行"
                onClick={() => {
                  rememberPosition()
                  onChangeWrap(!wrap)
                }}
              >
                <WrapText aria-hidden="true" />
              </Button>
            )}
            <DiffHunkNav blocks={blocks} current={current} mode={mode} onJump={jump} />
          </div>
        </div>
      )}

      {split && onOpenFullscreen ? (
        <div
          data-slot="diff-narrow-split-hint"
          className="hidden shrink-0 items-center justify-between gap-2 border-b border-info-border bg-info-soft px-2.5 py-1 text-xs text-foreground @max-[499px]/reader:flex"
        >
          <span className="min-w-0 truncate">当前侧栏较窄，可切宽幅双栏查看</span>
          <button
            type="button"
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-primary-text hover:bg-accent"
            onClick={onOpenFullscreen}
          >
            <Maximize2 className="size-3" aria-hidden="true" />
            <span>宽幅查看</span>
          </button>
        </div>
      ) : null}

      {split && (
        <div className="grid shrink-0 grid-cols-2 border-y border-border/50 bg-muted/40 text-xs text-muted-foreground">
          <span className="px-3 py-1">− 修改前</span>
          <span className="border-s border-border/60 px-3 py-1">+ 修改后</span>
        </div>
      )}

      <div
        className="project-diff thin-scroll min-h-0 flex-1 overflow-auto overscroll-contain [scrollbar-gutter:stable]"
        role="region"
        aria-label={label}
        tabIndex={0}
        ref={scroll}
        onScroll={onScroll}
      >
        {!blocks.length && (
          <p className="p-4 text-sm text-muted-foreground">空文件，没有内容行变更。</p>
        )}
        {blocks.map(({ block, title }, i) => {
          const previous = blocks[i - 1]?.block
          const start = block.newStart + (block.newCount ? 0 : 1)
          const missing = start - (previous ? previous.newStart + (previous.newCount || 1) : 1)
          const expanded = !closed.includes(i)
          const contextCount = block.rows.length - block.stats.added - block.stats.removed
          const contextFolded = foldedContexts.includes(i)
          const canFoldContext = !reading && contextCount > 0 && block.complete && expanded
          const showHunkBar =
            (!reading && hideLayoutControls) ||
            multi ||
            missing > 0 ||
            !block.complete ||
            canFoldContext ||
            !singleSide
          const normalizedTitle = title.trim()
          const displayTitle =
            normalizedTitle && normalizedTitle !== fileBaseName ? normalizedTitle : undefined
          const atHeader = block.header.startsWith('@@') ? block.header : ''
          const showHunkCopy = i === 0 && hideLayoutControls && !showAuxBar && Boolean(copyText)
          const hunkSummary = reading ? (
            <>
              {displayTitle ? (
                <span className="min-w-0 truncate font-medium text-foreground/85">
                  {displayTitle}
                </span>
              ) : null}
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                {formatHunkRange(block, mode)}
              </span>
            </>
          ) : (
            <>
              {displayTitle ? (
                <>
                  <span className="shrink-0 font-medium text-foreground/85">{displayTitle}</span>
                  <span aria-hidden="true" className="shrink-0 opacity-60">
                    ·
                  </span>
                </>
              ) : null}
              <code className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
                {atHeader || formatHunkRange(block, mode)}
              </code>
            </>
          )

          return (
            <section key={i} className="min-w-0">
              {missing > 0 && (
                <div
                  className={
                    i > 0
                      ? 'border-y border-dashed border-border bg-muted/60 px-3 py-1 text-xs text-muted-foreground'
                      : 'border-b border-dashed border-border bg-muted/60 px-3 py-1 text-xs text-muted-foreground'
                  }
                >
                  … {missing} 行未包含在补丁中
                </div>
              )}
              {showHunkBar && (
                <div
                  data-slot="diff-hunk-bar"
                  aria-current={current === i ? 'location' : undefined}
                  className={
                    i > 0 && missing <= 0
                      ? 'sticky top-0 z-(--z-sticky) flex min-h-7 w-full items-center gap-1 border-y border-border bg-muted pe-2 text-xs text-muted-foreground aria-[current=location]:inset-shadow-[2px_0_var(--primary-text)] pointer-coarse:min-h-10'
                      : 'sticky top-0 z-(--z-sticky) flex min-h-7 w-full items-center gap-1 border-b border-border bg-muted pe-2 text-xs text-muted-foreground aria-[current=location]:inset-shadow-[2px_0_var(--primary-text)] pointer-coarse:min-h-10'
                  }
                >
                  {multi ? (
                    <button
                      className="flex min-h-7 min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1 text-start text-muted-foreground hover:text-foreground pointer-coarse:min-h-10"
                      type="button"
                      title={atHeader || undefined}
                      aria-expanded={expanded}
                      onClick={() => toggle(i)}
                    >
                      {expanded ? (
                        <ChevronDown className="size-3.5 shrink-0 opacity-75" />
                      ) : (
                        <ChevronRight className="size-3.5 shrink-0 opacity-75" />
                      )}
                      {hunkSummary}
                    </button>
                  ) : (
                    <div
                      className="flex min-h-7 min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1 text-muted-foreground pointer-coarse:min-h-10"
                      title={atHeader || undefined}
                    >
                      {hunkSummary}
                    </div>
                  )}
                  <div className="flex shrink-0 items-center gap-1.5">
                    {canFoldContext && (
                      <button
                        type="button"
                        className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-sm px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:min-h-9"
                        aria-expanded={!contextFolded}
                        onClick={() => toggleContextFold(i)}
                      >
                        {contextFolded ? (
                          <ChevronsUpDown className="size-3" aria-hidden="true" />
                        ) : (
                          <ChevronsDownUp className="size-3" aria-hidden="true" />
                        )}
                        <span>
                          {contextFolded ? '展开' : '折叠'} {contextCount} 行上下文
                        </span>
                      </button>
                    )}
                    {!block.complete && (
                      <span className="shrink-0 text-warning-text">有限预览</span>
                    )}
                    {multi && <DiffStatsBadges stats={block.stats} truncated={!block.complete} />}
                    {showHunkCopy && <CopyButton text={copyText} subject="内容" />}
                  </div>
                </div>
              )}
              {expanded && (
                <HunkBody
                  defer={i > 0}
                  block={block}
                  path={file.path}
                  mode={reading ? mode : null}
                  wrap={wrap}
                  layout={split ? 'split' : 'unified'}
                  pureAdd={pureAdd && !split}
                  pureRemove={pureRemove && !split}
                  hideContext={contextFolded}
                  onExpandContext={() => toggleContextFold(i)}
                />
              )}
              {expanded && block.noNewline && (
                <p className="px-3 py-1 text-xs text-muted-foreground">文件末尾无换行符</p>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
