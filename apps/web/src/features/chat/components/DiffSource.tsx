import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib'
import { highlightCode } from '../code-highlight'
import { buildSplitDiffRows, type DiffHunk, type DiffRow } from '../diff'
import { textChanges, type TextPart } from '../diff-text'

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
}: {
  block: DiffHunk
  defer: boolean
  path: string
  split: boolean
  wrap: boolean
  pureAdd?: boolean
  pureRemove?: boolean
  hideContext?: boolean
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
      partsByRow.set(left, parts)
      partsByRow.set(right, parts)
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
  const visibleRows =
    split && effectiveHideContext ? rows.filter((row) => row.left?.marker !== ' ') : rows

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
          {visibleRows.map((row, i) => cell(row[side], i, side))}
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
        visibleRows.map(({ left, right }, i) => (
          <div className="project-diff-split-row" key={i}>
            {cell(left, 'old', 'left')}
            {cell(right, 'new')}
          </div>
        ))
      ) : (
        block.rows.map((row, i) =>
          effectiveHideContext && row.marker === ' ' ? null : cell(row, i),
        )
      )}
    </div>
  )
})
