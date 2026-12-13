import { pathBaseName } from '@/lib'

export interface WorkbenchQuoteRef {
  id: string
  kind: 'file' | 'diff' | 'output'
  path: string
  startLine?: number | undefined
  endLine?: number | undefined
  language?: string | undefined
  snippet?: string | undefined
  label: string
}

const MAX_SNIPPET_CHARS = 1800

function trimSnippet(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const cleaned = raw.trimEnd()
  if (!cleaned) return undefined
  if (cleaned.length <= MAX_SNIPPET_CHARS) return cleaned
  return `${cleaned.slice(0, MAX_SNIPPET_CHARS)}\n…（片段已截断）`
}

export function formatQuoteLocation(path: string, startLine?: number, endLine?: number): string {
  const base = pathBaseName(path)
  if (!startLine) return base
  if (!endLine || endLine === startLine) return `${base}:${startLine}`
  return `${base}:L${startLine}-L${endLine}`
}

export function createWorkbenchQuoteRef(input: {
  kind: WorkbenchQuoteRef['kind']
  path: string
  startLine?: number | undefined
  endLine?: number | undefined
  language?: string | undefined
  snippet?: string | undefined
  label?: string | undefined
}): WorkbenchQuoteRef {
  const startLine = input.startLine && input.startLine > 0 ? input.startLine : undefined
  const endLine =
    startLine && input.endLine && input.endLine >= startLine ? input.endLine : startLine
  const id = `${input.kind}:${input.path}:${startLine ?? 0}:${endLine ?? 0}`
  const snippet = trimSnippet(input.snippet)
  return {
    id,
    kind: input.kind,
    path: input.path,
    ...(startLine ? { startLine } : {}),
    ...(endLine ? { endLine } : {}),
    ...(input.language ? { language: input.language } : {}),
    ...(snippet ? { snippet } : {}),
    label: input.label ?? formatQuoteLocation(input.path, startLine, endLine),
  }
}

export function formatWorkbenchQuotesPrefix(quotes: readonly WorkbenchQuoteRef[]): string {
  if (!quotes.length) return ''
  const sections = quotes.map((quote) => {
    const loc =
      quote.startLine && quote.endLine && quote.endLine !== quote.startLine
        ? `${quote.path}#L${quote.startLine}-L${quote.endLine}`
        : quote.startLine
          ? `${quote.path}#L${quote.startLine}`
          : quote.path
    const prefix =
      quote.kind === 'diff'
        ? `[引用变更] ${loc}`
        : quote.kind === 'output'
          ? `[引用输出] ${quote.label}`
          : `[引用文件] ${loc}`
    if (!quote.snippet) return prefix
    const lang = quote.kind === 'diff' ? 'diff' : (quote.language ?? '')
    return `${prefix}\n\`\`\`${lang}\n${quote.snippet}\n\`\`\``
  })
  return sections.join('\n\n')
}

export function composeMessageWithWorkbenchQuotes(
  quotes: readonly WorkbenchQuoteRef[],
  message: string,
): string {
  const prefix = formatWorkbenchQuotesPrefix(quotes)
  const trimmed = message.trim()
  if (!prefix) return trimmed
  if (!trimmed) return prefix
  return `${prefix}\n\n${trimmed}`
}
