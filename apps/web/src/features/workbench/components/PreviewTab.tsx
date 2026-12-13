import { lazy, Suspense, useMemo, useState } from 'react'
import { FileCode2, FileText } from 'lucide-react'
import {
  Button,
  CodeViewer,
  EmptyState,
  InlineBanner,
  loadMarkdownContent,
  loadMermaidBlock,
  SegmentedControl,
  Skeleton,
  SmartPath,
} from '@/components'
import { cn, isMarkdownPath } from '@/lib'
import type { WorkbenchController } from '../state/use-workbench'
import { useWorkspaceFileQuery, useWorkspaceTreeQuery } from '../state/workspace-queries'

const MarkdownContent = lazy(loadMarkdownContent)
const MermaidBlock = lazy(() =>
  loadMermaidBlock().then((module) => ({ default: module.MermaidBlock })),
)

type MarkdownPreviewLayout = 'rendered' | 'dual' | 'source'

const previewLayoutOptions = [
  { value: 'rendered', label: '渲染' },
  { value: 'dual', label: '双屏' },
  { value: 'source', label: '源码' },
] as const

export function PreviewTab({ workbench }: { workbench: WorkbenchController }) {
  const {
    projectId,
    isProjectWorkspace,
    previewFilePath,
    openFiles,
    previewBlocks,
    activePreviewBlock,
    diffWrap: wrap,
  } = workbench
  const [layout, setLayout] = useState<MarkdownPreviewLayout>('rendered')
  const [sourceChoice, setSourceChoice] = useState<'auto' | 'file' | 'block'>('auto')

  const rootTreeQuery = useWorkspaceTreeQuery(
    projectId,
    undefined,
    Boolean(isProjectWorkspace && projectId && !previewFilePath),
  )

  const candidateMdFile = useMemo(() => {
    if (!isProjectWorkspace) return null
    if (previewFilePath && isMarkdownPath(previewFilePath)) return previewFilePath
    const openMd = [...openFiles].reverse().find((file) => isMarkdownPath(file))
    if (openMd) return openMd
    const readme = rootTreeQuery.data?.entries.find(
      (entry) => entry.kind === 'file' && !entry.locked && /^readme\.md$/i.test(entry.name),
    )
    return readme?.path ?? null
  }, [isProjectWorkspace, previewFilePath, openFiles, rootTreeQuery.data?.entries])

  const showingWorkspaceFile = Boolean(
    isProjectWorkspace &&
    candidateMdFile &&
    (sourceChoice === 'file' ||
      (sourceChoice === 'auto' && (Boolean(previewFilePath) || !activePreviewBlock))),
  )

  const fileQuery = useWorkspaceFileQuery(
    projectId,
    candidateMdFile,
    Boolean(showingWorkspaceFile && candidateMdFile),
  )

  if (showingWorkspaceFile && candidateMdFile) {
    const content = fileQuery.data?.content
    const sourcePane =
      content !== undefined ? (
        <CodeViewer
          content={content}
          language="markdown"
          label={`Markdown 源码 · ${candidateMdFile}`}
          wrap={wrap}
        />
      ) : null
    const renderedPane =
      content !== undefined ? (
        <div className="thin-scroll min-h-0 min-w-0 flex-1 overflow-auto p-4">
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            <MarkdownContent content={content} />
          </Suspense>
        </div>
      ) : null

    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-9 min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted px-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <SmartPath path={candidateMdFile} className="min-w-0" />
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="hidden @min-[700px]/workbench:block">
              <SegmentedControl
                compact
                aria-label="文档预览模式"
                options={previewLayoutOptions}
                value={layout}
                onChange={setLayout}
              />
            </div>
            {previewBlocks.length > 0 ? (
              <Button
                variant="ghost"
                size="xs"
                className="h-6 px-2 text-xs text-muted-foreground"
                onClick={() => setSourceChoice('block')}
              >
                对话产物 ({previewBlocks.length})
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground"
              aria-label="在文件视图打开"
              title="在文件视图打开"
              onClick={() => workbench.openFile(candidateMdFile)}
            >
              <FileCode2 aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden bg-background">
          {fileQuery.isPending ? (
            <div className="grid w-full gap-2 p-4">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ) : fileQuery.isError ? (
            <div className="w-full p-4">
              <InlineBanner kind="error" flush>
                <span>文档加载失败：{fileQuery.error.message}</span>
              </InlineBanner>
            </div>
          ) : layout === 'source' ? (
            sourcePane
          ) : layout === 'dual' && sourcePane && renderedPane ? (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border @min-[700px]/workbench:grid-cols-2 @min-[700px]/workbench:divide-x @min-[700px]/workbench:divide-y-0">
              <div className="flex min-h-0 min-w-0 flex-col">{sourcePane}</div>
              {renderedPane}
            </div>
          ) : (
            renderedPane
          )}
        </div>
      </div>
    )
  }

  if (activePreviewBlock) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-9 min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted px-2.5">
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden">
            {previewBlocks.map((block) => {
              const active = block.id === activePreviewBlock.id
              return (
                <button
                  key={block.id}
                  type="button"
                  className={cn(
                    'shrink-0 rounded-md px-2 py-0.5 text-xs transition-colors',
                    active
                      ? 'bg-selected font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                  onClick={() => workbench.selectPreviewBlock(block.id)}
                >
                  {block.title}
                </button>
              )
            })}
          </div>
          {candidateMdFile ? (
            <Button
              variant="ghost"
              size="xs"
              className="h-6 shrink-0 px-2 text-xs text-muted-foreground"
              onClick={() => setSourceChoice('file')}
            >
              项目文档
            </Button>
          ) : null}
        </div>

        <div className="thin-scroll min-h-0 flex-1 overflow-auto bg-background p-4">
          <Suspense fallback={<Skeleton className="h-32 w-full" />}>
            {activePreviewBlock.kind === 'mermaid' ? (
              <MermaidBlock code={activePreviewBlock.content} />
            ) : (
              <MarkdownContent content={activePreviewBlock.content} />
            )}
          </Suspense>
        </div>
      </div>
    )
  }

  return (
    <EmptyState
      title="暂无可预览内容"
      hint={
        isProjectWorkspace
          ? '可在「文件」标签打开任意 Markdown 文档并点击预览，或等待助手生成长文档与 Mermaid 图表。'
          : '助手生成结构化文档或 Mermaid 图表后，可在此聚焦阅读与导出。'
      }
    />
  )
}
