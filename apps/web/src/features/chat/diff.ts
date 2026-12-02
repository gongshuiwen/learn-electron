export type DiffRow = {
  number?: number
  oldNumber?: number
  marker: ' ' | '−' | '+' | '@@'
  text: string
}

export type DiffStats = {
  added: number
  removed: number
}

export type SplitDiffCell = {
  number?: number
  marker: ' ' | '−' | '+'
  text: string
}

export type SplitDiffRow =
  | { kind: 'hunk'; text: string }
  | { kind: 'line'; left?: SplitDiffCell; right?: SplitDiffCell }

export function parseUnifiedDiff(diff: string): DiffRow[] {
  const lines = diff.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')
  const rows: DiffRow[] = []
  let oldLine = 0
  let newLine = 0
  let inHunk = false
  let hunkCount = 0

  for (const line of lines) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
      if (hunkCount > 0) rows.push({ marker: '@@', text: line })
      hunkCount++
      inHunk = true
      continue
    }
    if (!inHunk && (line.startsWith('--- ') || line.startsWith('+++ '))) continue
    if (line === '\\ No newline at end of file') continue

    if (line.startsWith('-')) {
      rows.push({
        ...(inHunk ? { number: oldLine++ } : {}),
        marker: '−',
        text: line.slice(1),
      })
    } else if (line.startsWith('+')) {
      rows.push({
        ...(inHunk ? { number: newLine++ } : {}),
        marker: '+',
        text: line.slice(1),
      })
    } else if (line.startsWith(' ')) {
      const prevLine = oldLine
      const number = newLine || oldLine
      if (inHunk) {
        oldLine++
        newLine++
      }
      rows.push({
        ...(inHunk ? { number, oldNumber: prevLine } : {}),
        marker: ' ',
        text: line.slice(1),
      })
    } else {
      rows.push({ marker: ' ', text: line })
    }
  }
  return rows.length ? rows : lines.map((text) => ({ marker: ' ', text }))
}

export function computeDiffStats(diff: string): DiffStats {
  let added = 0
  let removed = 0
  for (const row of parseUnifiedDiff(diff)) {
    if (row.marker === '+') added++
    else if (row.marker === '−') removed++
  }
  return { added, removed }
}

export function buildSplitDiffRows(rows: readonly DiffRow[]): SplitDiffRow[] {
  const result: SplitDiffRow[] = []
  let index = 0
  while (index < rows.length) {
    const row = rows[index]!
    if (row.marker === '@@') {
      result.push({ kind: 'hunk', text: row.text })
      index++
      continue
    }
    if (row.marker === ' ') {
      const leftNumber = row.oldNumber ?? row.number
      const left: SplitDiffCell = {
        ...(leftNumber !== undefined ? { number: leftNumber } : {}),
        marker: ' ',
        text: row.text,
      }
      const right: SplitDiffCell = {
        ...(row.number !== undefined ? { number: row.number } : {}),
        marker: ' ',
        text: row.text,
      }
      result.push({ kind: 'line', left, right })
      index++
      continue
    }
    const removed: SplitDiffCell[] = []
    const added: SplitDiffCell[] = []
    while (index < rows.length && rows[index]!.marker === '−') {
      const current = rows[index]!
      removed.push({
        ...(current.number !== undefined ? { number: current.number } : {}),
        marker: '−',
        text: current.text,
      })
      index++
    }
    while (index < rows.length && rows[index]!.marker === '+') {
      const current = rows[index]!
      added.push({
        ...(current.number !== undefined ? { number: current.number } : {}),
        marker: '+',
        text: current.text,
      })
      index++
    }
    const pairs = Math.max(removed.length, added.length)
    for (let offset = 0; offset < pairs; offset++) {
      const left = removed[offset]
      const right = added[offset]
      result.push({
        kind: 'line',
        ...(left ? { left } : {}),
        ...(right ? { right } : {}),
      })
    }
  }
  return result
}
