import type { SessionArtifact } from './artifacts'

export interface OutputDiagnostic {
  id: string
  artifactId: string
  severity: 'error' | 'warning'
  path: string
  line: number
  column?: number | undefined
  message: string
}

const TS_DIAG_RE =
  /^([^\s(:][^(:\r\n]*?\.[a-zA-Z0-9]{1,8})\((\d+),(\d+)\):\s*(error|warning)\s*(.*)$/
const COLON_DIAG_RE = /([^\s():"'`[\]<>]+?\.[a-zA-Z0-9]{1,8}):(\d+)(?::(\d+))?(?:\s*[-:]\s*(.*))?$/

function normalizeDiagnosticPath(rawPath: string): string | null {
  const normalized = rawPath.replaceAll('\\', '/').replace(/^\.\//u, '').trim()
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:\//u.test(normalized)) return null
  if (normalized.includes('..') || normalized.startsWith('node:')) return null
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) return null
  return normalized
}

export function parseOutputDiagnostics(
  artifacts: readonly SessionArtifact[],
  limit = 60,
): OutputDiagnostic[] {
  const results: OutputDiagnostic[] = []
  const seen = new Set<string>()

  const ordered = [...artifacts]
    .filter((artifact) => artifact.presentation === 'command' && Boolean(artifact.output))
    .reverse()

  for (const artifact of ordered) {
    if (artifact.presentation !== 'command' || !artifact.output) continue
    const lines = artifact.output.split(/\r?\n/u)
    for (const rawLine of lines) {
      if (results.length >= limit) return results
      const trimmed = rawLine.trim()
      if (!trimmed) continue

      const tsMatch = TS_DIAG_RE.exec(trimmed)
      if (tsMatch) {
        const path = normalizeDiagnosticPath(tsMatch[1]!)
        const line = Number.parseInt(tsMatch[2]!, 10)
        const column = Number.parseInt(tsMatch[3]!, 10)
        if (!path || !Number.isFinite(line) || line < 1) continue
        const key = `${path}:${line}:${column}`
        if (seen.has(key)) continue
        seen.add(key)
        results.push({
          id: `${artifact.id}:${key}`,
          artifactId: artifact.id,
          severity: tsMatch[4] === 'warning' ? 'warning' : 'error',
          path,
          line,
          column: Number.isFinite(column) ? column : undefined,
          message: tsMatch[5]?.trim() || trimmed,
        })
        continue
      }

      const colonMatch = COLON_DIAG_RE.exec(trimmed)
      if (colonMatch) {
        const path = normalizeDiagnosticPath(colonMatch[1]!)
        const line = Number.parseInt(colonMatch[2]!, 10)
        const column = colonMatch[3] ? Number.parseInt(colonMatch[3], 10) : undefined
        if (!path || !Number.isFinite(line) || line < 1) continue
        const isLikelyProblem =
          artifact.status === 'failed' ||
          /\b(?:error|fail|failed|exception|warn|warning|ts\d{4}|syntaxerror|typeerror)\b/i.test(
            trimmed,
          )
        if (!isLikelyProblem) continue
        const key = `${path}:${line}:${column ?? 0}`
        if (seen.has(key)) continue
        seen.add(key)
        const severity: OutputDiagnostic['severity'] = /\bwarn(?:ing)?\b/i.test(trimmed)
          ? 'warning'
          : 'error'
        results.push({
          id: `${artifact.id}:${key}`,
          artifactId: artifact.id,
          severity,
          path,
          line,
          column: column && Number.isFinite(column) ? column : undefined,
          message: colonMatch[4]?.trim() || trimmed,
        })
      }
    }
  }

  return results
}
