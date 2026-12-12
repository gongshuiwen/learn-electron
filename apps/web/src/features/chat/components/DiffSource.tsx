import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib'
import { highlightCode } from '../code-highlight'
import { buildSplitDiffRows, type DiffHunk, type DiffRow } from '../diff'
import { textChanges, type TextPart } from '../diff-text'

function hasSparseWordDiff(parts: readonly TextPart[], side: 'remove' | 'add'): boolean {
  let same = 0
  let total = 0
  let changedRuns = 0
  let inChanged = false
  for (const part of parts) {
    if (part.kind !== 'same' && part.kind !== side) continue
    const weight = part.text.replace(/\s+/g, '').length
    if (!weight) continue
    total += weight
    if (part.kind === 'same') {
      same += weight
      inChanged = false
    } else if (!inChanged) {
      changedRuns++
      inChanged = true
    }
  }
  if (!total || !same) return false
  const ratio = same / total
  // 局部微调或单处连续增删保留词级着重；整行碎片化重写回归干净的行底色与语法高亮。
  return ratio >= 0.45 || (changedRuns === 1 && ratio >= 0.25)
}

function mapWithFoldedContext<T, R>(
  items: readonly T[],
  isContext: (item: T) => boolean,
  enabled: boolean,
  renderRow: (item: T, index: number) => R,
  renderFold: (count: number, key: string) => R,
): R[] {
  if (!enabled) return items.map(renderRow)
  const output: R[] = []
  let hidden = 0
  let start = 0
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    if (isContext(item)) {
      if (!hidden) start = i
      hidden++
      continue
    }
    if (hidden) {
      output.push(renderFold(hidden, `fold-${start}`))
      hidden = 0
    }
    output.push(renderRow(item, i))
  }
  if (hidden) output.push(renderFold(hidden, `fold-${start}`))
  return output
}

function renderCode(line: DiffRow, language: string, parts: TextPart[] | undefined) {
  if (line.text.length > 2048) return line.text
  const tokens = highlightCode(line.text, language)
  const runs = parts?.filter((p) => p.kind !== (line.marker === '+' ? 'remove' : 'add'))
  let index = 0,
    offset = 0
  // 对语法标记和变化范围做一次归并，确保字符及空白逐字保留。
  return tokens.flatMap((token) => {
    const nodes = []
    let text = token.text
    while (text) {
      const run = runs?.[index]
      const size = run ? Math.min(run.text.length - offset, text.length) : text.length
      const value = text.slice(0, size)
      const changed = run && run.kind !== 'same'
      nodes.push(
        <span
          key={offset + ':' + index + ':' + nodes.length}
          className={cn(token.kind !== 'plain' && `tok-${token.kind}`, changed && 'diff-word')}
        >
          {value}
        </span>,
      )
      text = text.slice(size)
      offset += size
      if (run && offset >= run.text.length) {
        index++
        offset = 0
      }
    }
    return nodes
  })
}

export const DiffSource = memo(function DiffSource({
  block,
  defer,
  path,
  split,
  wrap,
  pureAdd = false,
  pureRemove = false,
  hideContext = false,
  onExpandContext,
}: {
  block: DiffHunk
  defer: boolean
  path: string
  split: boolean
  wrap: boolean
  pureAdd?: boolean
  pureRemove?: boolean
  hideContext?: boolean
  onExpandContext?: (() => void) | undefined
}) {
  const [ready, setReady] = useState(!defer)
  const source = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ready || !source.current) return
    // 先保留真实行高和可复制的文字，只为靠近阅读区的块生成高亮节点。
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setReady(true)
      },
      { root: source.current.closest('.project-diff'), rootMargin: '160px' },
    )
    observer.observe(source.current)
    return () => observer.disconnect()
  }, [ready])
  const synced = useRef<{ column: Element; offset: number } | null>(null)
  const language = path.split(/[./\\]/).at(-1) ?? ''
  const align = ready || split
  const rows = useMemo(() => (align ? buildSplitDiffRows(block.rows) : []), [align, block])
  const changes = useMemo(() => {
    const partsByRow = new Map<DiffRow, TextPart[]>()
    if (!ready) return partsByRow
    for (const { left, right } of rows) {
      if (left?.marker !== '−' || right?.marker !== '+') continue
      const parts = textChanges(left.text, right.text)
      if (!parts.some((part) => part.kind === 'same')) continue
      if (hasSparseWordDiff(parts, 'remove')) partsByRow.set(left, parts)
      if (hasSparseWordDiff(parts, 'add')) partsByRow.set(right, parts)
    }
    return partsByRow
  }, [ready, rows])

  const singleNumber = !split && (pureAdd || pureRemove)

  function cell(line: DiffRow | undefined, key: string | number, side?: 'left' | 'right') {
    if (!line) return <div key={key} className="min-h-lh bg-muted" aria-hidden="true" />
    return (
      <div
        className={split ? 'project-diff-split-cell' : 'project-diff-line'}
        data-change={line.marker}
        data-diff-line={
          line.number === undefined || (side === 'left' && line.marker === ' ')
            ? undefined
            : (line.marker === '−' ? 'old' : 'new') + line.number
        }
        key={key}
      >
        {singleNumber ? (
          <span className="project-diff-number" aria-hidden="true">
            {line.number}
          </span>
        ) : (
          <>
            {!split && (
              <span className="project-diff-number" aria-hidden="true">
                {line.marker === '−' ? line.number : line.oldNumber}
              </span>
            )}
            <span className="project-diff-number" aria-hidden="true">
              {!split && line.marker === '−' ? '' : line.number}
            </span>
          </>
        )}
        <span className="project-diff-marker">{line.marker}</span>
        <span className="diff-text">
          {ready ? renderCode(line, language, changes.get(line)) : line.text}
        </span>
      </div>
    )
  }

  const effectiveHideContext = hideContext && block.complete

  function renderFoldDivider(count: number, key: string, compact = false) {
    return (
      <button
        key={key}
        type="button"
        data-slot="diff-folded-context"
        onClick={onExpandContext}
        className={cn(
          'flex w-full items-center border-y border-dashed border-border bg-muted/60 px-3 text-start font-sans text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
          compact ? 'h-lh' : 'py-0.5',
        )}
      >
        ⋯ 已折叠 {count} 行上下文
      </button>
    )
  }

  // 换行时按行配对；不换行时两列等行高，整列一起移动。较短的一侧到边界后不回推另一侧。
  function column(side: 'left' | 'right') {
    return (
      <div
        className="thin-scroll min-w-0 overflow-x-auto"
        data-slot="diff-column"
        onScroll={(event) => {
          const current = event.currentTarget
          if (synced.current?.column === current && synced.current.offset === current.scrollLeft)
            return
          const other = current.nextElementSibling ?? current.previousElementSibling
          if (other) {
            other.scrollLeft = current.scrollLeft
            synced.current = { column: other, offset: other.scrollLeft }
          }
        }}
      >
        <div className="w-max min-w-full">
          {mapWithFoldedContext(
            rows,
            (row) => row.left?.marker === ' ',
            effectiveHideContext,
            (row, i) => cell(row[side], i, side),
            (count, key) =>
              side === 'left' ? (
                renderFoldDivider(count, key, true)
              ) : (
                <div
                  key={key}
                  className="h-lh border-y border-dashed border-border bg-muted/60"
                  aria-hidden="true"
                />
              ),
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={source}
      className={cn('diff-source py-1', split && 'project-diff-split')}
      data-wrap={wrap}
      data-pure-add={pureAdd || undefined}
      data-pure-remove={pureRemove || undefined}
    >
      {split && !wrap ? (
        <div className="project-diff-split-row">
          {column('left')}
          {column('right')}
        </div>
      ) : split ? (
        mapWithFoldedContext(
          rows,
          (row) => row.left?.marker === ' ',
          effectiveHideContext,
          ({ left, right }, i) => (
            <div className="project-diff-split-row" key={i}>
              {cell(left, 'old', 'left')}
              {cell(right, 'new')}
            </div>
          ),
          (count, key) => renderFoldDivider(count, key),
        )
      ) : (
        mapWithFoldedContext(
          block.rows,
          (row) => row.marker === ' ',
          effectiveHideContext,
          (row, i) => cell(row, i),
          (count, key) => renderFoldDivider(count, key),
        )
      )}
    </div>
  )
})
