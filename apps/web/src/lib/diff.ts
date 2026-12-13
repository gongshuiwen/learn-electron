import { alignTextLines } from './diff-text'

export type DiffRow = {
  number?: number
  oldNumber?: number
  marker: ' ' | '−' | '+'
  text: string
}

export type DiffStats = {
  added: number
  removed: number
}

export type SplitDiffRow = { left?: DiffRow; right?: DiffRow }

export interface DiffHunk {
  header: string
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  rows: DiffRow[]
  stats: DiffStats
  complete: boolean
  noNewline: boolean
}

export interface DiffAnalysis {
  blocks: Array<{ block: DiffHunk; title: string }>
  pureAdd: boolean
  pureRemove: boolean
  singleSide: boolean
}

const codeSymbolPattern =
  /\b(?:function|def|class|interface|type|enum|fn|func)\s+([\w$]+)|\b(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\(|memo\(|forwardRef\()|^\s*(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*([a-zA-Z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{=]+)?\{/m

const reservedControlWords = new Set(['if', 'for', 'while', 'switch', 'catch', 'with'])

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown|mdx)$/i.test(path)
}

export function parseDiffHunks(diff: string, truncated = false): DiffHunk[] {
  if (!diff) return []
  const lines = diff.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')
  const hunks: DiffHunk[] = []
  let block: DiffHunk | undefined
  let oldLine = 0
  let newLine = 0
  function finish() {
    if (block) {
      block.complete &&=
        oldLine === block.oldStart + block.oldCount &&
        newLine === block.newStart + block.newCount &&
        block.stats.added + block.stats.removed > 0
    }
  }
  // 运行时只保留 UTF-8 字节预算内的内容。说明尾注不属于文件。
  if (truncated && lines.at(-1)?.startsWith('... [补丁预览已截断')) lines.pop()
  if (lines.length === 2 && lines[0]?.startsWith('--- ') && lines[1]?.startsWith('+++ ')) {
    return [
      {
        header: lines.join('\n'),
        oldStart: 0,
        oldCount: 0,
        newStart: 0,
        newCount: 0,
        rows: [],
        stats: { added: 0, removed: 0 },
        noNewline: false,
        complete:
          !truncated &&
          (lines[0].trimEnd() === '--- /dev/null' || lines[1].trimEnd() === '+++ /dev/null'),
      },
    ]
  }
  for (const line of lines) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (header || !block) {
      if (!header && (line.startsWith('--- ') || line.startsWith('+++ '))) continue
      finish()
      oldLine = Number(header?.[1] ?? 0)
      newLine = Number(header?.[3] ?? 0)
      block = {
        header: header ? line : '',
        oldStart: oldLine,
        oldCount: Number(header?.[2] ?? 1),
        newStart: newLine,
        newCount: Number(header?.[4] ?? 1),
        rows: [],
        stats: { added: 0, removed: 0 },
        complete: Boolean(header) && !truncated,
        noNewline: false,
      }
      hunks.push(block)
      if (header) continue
    }
    if (line === '\\ No newline at end of file') {
      block.noNewline = true
    } else if (line.startsWith('-')) {
      block.rows.push({ marker: '−', number: oldLine++, text: line.slice(1) })
      block.stats.removed++
    } else if (line.startsWith('+')) {
      block.rows.push({ marker: '+', number: newLine++, text: line.slice(1) })
      block.stats.added++
    } else if (line.startsWith(' ')) {
      block.rows.push({ marker: ' ', oldNumber: oldLine++, number: newLine++, text: line.slice(1) })
    } else {
      block.complete = false
      block.rows.push({ marker: ' ', text: line })
    }
  }
  finish()
  return hunks
}

export function computeDiffStats(diff: string): DiffStats {
  const stats = { added: 0, removed: 0 }
  const lines = diff.split('\n')
  const first = lines[0]?.startsWith('--- ') && lines[1]?.startsWith('+++ ') ? 2 : 0
  for (let i = first; i < lines.length; i++) {
    const line = lines[i]!
    if (line.startsWith('+')) stats.added++
    if (line.startsWith('-')) stats.removed++
  }
  return stats
}

function extractCodeSymbol(text: string): string | undefined {
  const match = codeSymbolPattern.exec(text)
  if (!match) return undefined
  const candidate = match.slice(1).find(Boolean)
  if (!candidate || reservedControlWords.has(candidate)) return undefined
  return candidate
}

export function hunkTitle(hunk: DiffHunk, path: string, includeLine = true): string {
  const text = [
    hunk.header.split('@@')[2]?.trim() ?? '',
    ...hunk.rows.filter((row) => row.marker !== '−').map((row) => row.text),
    ...hunk.rows.filter((row) => row.marker === '−').map((row) => row.text),
  ].join('\n')
  const title = isMarkdownPath(path) ? /^#{1,6}\s+(.+)$/m.exec(text)?.[1] : extractCodeSymbol(text)
  return (
    title?.trim() ||
    path.split(/[/\\]/).at(-1) +
      (includeLine && hunk.rows.length
        ? ` · L${hunk.newCount ? hunk.newStart : hunk.oldStart}`
        : '')
  )
}

export interface DiffDocument {
  tool?: 'edit_file' | 'create_file' | 'delete_file' | 'acp_tool' | 'git_diff' | undefined
  path: string
  diff?: string | undefined
  diffTruncated?: boolean | undefined
  pending?: boolean | undefined
}

export function analyzeDiff(file: DiffDocument): DiffAnalysis {
  const blocks = parseDiffHunks(file.diff ?? '', file.diffTruncated).map((block) => ({
    block,
    title: hunkTitle(block, file.path, false),
  }))
  const isCreate =
    file.tool === 'create_file' ||
    ((file.tool === 'acp_tool' || file.tool === 'git_diff' || !file.tool) &&
      /^---\s+\/dev\/null(?:\r?$)/m.test(file.diff ?? ''))
  const isDelete =
    file.tool === 'delete_file' ||
    ((file.tool === 'acp_tool' || file.tool === 'git_diff' || !file.tool) &&
      /^\+\+\+\s+\/dev\/null(?:\r?$)/m.test(file.diff ?? ''))
  const pureAdd = isCreate && blocks.every(({ block }) => block.stats.removed === 0)
  const pureRemove = isDelete && blocks.every(({ block }) => block.stats.added === 0)
  return { blocks, pureAdd, pureRemove, singleSide: pureAdd || pureRemove }
}

export function buildSplitDiffRows(rows: readonly DiffRow[]): SplitDiffRow[] {
  const result: SplitDiffRow[] = []
  let index = 0
  while (index < rows.length) {
    const row = rows[index]!
    if (row.marker === ' ') {
      const { oldNumber, ...right } = row
      result.push({
        left: oldNumber === undefined ? right : { ...right, number: oldNumber },
        right,
      })
      index++
      continue
    }
    const removed: DiffRow[] = []
    const added: DiffRow[] = []
    while (rows[index]?.marker === '−') removed.push(rows[index++]!)
    while (rows[index]?.marker === '+') added.push(rows[index++]!)
    result.push(...alignTextLines(removed, added))
  }
  return result
}
