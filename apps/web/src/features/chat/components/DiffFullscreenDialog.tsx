import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { WrapText, X } from 'lucide-react'
import type { Run } from '@/api'
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  SegmentedControl,
  StatusBadge,
} from '@/components'
import { analyzeDiff, isMarkdownPath, type DiffAnalysis } from '../diff'
import type { DocumentMode } from '../markdown-diff'
import {
  fileApprovalLabels,
  resolveArtifactStatus,
  type ApprovalDecision,
  type DiffCapableArtifact,
  type SessionArtifact,
} from '../state/artifacts'
import { useArtifactReviewControls, type DiffLayout } from '../state/use-inspector'
import { DiffHunkNav, DiffReader } from './DiffReader'
import {
  ArtifactApprovalFooter,
  ArtifactRevisionBar,
  CreateDirsNotice,
  InspectorArtifactNav,
  TruncatedDiffBanner,
} from './InspectorArtifactNav'
import { DiffStatsBadges } from './ProcessPrimitives'

type FullscreenMdView = 'dual' | DocumentMode | 'source'

const dualRightOptions = [
  { value: 'compare', label: '对照' },
  { value: 'before', label: '修改前' },
  { value: 'after', label: '修改后' },
] as const

const mdWideOptions = [
  { value: 'dual', label: '双屏' },
  { value: 'compare', label: '对照' },
  { value: 'after', label: '修改后' },
  { value: 'source', label: '源码' },
] as const

const dualMinWidth = 760

function FullscreenDiffBody({
  selected,
  analysis,
  diffWrap,
  activeHunk,
  onActiveHunkChange,
  onChangeDiffWrap,
}: {
  selected: DiffCapableArtifact
  analysis: DiffAnalysis
  diffWrap: boolean
  activeHunk: number
  onActiveHunkChange: (index: number) => void
  onChangeDiffWrap: (wrap: boolean) => void
}) {
  const markdown = isMarkdownPath(selected.path)
  const { pureRemove, singleSide } = analysis
  const singlePreviewMode: DocumentMode = pureRemove ? 'before' : 'after'
  const wideOptions = useMemo(
    () =>
      singleSide
        ? ([
            { value: 'dual', label: '双屏' },
            { value: singlePreviewMode, label: '预览' },
            { value: 'source', label: '源码' },
          ] as const)
        : mdWideOptions,
    [singlePreviewMode, singleSide],
  )
  const containerRef = useRef<HTMLDivElement>(null)
  const [wideDual, setWideDual] = useState(true)
  const [codeLayout, setCodeLayout] = useState<DiffLayout>('split')
  const [mdView, setMdView] = useState<FullscreenMdView>(
    markdown && !selected.pending && !selected.diffTruncated ? 'dual' : 'source',
  )
  const [dualRightMode, setDualRightMode] = useState<DocumentMode>(
    singleSide ? singlePreviewMode : 'compare',
  )

  useLayoutEffect(() => {
    const element = containerRef.current
    if (!element) return
    const sync = () => setWideDual(element.getBoundingClientRect().width >= dualMinWidth)
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const showDualMarkdown = markdown && mdView === 'dual' && wideDual

  return (
    <div ref={containerRef} className="flex min-h-0 flex-1 flex-col bg-background">
      {markdown && wideDual ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-1.5">
          <SegmentedControl
            compact
            aria-label="宽幅文档视图"
            options={wideOptions}
            value={mdView}
            onChange={setMdView}
          />
          {showDualMarkdown ? (
            <div className="ms-auto flex shrink-0 items-center gap-1.5">
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground aria-pressed:bg-selected aria-pressed:text-foreground"
                aria-pressed={diffWrap}
                aria-label="源码自动换行"
                title="源码自动换行"
                onClick={() => onChangeDiffWrap(!diffWrap)}
              >
                <WrapText aria-hidden="true" />
              </Button>
              {!singleSide ? (
                <SegmentedControl
                  compact
                  aria-label="右栏预览版本"
                  options={dualRightOptions}
                  value={dualRightMode}
                  onChange={setDualRightMode}
                />
              ) : null}
              <DiffHunkNav
                blocks={analysis.blocks}
                current={activeHunk}
                mode={dualRightMode}
                onJump={onActiveHunkChange}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {showDualMarkdown ? (
        <div
          data-slot="fullscreen-md-dual"
          className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-border"
        >
          <section className="flex min-h-0 min-w-0 flex-col">
            <div className="shrink-0 border-b border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
              Markdown 源码差异
            </div>
            <DiffReader
              file={selected}
              analysis={analysis}
              layout="unified"
              wrap={diffWrap}
              onChangeLayout={() => undefined}
              onChangeWrap={onChangeDiffWrap}
              forcedMode="source"
              hideToolbar
              activeHunk={activeHunk}
              onActiveHunkChange={onActiveHunkChange}
              label="Markdown 源码差异"
            />
          </section>
          <section className="flex min-h-0 min-w-0 flex-col">
            <div className="shrink-0 border-b border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
              渲染预览
            </div>
            <DiffReader
              file={selected}
              analysis={analysis}
              layout="unified"
              wrap={diffWrap}
              onChangeLayout={() => undefined}
              onChangeWrap={onChangeDiffWrap}
              forcedMode={dualRightMode}
              hideToolbar
              activeHunk={activeHunk}
              onActiveHunkChange={onActiveHunkChange}
              label="Markdown 渲染预览"
            />
          </section>
        </div>
      ) : (
        <DiffReader
          file={selected}
          analysis={analysis}
          layout={markdown && mdView !== 'source' ? 'unified' : codeLayout}
          wrap={diffWrap}
          onChangeLayout={setCodeLayout}
          onChangeWrap={onChangeDiffWrap}
          forcedMode={markdown && wideDual && mdView !== 'dual' ? mdView : undefined}
          activeHunk={activeHunk}
          onActiveHunkChange={onActiveHunkChange}
          label={selected.pending ? '补丁差异' : '已应用补丁'}
        />
      )}
    </div>
  )
}

export function DiffFullscreenDialog({
  artifacts,
  selected,
  diffWrap,
  recovering,
  decideApproval,
  onSelectArtifact,
  onChangeDiffWrap,
  onClose,
}: {
  artifacts: readonly SessionArtifact[]
  selected: DiffCapableArtifact
  diffWrap: boolean
  recovering?: Run['status'] | undefined
  decideApproval: ApprovalDecision
  onSelectArtifact: (id: string) => void
  onChangeDiffWrap: (wrap: boolean) => void
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const status = resolveArtifactStatus(selected, recovering)
  const approveLabel =
    selected.kind === 'diff' ? fileApprovalLabels[selected.tool].confirm : '批准并继续'
  const { diffAnalysis, activeHunk, setActiveHunk, onKeyDown } = useArtifactReviewControls({
    artifacts,
    selected,
    onSelectArtifact,
  })
  const analysis = diffAnalysis ?? analyzeDiff(selected)

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        initialFocus={closeRef}
        className="@container/fullscreen flex h-[min(860px,calc(100dvh-var(--chrome-top,0px)-32px))] w-[min(1180px,calc(100vw-32px))] flex-col overflow-hidden bg-background p-0"
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">宽幅审阅 · {selected.path}</DialogTitle>

        <header className="flex h-11 min-h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="flex min-w-0 max-w-[340px] flex-1 items-center">
              <InspectorArtifactNav
                artifacts={artifacts}
                selected={selected}
                recovering={recovering}
                onSelectArtifact={onSelectArtifact}
                triggerSlot="fullscreen-file-trigger"
              />
            </div>
            <code
              title={selected.path}
              className="hidden min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground @min-[760px]/fullscreen:block"
            >
              {selected.path}
            </code>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <StatusBadge tone={status.tone} compact>
              {status.label}
            </StatusBadge>
            <DiffStatsBadges
              stats={selected.diffStats}
              truncated={Boolean(selected.diffTruncated)}
            />
            <Button
              ref={closeRef}
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label="关闭宽幅审阅"
              title="关闭宽幅审阅"
              onClick={onClose}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        </header>

        <ArtifactRevisionBar
          artifacts={artifacts}
          selected={selected}
          onSelectArtifact={onSelectArtifact}
          className="shrink-0 border-b border-border bg-card px-3 py-1.5"
        />

        <CreateDirsNotice
          dirs={selected.kind === 'diff' ? selected.createDirs : undefined}
          pending={selected.pending}
          className="shrink-0 border-b border-border bg-card px-3.5 py-1.5"
        />

        {selected.diffTruncated ? <TruncatedDiffBanner pending={selected.pending} /> : null}

        <FullscreenDiffBody
          key={selected.id + ':' + selected.status}
          selected={selected}
          analysis={analysis}
          diffWrap={diffWrap}
          activeHunk={activeHunk}
          onActiveHunkChange={setActiveHunk}
          onChangeDiffWrap={onChangeDiffWrap}
        />

        {selected.pending ? (
          <ArtifactApprovalFooter
            hint="关闭弹窗后也可在左侧对话直接提修改意见"
            approveLabel={approveLabel}
            acpOptions={selected.kind === 'acp' ? selected.approvalOptions : undefined}
            recovering={recovering}
            decideApproval={decideApproval}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
