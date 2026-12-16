import { memo, useEffect, useMemo, useRef } from 'react'
import { cn, highlightCode } from '@/lib'

export interface CodeLineRange {
  start: number
  end: number
}

const CodeLineRow = memo(function CodeLineRow({
  lineNumber,
  text,
  language,
  selected,
  highlighted,
  onPickLine,
}: {
  lineNumber: number
  text: string
  language: string
  selected: boolean
  highlighted: boolean
  onPickLine?: ((line: number, shiftKey: boolean) => void) | undefined
}) {
  const tokens = useMemo(
    () => (text.length > 2048 ? null : highlightCode(text, language)),
    [text, language],
  )
  return (
    <div
      data-slot="code-viewer-line"
      data-line={lineNumber}
      data-selected={selected ? 'true' : undefined}
      data-highlighted={highlighted ? 'true' : undefined}
      className="code-viewer-line hover:bg-accent"
    >
      {onPickLine ? (
        <button
          type="button"
          className="cursor-pointer self-start pe-2.5 text-end text-xs leading-[1lh] text-muted-foreground/70 tabular-nums select-none hover:text-primary-text focus-visible:text-primary-text"
          aria-label={`选择第 ${lineNumber} 行`}
          title="点击选中行，Shift+点击选中区间"
          onClick={(event) => onPickLine(lineNumber, event.shiftKey)}
        >
          {lineNumber}
        </button>
      ) : (
        <span
          className="pe-2.5 text-end text-xs leading-[1lh] text-muted-foreground/70 tabular-nums select-none"
          aria-hidden="true"
        >
          {lineNumber}
        </span>
      )}
      <span className="code-viewer-text text-foreground">
        {tokens
          ? tokens.map((token, index) =>
              token.kind === 'plain' ? (
                token.text
              ) : (
                <span key={index} className={`tok-${token.kind}`}>
                  {token.text}
                </span>
              ),
            )
          : text}
      </span>
    </div>
  )
})

export function CodeViewer({
  content,
  language,
  wrap = false,
  selectedRange,
  highlightLine,
  onPickLine,
  label = '源码预览',
  className,
}: {
  content: string
  language: string
  wrap?: boolean | undefined
  selectedRange?: CodeLineRange | null | undefined
  highlightLine?: number | null | undefined
  onPickLine?: ((line: number, shiftKey: boolean) => void) | undefined
  label?: string | undefined
  className?: string | undefined
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const lines = useMemo(
    () => (content ? content.replace(/\r?\n$/, '').split(/\r?\n/) : []),
    [content],
  )

  useEffect(() => {
    if (!highlightLine || !containerRef.current) return
    const target = containerRef.current.querySelector<HTMLElement>(`[data-line="${highlightLine}"]`)
    target?.scrollIntoView({ block: 'center', behavior: 'auto' })
  }, [highlightLine, content])

  return (
    <div
      ref={containerRef}
      data-slot="code-viewer"
      data-wrap={wrap ? 'true' : 'false'}
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        'code-viewer thin-scroll min-h-0 flex-1 overflow-auto overscroll-contain py-2 [scrollbar-gutter:stable]',
        className,
      )}
    >
      {!lines.length ? (
        <p className="px-4 py-3 font-sans text-sm text-muted-foreground">空文件</p>
      ) : (
        lines.map((line, index) => {
          const lineNumber = index + 1
          const selected = Boolean(
            selectedRange && lineNumber >= selectedRange.start && lineNumber <= selectedRange.end,
          )
          return (
            <CodeLineRow
              key={lineNumber}
              lineNumber={lineNumber}
              text={line}
              language={language}
              selected={selected}
              highlighted={highlightLine === lineNumber}
              onPickLine={onPickLine}
            />
          )
        })
      )}
    </div>
  )
}
