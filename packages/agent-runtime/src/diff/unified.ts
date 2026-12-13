export const DEFAULT_MAX_PATCH_BYTES = 16 * 1024
const MAX_LCS_CELLS = 400_000
const DIFF_CONTEXT_LINES = 3

export type UnifiedPatchMode = 'edit' | 'create' | 'delete'

export interface UnifiedPatchOptions {
  mode?: UnifiedPatchMode
  /** Prefix headers with git-style `a/` and `b/` when true. */
  gitPrefixes?: boolean
}

type DiffOp = { kind: ' ' | '-' | '+'; text: string }

function splitLinesPreservingNewlineMeta(text: string): { lines: string[]; noNewline: boolean } {
  if (!text) return { lines: [], noNewline: false }
  if (text.endsWith('\n')) return { lines: text.slice(0, -1).split('\n'), noNewline: false }
  return { lines: text.split('\n'), noNewline: true }
}

function computeLineOps(oldLines: readonly string[], newLines: readonly string[]): DiffOp[] {
  let prefix = 0
  const maxPrefix = Math.min(oldLines.length, newLines.length)
  while (prefix < maxPrefix && oldLines[prefix] === newLines[prefix]) prefix++

  let suffix = 0
  const maxSuffix = Math.min(oldLines.length - prefix, newLines.length - prefix)
  while (
    suffix < maxSuffix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++
  }

  const a = oldLines.slice(prefix, oldLines.length - suffix)
  const b = newLines.slice(prefix, newLines.length - suffix)
  const ops: DiffOp[] = []
  for (let i = 0; i < prefix; i++) ops.push({ kind: ' ', text: oldLines[i]! })

  if (a.length === 0) {
    for (const line of b) ops.push({ kind: '+', text: line })
  } else if (b.length === 0) {
    for (const line of a) ops.push({ kind: '-', text: line })
  } else if (a.length * b.length > MAX_LCS_CELLS) {
    for (const line of a) ops.push({ kind: '-', text: line })
    for (const line of b) ops.push({ kind: '+', text: line })
  } else {
    const rows = a.length + 1
    const cols = b.length + 1
    const dp = new Uint32Array(rows * cols)
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        dp[i * cols + j] =
          a[i] === b[j]
            ? dp[(i + 1) * cols + (j + 1)]! + 1
            : Math.max(dp[(i + 1) * cols + j]!, dp[i * cols + (j + 1)]!)
      }
    }
    let i = 0
    let j = 0
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        ops.push({ kind: ' ', text: a[i]! })
        i++
        j++
      } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + (j + 1)]!) {
        ops.push({ kind: '-', text: a[i]! })
        i++
      } else {
        ops.push({ kind: '+', text: b[j]! })
        j++
      }
    }
    while (i < a.length) ops.push({ kind: '-', text: a[i++]! })
    while (j < b.length) ops.push({ kind: '+', text: b[j++]! })
  }

  for (let i = oldLines.length - suffix; i < oldLines.length; i++) {
    ops.push({ kind: ' ', text: oldLines[i]! })
  }
  return ops
}

export function createUnifiedPatch(
  path: string,
  before: string,
  after: string,
  modeOrOptions: UnifiedPatchMode | UnifiedPatchOptions = 'edit',
): string {
  const mode = typeof modeOrOptions === 'string' ? modeOrOptions : (modeOrOptions.mode ?? 'edit')
  const gitPrefixes = typeof modeOrOptions === 'string' ? false : Boolean(modeOrOptions.gitPrefixes)
  const oldLabel = gitPrefixes ? `a/${path}` : path
  const newLabel = gitPrefixes ? `b/${path}` : path
  const header =
    mode === 'create'
      ? `--- /dev/null\n+++ ${newLabel}`
      : mode === 'delete'
        ? `--- ${oldLabel}\n+++ /dev/null`
        : `--- ${oldLabel}\n+++ ${newLabel}`

  if (mode === 'create') {
    const next = splitLinesPreservingNewlineMeta(after)
    if (!next.lines.length) return `${header}\n`
    const body = next.lines.map((line) => `+${line}`)
    if (next.noNewline) body.push('\\ No newline at end of file')
    return `${header}\n@@ -0,0 +1,${next.lines.length} @@\n${body.join('\n')}\n`
  }

  if (mode === 'delete') {
    const prev = splitLinesPreservingNewlineMeta(before)
    if (!prev.lines.length) return `${header}\n`
    const body = prev.lines.map((line) => `-${line}`)
    if (prev.noNewline) body.push('\\ No newline at end of file')
    return `${header}\n@@ -1,${prev.lines.length} +0,0 @@\n${body.join('\n')}\n`
  }

  if (before === after) return ''

  const prev = splitLinesPreservingNewlineMeta(before)
  const next = splitLinesPreservingNewlineMeta(after)
  const ops = computeLineOps(prev.lines, next.lines)

  // Surface a trailing-newline-only difference on the final line as a standard hunk.
  if (
    prev.lines.length > 0 &&
    next.lines.length > 0 &&
    prev.noNewline !== next.noNewline &&
    ops.at(-1)?.kind === ' '
  ) {
    const last = ops.pop()!
    ops.push({ kind: '-', text: last.text }, { kind: '+', text: last.text })
  }

  const changedIndices: number[] = []
  for (let i = 0; i < ops.length; i++) {
    if (ops[i]!.kind !== ' ') changedIndices.push(i)
  }
  if (!changedIndices.length) return ''

  const hunks: string[] = [header]
  let groupStart = 0
  while (groupStart < changedIndices.length) {
    let groupEnd = groupStart
    while (
      groupEnd + 1 < changedIndices.length &&
      changedIndices[groupEnd + 1]! - changedIndices[groupEnd]! <= DIFF_CONTEXT_LINES * 2 + 1
    ) {
      groupEnd++
    }
    const startIdx = Math.max(0, changedIndices[groupStart]! - DIFF_CONTEXT_LINES)
    const endIdx = Math.min(ops.length - 1, changedIndices[groupEnd]! + DIFF_CONTEXT_LINES)
    let oldLine = 1
    let newLine = 1
    for (let i = 0; i < startIdx; i++) {
      if (ops[i]!.kind !== '+') oldLine++
      if (ops[i]!.kind !== '-') newLine++
    }
    let oldCursor = oldLine - 1
    let newCursor = newLine - 1
    let oldCount = 0
    let newCount = 0
    const lines: string[] = []
    for (let i = startIdx; i <= endIdx; i++) {
      const op = ops[i]!
      if (op.kind !== '+') {
        oldCount++
        oldCursor++
      }
      if (op.kind !== '-') {
        newCount++
        newCursor++
      }
      lines.push(`${op.kind}${op.text}`)
      const isLastOld = op.kind !== '+' && oldCursor === prev.lines.length
      const isLastNew = op.kind !== '-' && newCursor === next.lines.length
      if (
        (op.kind === '-' && isLastOld && prev.noNewline) ||
        (op.kind === '+' && isLastNew && next.noNewline) ||
        (op.kind === ' ' && isLastOld && isLastNew && prev.noNewline && next.noNewline)
      ) {
        lines.push('\\ No newline at end of file')
      }
    }
    const oldStart = oldCount === 0 ? Math.max(0, oldLine - 1) : oldLine
    const newStart = newCount === 0 ? Math.max(0, newLine - 1) : newLine
    hunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n${lines.join('\n')}`)
    groupStart = groupEnd + 1
  }
  return `${hunks.join('\n')}\n`
}

export function sliceUtf8Bytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= maxBytes) return text
  return new TextDecoder().decode(bytes.subarray(0, maxBytes), { stream: true })
}

export function boundPatchText(
  fullPatch: string,
  maxBytes = DEFAULT_MAX_PATCH_BYTES,
): { diff: string; truncated: boolean } {
  const totalBytes = Buffer.byteLength(fullPatch, 'utf8')
  if (totalBytes <= maxBytes) return { diff: fullPatch, truncated: false }

  const lines = fullPatch.split('\n')
  const sizeKb = (totalBytes / 1024).toFixed(1)
  const footer = `\n... [补丁预览已截断：完整约 ${sizeKb} KiB，共 ${lines.length} 行]`
  const budget = maxBytes - Buffer.byteLength(footer, 'utf8')
  const kept: string[] = []
  let used = 0

  for (const line of lines) {
    const separator = kept.length ? '\n' : ''
    const chunk = separator + line
    const chunkBytes = Buffer.byteLength(chunk, 'utf8')
    if (used + chunkBytes <= budget) {
      kept.push(line)
      used += chunkBytes
      continue
    }
    const remaining = budget - used - (kept.length ? 1 : 0)
    if (remaining > 0) {
      const partial = sliceUtf8Bytes(line, remaining)
      if (partial) kept.push(partial)
    }
    break
  }

  return { diff: kept.join('\n') + footer, truncated: true }
}

export function formatBoundedPatch(
  path: string,
  before: string,
  after: string,
  modeOrOptions: UnifiedPatchMode | UnifiedPatchOptions = 'edit',
  maxBytes = DEFAULT_MAX_PATCH_BYTES,
): { diff: string; truncated: boolean } {
  const full = createUnifiedPatch(path, before, after, modeOrOptions)
  return boundPatchText(full, maxBytes)
}
