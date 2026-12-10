import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { CircleAlert, Code2, Download, GitBranch, Maximize2, RotateCcw } from 'lucide-react'
import { CopyButton, iconButtonVariants } from '@/components'
import { resolveMermaidThemeColors } from '@/lib'
import {
  downloadBlob,
  downloadTextFile,
  sanitizeMermaidSvg,
  svgToDataUrl,
  svgToPngBlob,
} from '../markdown-export'
import { MarkdownActionMenu } from './MarkdownActionMenu'
import { MarkdownFullscreenDialog } from './MarkdownFullscreenDialog'

type BeautifulMermaidModule = typeof import('beautiful-mermaid')

let loadedMermaid: BeautifulMermaidModule | null = null
let mermaidLoader: Promise<BeautifulMermaidModule> | null = null

function loadMermaid(): Promise<BeautifulMermaidModule> {
  mermaidLoader ??= import('beautiful-mermaid').then((module) => {
    loadedMermaid = module
    return module
  })
  return mermaidLoader
}

function useMermaidModule(enabled: boolean): {
  module: BeautifulMermaidModule | null
  error: string | null
} {
  const [module, setModule] = useState<BeautifulMermaidModule | null>(() => loadedMermaid)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled || module) return
    let active = true
    void loadMermaid().then(
      (resolved) => {
        if (active) setModule(resolved)
      },
      () => {
        if (active) setError('图表渲染器加载失败')
      },
    )
    return () => {
      active = false
    }
  }, [enabled, module])

  return { module, error }
}

function getThemeSnapshot(): string {
  const root = document.documentElement
  const mode = root.classList.contains('dark') ? 'dark' : 'light'
  return root.dataset.themeSig || `${mode}:${root.dataset.contrast || 'default'}`
}

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-contrast', 'data-theme-sig'],
  })
  return () => observer.disconnect()
}

function readMermaidThemeColors(snapshot: string) {
  return resolveMermaidThemeColors(snapshot.startsWith('dark'))
}

export function MermaidBlock({ code, streaming = false }: { code: string; streaming?: boolean }) {
  const themeMode = useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => 'light')
  const [view, setView] = useState<'diagram' | 'source'>('diagram')
  const [fullscreen, setFullscreen] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [exportError, setExportError] = useState<string | null>(null)
  const exportErrorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(exportErrorTimer.current), [])

  const trimmed = code.trim()
  const shouldRenderDiagram = !streaming && trimmed.length > 0
  const { module: mermaidModule, error: moduleError } = useMermaidModule(shouldRenderDiagram)

  const { svg: readySvg, error: renderError } = useMemo(() => {
    void retryTick
    if (!shouldRenderDiagram) return { svg: null, error: null }
    if (moduleError) return { svg: null, error: moduleError }
    if (!mermaidModule) return { svg: null, error: null }
    try {
      const raw = mermaidModule.renderMermaidSVG(trimmed, {
        ...readMermaidThemeColors(themeMode),
        padding: 28,
      })
      return { svg: sanitizeMermaidSvg(raw), error: null }
    } catch (cause) {
      return {
        svg: null,
        error: cause instanceof Error ? cause.message : '图表语法暂不支持预览',
      }
    }
  }, [shouldRenderDiagram, mermaidModule, moduleError, trimmed, themeMode, retryTick])

  const imageSrc = useMemo(() => (readySvg ? svgToDataUrl(readySvg) : null), [readySvg])
  const showDiagram = !streaming && view === 'diagram' && !renderError

  const downloadItems = [
    ...(readySvg
      ? [
          {
            id: 'svg',
            label: '下载 SVG 矢量图',
            onSelect: () =>
              downloadTextFile(readySvg, 'diagram.svg', 'image/svg+xml;charset=utf-8'),
          },
          {
            id: 'png',
            label: '下载 PNG 图片',
            onSelect: async () => {
              try {
                const blob = await svgToPngBlob(readySvg, readMermaidThemeColors(themeMode).bg)
                downloadBlob(blob, 'diagram.png')
              } catch {
                clearTimeout(exportErrorTimer.current)
                setExportError('导出 PNG 失败，请重试')
                exportErrorTimer.current = setTimeout(() => setExportError(null), 2400)
              }
            },
          },
        ]
      : []),
    {
      id: 'mmd',
      label: '下载 Mermaid 源文',
      onSelect: () => downloadTextFile(code, 'diagram.mmd', 'text/plain;charset=utf-8'),
    },
  ]

  const segmentedButtonClass =
    'inline-flex min-h-6 shrink-0 items-center gap-1 rounded-sm px-2 text-xs font-medium text-muted-foreground transition-colors duration-100 hover:text-foreground data-[active=true]:bg-card data-[active=true]:text-foreground data-[active=true]:shadow-sm'

  return (
    <div className="code-block mermaid-block" data-view={showDiagram ? 'diagram' : 'source'}>
      <div className="code-header">
        <span className="flex min-w-0 items-center gap-1.5 font-mono text-[0.71875rem] font-medium tracking-[0.01em] text-muted-foreground">
          <span>Mermaid</span>
          {streaming ? <span className="font-normal text-muted-foreground">生成中</span> : null}
        </span>
        <div className="code-header-actions">
          {!streaming && !renderError ? (
            <div
              className="markdown-segmented inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-accent p-0.5"
              role="group"
              aria-label="图表视图切换"
            >
              <button
                type="button"
                className={segmentedButtonClass}
                aria-pressed={view === 'diagram'}
                data-active={view === 'diagram' || undefined}
                onClick={() => setView('diagram')}
              >
                <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
                <span>图表</span>
              </button>
              <button
                type="button"
                className={segmentedButtonClass}
                aria-pressed={view === 'source'}
                data-active={view === 'source' || undefined}
                onClick={() => setView('source')}
              >
                <Code2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>源码</span>
              </button>
            </div>
          ) : null}
          <CopyButton text={code} subject="代码" />
          <MarkdownActionMenu
            label="下载图表"
            title="下载图表"
            icon={<Download aria-hidden="true" />}
            items={downloadItems}
            disabled={!trimmed}
          />
          {readySvg ? (
            <button
              type="button"
              className={iconButtonVariants({ size: 'xs' })}
              aria-label="全屏查看图表"
              title="全屏查看"
              onClick={() => setFullscreen(true)}
            >
              <Maximize2 aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {exportError ? (
        <p
          className="border-b border-border bg-destructive-soft px-3 py-1.5 text-xs text-destructive-text"
          role="alert"
        >
          {exportError}
        </p>
      ) : null}

      {renderError ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-b-warning-border border-s-[2.5px] border-s-warning bg-warning-soft px-3 py-2 text-xs text-muted-foreground"
          role="status"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>该 Mermaid 图表暂无法预览，已保留源码。</span>
          </span>
          <button
            type="button"
            className="inline-flex min-h-[26px] shrink-0 items-center gap-1 rounded-sm px-2 text-xs text-foreground transition-colors duration-100 hover:bg-accent"
            onClick={() => setRetryTick((value) => value + 1)}
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>重试</span>
          </button>
        </div>
      ) : null}

      {showDiagram ? (
        <div
          className="mermaid-viewport thin-scroll flex min-h-[140px] max-w-full items-center overflow-x-auto px-4 py-5"
          role="region"
          aria-label="Mermaid 图表预览"
          tabIndex={0}
        >
          {imageSrc ? (
            <img
              className="mermaid-image mx-auto block h-auto max-w-full"
              src={imageSrc}
              alt="Mermaid 图表"
            />
          ) : (
            <div
              className="mx-auto inline-flex items-center gap-2 text-xs text-muted-foreground"
              role="status"
            >
              <span
                className="size-2 rounded-full bg-primary-text motion-safe:animate-pulse"
                aria-hidden="true"
              />
              <span>正在渲染图表…</span>
            </div>
          )}
        </div>
      ) : (
        <pre tabIndex={0}>
          <code className="language-mermaid">{code}</code>
        </pre>
      )}

      {fullscreen && imageSrc ? (
        <MarkdownFullscreenDialog
          title="Mermaid 图表"
          actions={
            <>
              <CopyButton size="sm" text={code} subject="代码" />
              <MarkdownActionMenu
                label="下载图表"
                title="下载图表"
                size="sm"
                icon={<Download aria-hidden="true" />}
                items={downloadItems}
              />
            </>
          }
          onClose={() => setFullscreen(false)}
        >
          <div className="flex min-h-[240px] items-center p-2">
            <img className="mx-auto block h-auto max-w-full" src={imageSrc} alt="Mermaid 图表" />
          </div>
        </MarkdownFullscreenDialog>
      ) : null}
    </div>
  )
}
