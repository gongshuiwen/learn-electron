import { generateUnifiedPatch } from '@earendil-works/pi-coding-agent'
import { RESULT_BYTES } from './guard.ts'

/**
 * The single point in workspace/ that reuses Pi's unified patch formatter.
 * Replace this helper if workspace tools are later decoupled from Pi SDK.
 */
export function createUnifiedPatch(
  path: string,
  before: string,
  after: string,
  mode: 'edit' | 'create' | 'delete' = 'edit',
): string {
  const diff = generateUnifiedPatch(path, before, after)
  if (mode === 'create') return diff.replace(/^--- [^\n]+/, '--- /dev/null')
  if (mode === 'delete') return diff.replace(/^\+\+\+ [^\n]+/m, '+++ /dev/null')
  return diff
}

function sliceUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= maxBytes) return text
  return new TextDecoder().decode(bytes.subarray(0, maxBytes), { stream: true })
}

export function formatBoundedPatch(
  path: string,
  before: string,
  after: string,
  mode: 'edit' | 'create' | 'delete' = 'edit',
): { diff: string; truncated: boolean } {
  const full = createUnifiedPatch(path, before, after, mode)
  const totalBytes = Buffer.byteLength(full, 'utf8')
  if (totalBytes <= RESULT_BYTES) return { diff: full, truncated: false }

  const lines = full.split('\n')
  const sizeKb = (totalBytes / 1024).toFixed(1)
  const footer = `\n... [补丁预览已截断：完整约 ${sizeKb} KiB，共 ${lines.length} 行]`
  const budget = RESULT_BYTES - Buffer.byteLength(footer, 'utf8')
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
      const partial = sliceUtf8(line, remaining)
      if (partial) kept.push(partial)
    }
    break
  }

  return { diff: kept.join('\n') + footer, truncated: true }
}
