import { parseSchema, type WorkspaceGitDiffScope } from '../../contracts/index.ts'
import { isObject } from '../../infra/index.ts'

function readSingleQuery(query: unknown, key: string): string | undefined {
  if (!isObject(query)) return undefined
  const value = query[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`查询参数 ${key} 格式无效`)
  return value
}

function parseBooleanQuery(value: string | undefined, key: string): boolean | undefined {
  if (value === undefined || value === '') return undefined
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
  throw new Error(`查询参数 ${key} 须为布尔值`)
}

function parsePositiveIntQuery(
  value: string | undefined,
  key: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === '') return undefined
  if (!/^\d+$/.test(value)) throw new Error(`查询参数 ${key} 须为整数`)
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`查询参数 ${key} 须在 ${min} 到 ${max} 之间`)
  }
  return parsed
}

function parsePath(value: string | undefined, required: boolean): string {
  if (value === undefined || value === '') {
    if (required) throw new Error('缺少必填查询参数 path')
    return '.'
  }
  return parseSchema('WorkspacePath', value, '工作区相对路径无效')
}

export function parseWorkspaceTreeQuery(query: unknown): {
  path: string
  includeIgnored: boolean
} {
  return {
    path: parsePath(readSingleQuery(query, 'path'), false),
    includeIgnored:
      parseBooleanQuery(readSingleQuery(query, 'includeIgnored'), 'includeIgnored') ?? false,
  }
}

export function parseWorkspaceFileQuery(query: unknown): { path: string } {
  return {
    path: parsePath(readSingleQuery(query, 'path'), true),
  }
}

export function parseWorkspaceSearchQuery(query: unknown): {
  q: string
  path: string
  caseSensitive?: boolean
  regex?: boolean
  include?: string
  maxMatches?: number
} {
  const q = readSingleQuery(query, 'q')
  if (!q || q.length > 256) throw new Error('搜索关键词长度须在 1 到 256 字符之间')
  const path = parsePath(readSingleQuery(query, 'path'), false)
  const caseSensitive = parseBooleanQuery(readSingleQuery(query, 'caseSensitive'), 'caseSensitive')
  const regex = parseBooleanQuery(readSingleQuery(query, 'regex'), 'regex')
  const include = readSingleQuery(query, 'include')
  if (include !== undefined && (include.length === 0 || include.length > 256)) {
    throw new Error('过滤模式 include 长度无效')
  }
  const maxMatches = parsePositiveIntQuery(
    readSingleQuery(query, 'maxMatches'),
    'maxMatches',
    1,
    200,
  )
  return {
    q,
    path,
    ...(caseSensitive !== undefined ? { caseSensitive } : {}),
    ...(regex !== undefined ? { regex } : {}),
    ...(include !== undefined ? { include } : {}),
    ...(maxMatches !== undefined ? { maxMatches } : {}),
  }
}

export function parseWorkspaceGitDiffQuery(query: unknown): {
  path: string
  scope: WorkspaceGitDiffScope
} {
  const path = parsePath(readSingleQuery(query, 'path'), true)
  const rawScope = readSingleQuery(query, 'scope')
  const scope: WorkspaceGitDiffScope =
    rawScope === undefined || rawScope === ''
      ? 'unstaged'
      : parseSchema('WorkspaceGitDiffScope', rawScope, 'Git 差异范围仅支持 unstaged 或 staged')
  return { path, scope }
}
