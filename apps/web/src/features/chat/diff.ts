export type DiffRow = {
  number?: number
  marker: ' ' | '−' | '+' | '@@'
  text: string
}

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
      const number = newLine || oldLine
      if (inHunk) {
        oldLine++
        newLine++
      }
      rows.push({
        ...(inHunk ? { number } : {}),
        marker: ' ',
        text: line.slice(1),
      })
    } else {
      rows.push({ marker: ' ', text: line })
    }
  }
  return rows.length ? rows : lines.map((text) => ({ marker: ' ', text }))
}
