import { posix } from 'node:path'
import {
  decodeWorkspaceText,
  DEFAULT_IGNORED_DIRS,
  readWorkspaceFile,
  WorkspaceError,
} from './guard.ts'

const MAX_GLOB_LENGTH = 256
const MAX_BRACE_BRANCHES = 16
const MAX_GITIGNORE_BYTES = 64 * 1024
const MAX_GITIGNORE_RULES = 500

function matchSegment(pattern: string, value: string): boolean {
  let pi = 0
  let vi = 0
  let starIndex = -1
  let matchIndex = 0
  while (vi < value.length) {
    if (pi < pattern.length && (pattern[pi] === '?' || pattern[pi] === value[vi])) {
      pi++
      vi++
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starIndex = pi++
      matchIndex = vi
    } else if (starIndex !== -1) {
      pi = starIndex + 1
      vi = ++matchIndex
    } else {
      return false
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi++
  return pi === pattern.length
}

function matchPathSegments(
  patternParts: readonly string[],
  valueParts: readonly string[],
): boolean {
  const m = patternParts.length
  const n = valueParts.length
  let dp = new Uint8Array(n + 1)
  dp[0] = 1
  for (let i = 0; i < m; i++) {
    const part = patternParts[i]!
    const next = new Uint8Array(n + 1)
    if (part === '**') {
      let seen = false
      for (let j = 0; j <= n; j++) {
        if (dp[j]) seen = true
        if (seen) next[j] = 1
      }
    } else {
      for (let j = 0; j < n; j++) {
        if (dp[j] && matchSegment(part, valueParts[j]!)) next[j + 1] = 1
      }
    }
    dp = next
  }
  return dp[n] === 1
}

function expandBraces(pattern: string): string[] {
  const open = pattern.indexOf('{')
  if (open < 0) return [pattern]
  const close = pattern.indexOf('}', open + 1)
  if (close < 0) return [pattern]
  const inner = pattern.slice(open + 1, close)
  if (inner.includes('{') || inner.includes('}')) return [pattern]
  const options = inner.split(',')
  if (options.length < 2 || options.length > MAX_BRACE_BRANCHES) return [pattern]
  const prefix = pattern.slice(0, open)
  const suffix = pattern.slice(close + 1)
  return options.map((option) => `${prefix}${option}${suffix}`)
}

function compileSingleGlob(raw: string): (relativePath: string) => boolean {
  const normalized = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .toLowerCase()
  if (!normalized) return () => false
  if (!normalized.includes('/')) {
    return (relativePath) => matchSegment(normalized, posix.basename(relativePath).toLowerCase())
  }
  const parts = normalized.split('/').filter(Boolean)
  return (relativePath) => {
    const clean = relativePath.replace(/\/+$/, '').toLowerCase()
    if (!clean) return false
    return matchPathSegments(parts, clean.split('/'))
  }
}

export function compileGlob(pattern: string): (relativePath: string) => boolean {
  const trimmed = pattern.trim()
  if (
    !trimmed ||
    trimmed.length > MAX_GLOB_LENGTH ||
    Array.from(trimmed).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  ) {
    throw new WorkspaceError('文件匹配模式无效')
  }
  const matchers = expandBraces(trimmed).map(compileSingleGlob)
  return (relativePath) => matchers.some((matcher) => matcher(relativePath))
}

interface IgnoreRule {
  negated: boolean
  dirOnly: boolean
  anchored: boolean
  parts: string[]
  raw: string
}

function parseGitignoreRule(line: string): IgnoreRule | null {
  const trimmed = line.replace(/\r$/, '').trimEnd()
  if (!trimmed || trimmed.startsWith('#')) return null
  let value = trimmed
  let negated = false
  if (value.startsWith('!')) {
    negated = true
    value = value.slice(1)
  } else if (value.startsWith('\\#') || value.startsWith('\\!')) {
    value = value.slice(1)
  }
  if (!value) return null
  let dirOnly = false
  if (value.endsWith('/')) {
    dirOnly = true
    value = value.replace(/\/+$/, '')
  }
  let anchored = false
  if (value.startsWith('/')) {
    anchored = true
    value = value.replace(/^\/+/, '')
  }
  if (!value || value.length > MAX_GLOB_LENGTH) return null
  if (value.includes('/')) anchored = true
  const lower = value.toLowerCase()
  return {
    negated,
    dirOnly,
    anchored,
    parts: lower.split('/').filter(Boolean),
    raw: lower,
  }
}

function matchesIgnoreRule(rule: IgnoreRule, relativePath: string, isDirectory: boolean): boolean {
  if (rule.dirOnly && !isDirectory) return false
  const lower = relativePath.toLowerCase()
  if (!rule.anchored) {
    return matchSegment(rule.raw, posix.basename(lower))
  }
  return matchPathSegments(rule.parts, lower.split('/'))
}

export function matchesRelative(
  matcher: (relativePath: string) => boolean,
  startPath: string,
  child: string,
): boolean {
  if (matcher(child)) return true
  if (startPath === '.') return false
  const prefix = startPath + '/'
  return child.startsWith(prefix) && matcher(child.slice(prefix.length))
}

export type IgnoreMatcher = (relativePath: string, isDirectory: boolean) => boolean

/** Loads root-level .gitignore rules best-effort for recursive exploration tools. */
export async function loadExploreIgnore(
  root: string,
  startPath: string,
  signal: AbortSignal,
): Promise<IgnoreMatcher> {
  let content: string
  try {
    const file = await readWorkspaceFile(root, '.gitignore', signal)
    if (!file || file.bytes.length > MAX_GITIGNORE_BYTES) return () => false
    content = decodeWorkspaceText(file.bytes)
  } catch {
    signal.throwIfAborted()
    return () => false
  }
  const rules: IgnoreRule[] = []
  let hasNegation = false
  for (const line of content.split('\n')) {
    if (rules.length >= MAX_GITIGNORE_RULES) break
    const parsed = parseGitignoreRule(line)
    if (!parsed) continue
    if (parsed.negated) hasNegation = true
    rules.push(parsed)
  }
  if (!rules.length) return () => false
  const matcher: IgnoreMatcher = (relativePath, isDirectory) => {
    let ignored = false
    for (const rule of rules) {
      if (matchesIgnoreRule(rule, relativePath, isDirectory)) {
        ignored = !rule.negated
      }
    }
    // When negation rules exist, avoid pruning directories that might contain re-included files.
    if (ignored && isDirectory && hasNegation) {
      const prefix = relativePath.toLowerCase() + '/'
      const mightReinclude = rules.some(
        (rule) =>
          rule.negated && (rule.raw.startsWith(prefix) || !rule.anchored || rule.parts[0] === '**'),
      )
      if (mightReinclude) return false
    }
    return ignored
  }
  const explicitIgnored =
    startPath !== '.' &&
    (startPath.split('/').some((part) => DEFAULT_IGNORED_DIRS.has(part.toLowerCase())) ||
      matcher(startPath, true))
  return explicitIgnored ? () => false : matcher
}
