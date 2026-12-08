import remend from 'remend'

type FenceState = { char: '`' | '~'; length: number }

const referenceDefinitionPattern = /^\s{0,3}\[[^\]\n]+\]:/m
const fenceOpenPattern = /^\s{0,3}(`{3,}|~{3,})(.*)$/u
const fenceClosePattern = /^\s{0,3}(`{3,}|~{3,})\s*$/u
const listStartPattern = /^\s{0,3}(?:[-*+]|\d{1,9}[.)])\s+/u
const indentedPattern = /^(?: {2,}|\t)/u

function matchFenceOpen(line: string): FenceState | null {
  const match = fenceOpenPattern.exec(line)
  if (!match) return null
  const marker = match[1]!
  const rest = match[2] ?? ''
  if (marker[0] === '`' && rest.includes('`')) return null
  return { char: marker[0] as '`' | '~', length: marker.length }
}

function isFenceClose(line: string, fence: FenceState): boolean {
  const match = fenceClosePattern.exec(line)
  return Boolean(match && match[1]![0] === fence.char && match[1]!.length >= fence.length)
}

function isWordOrSpace(char: string | undefined, kind: 'word' | 'space'): boolean {
  if (kind === 'space') return char === undefined || /\s/u.test(char)
  return char !== undefined && /[A-Za-z0-9]/u.test(char)
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0
  for (let pos = index - 1; pos >= 0 && text[pos] === '\\'; pos--) slashes++
  return slashes % 2 === 1
}

/**
 * 在单行普通文本中按 Pandoc 规则过滤易与货币/环境变量混淆的单 `$`：
 * 合法 `$expr$` 须满足开 `$` 左非 ASCII 字母数字、右非空白，闭 `$` 左非空白、右非 ASCII 字母数字。
 */
function guardAmbiguousSingleDollars(line: string): string {
  if (!line.includes('$')) return line
  let output = ''
  let index = 0

  while (index < line.length) {
    if (line[index] === '\\' && index + 1 < line.length) {
      output += line.slice(index, index + 2)
      index += 2
      continue
    }
    if (line[index] === '$' && line[index + 1] === '$') {
      let end = index + 2
      while (end < line.length && line[end] === '$') end++
      output += line.slice(index, end)
      index = end
      continue
    }
    if (line[index] !== '$') {
      output += line[index++]
      continue
    }

    const validOpen =
      !isWordOrSpace(index > 0 ? line[index - 1] : undefined, 'word') &&
      !isWordOrSpace(line[index + 1], 'space') &&
      line[index + 1] !== '$'

    let closeIndex = -1
    if (validOpen) {
      for (let cursor = index + 1; cursor < line.length; cursor++) {
        if (line[cursor] === '\\') {
          cursor++
          continue
        }
        if (line[cursor] !== '$') continue
        if (
          line[cursor + 1] !== '$' &&
          !isWordOrSpace(line[cursor - 1], 'space') &&
          !isWordOrSpace(line[cursor + 1], 'word')
        ) {
          closeIndex = cursor
        }
        break
      }
    }

    if (closeIndex !== -1) {
      output += line.slice(index, closeIndex + 1)
      index = closeIndex + 1
    } else {
      output += '\\$'
      index++
    }
  }

  return output
}

function transformProseMath(segment: string): string {
  if (!segment.includes('$') && !segment.includes('\\(') && !segment.includes('\\[')) return segment

  const normalized = segment
    .replace(/(^|[^\\])\\\[([\s\S]*?)\\\]/gu, (_m, prefix: string, body: string) =>
      body.trim() ? `${prefix}\n$$\n${body.trim()}\n$$\n` : `${prefix}\\[\\]`,
    )
    .replace(/(^|[^\\])\\\(([^\n]+?)\\\)/gu, (_m, prefix: string, body: string) =>
      body.trim() ? `${prefix}$${body.trim()}$` : `${prefix}\\(\\)`,
    )

  const lines = normalized.split('\n')
  let inBlockMath = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (trimmed === '$$') {
      inBlockMath = !inBlockMath
      continue
    }
    if (inBlockMath || (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4)) {
      continue
    }
    let doubleCount = 0
    for (let pos = 0; pos < line.length - 1; pos++) {
      if (line[pos] === '$' && line[pos + 1] === '$' && !isEscaped(line, pos)) {
        doubleCount++
        pos++
      }
    }
    if (doubleCount % 2 === 1) {
      inBlockMath = true
      continue
    }
    lines[i] = guardAmbiguousSingleDollars(line)
  }
  return lines.join('\n')
}

function transformInlineSpans(chunk: string): string {
  let out = ''
  let cursor = 0
  let textStart = 0

  while (cursor < chunk.length) {
    if (chunk[cursor] !== '`') {
      cursor++
      continue
    }
    let tickEnd = cursor
    while (tickEnd < chunk.length && chunk[tickEnd] === '`') tickEnd++
    const ticks = chunk.slice(cursor, tickEnd)
    const closing = chunk.indexOf(ticks, tickEnd)
    if (closing === -1) {
      cursor = tickEnd
      continue
    }
    if (cursor > textStart) out += transformProseMath(chunk.slice(textStart, cursor))
    out += chunk.slice(cursor, closing + ticks.length)
    cursor = closing + ticks.length
    textStart = cursor
  }

  return textStart < chunk.length ? out + transformProseMath(chunk.slice(textStart)) : out
}

/** 仅对非围栏代码块、非行内代码的文本区域规范化 LaTeX 定界符与单 `$` 防护 */
export function normalizeMathDelimiters(markdown: string): string {
  if (!markdown.includes('$') && !markdown.includes('\\(') && !markdown.includes('\\[')) {
    return markdown
  }

  const result: string[] = []
  let proseBuffer: string[] = []
  let fence: FenceState | null = null

  const flushProse = () => {
    if (!proseBuffer.length) return
    result.push(transformInlineSpans(proseBuffer.join('\n')))
    proseBuffer = []
  }

  for (const line of markdown.split('\n')) {
    if (!fence) {
      const opened = matchFenceOpen(line)
      if (opened) {
        flushProse()
        fence = opened
        result.push(line)
        continue
      }
      proseBuffer.push(line)
      continue
    }
    result.push(line)
    if (isFenceClose(line, fence)) fence = null
  }

  flushProse()
  return result.join('\n')
}

export function prepareMarkdownContent(content: string, streaming: boolean): string {
  const healed = streaming
    ? remend(content, { linkMode: 'text-only', inlineKatex: false, singleTilde: true })
    : content
  return normalizeMathDelimiters(healed)
}

/** 将 Markdown 拆分为顶层独立块以支持流式期间前置块的 `React.memo` 缓存 */
export function splitMarkdownBlocks(markdown: string): string[] {
  if (!markdown) return []
  if (referenceDefinitionPattern.test(markdown)) return [markdown]

  const lines = markdown.split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let fence: FenceState | null = null
  let inBlockMath = false
  let inList = false

  const flush = () => {
    const joined = current.join('\n').trim()
    if (joined) blocks.push(joined)
    current = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()

    if (fence) {
      current.push(line)
      if (isFenceClose(line, fence)) fence = null
      continue
    }

    if (!inBlockMath) {
      const opened = matchFenceOpen(line)
      if (opened) {
        fence = opened
        if (!indentedPattern.test(line)) inList = false
        current.push(line)
        continue
      }
    }

    if (trimmed === '$$') {
      inBlockMath = !inBlockMath
      inList = false
      current.push(line)
      continue
    }
    if (inBlockMath) {
      current.push(line)
      continue
    }

    if (trimmed === '') {
      let nextIndex = i + 1
      while (nextIndex < lines.length && lines[nextIndex]!.trim() === '') nextIndex++
      const nextLine = lines[nextIndex]
      if (
        inList &&
        nextLine !== undefined &&
        (listStartPattern.test(nextLine) || indentedPattern.test(nextLine))
      ) {
        current.push(line)
        continue
      }
      if (current.length) {
        flush()
        inList = false
      }
      continue
    }

    if (listStartPattern.test(line)) inList = true
    else if (!indentedPattern.test(line) && current.length === 0) inList = false

    current.push(line)
  }

  flush()
  return blocks.length ? blocks : [markdown]
}
