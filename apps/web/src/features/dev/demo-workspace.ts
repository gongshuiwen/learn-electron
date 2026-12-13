import type {
  WorkspaceFileResponse,
  WorkspaceGitDiffResponse,
  WorkspaceGitStatusResponse,
  WorkspaceSearchResponse,
  WorkspaceTreeResponse,
} from '@/api'

const encoder = new TextEncoder()

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })

const fail = (status: number, code: string, message: string) =>
  json({ error: { code, message } }, status)

const DEMO_WORKSPACE_FILES: Record<string, { content: string; language: string }> = {
  'README.md': {
    language: 'markdown',
    content: [
      '# Ashore Demo Workspace',
      '',
      '这是一个用于演示右侧完整工作台能力的内存工作区样本。',
      '',
      '## 模块概览',
      '',
      '- `src/workbench.ts`：工作台状态与引用序列化',
      '- `src/reconnect.ts`：SSE 断线重连策略',
      '- `.env.local`：受安全边界锁定的敏感配置（工作台禁止读取）',
    ].join('\n'),
  },
  'src/workbench.ts': {
    language: 'typescript',
    content: [
      'export type WorkbenchTab = "review" | "files" | "git" | "preview" | "runs"',
      '',
      'export function formatQuoteRef(path: string, startLine?: number, endLine?: number): string {',
      '  if (!startLine) return `[引用文件] ${path}`',
      '  const range = endLine && endLine !== startLine ? `L${startLine}-L${endLine}` : `L${startLine}`',
      '  return `[引用文件] ${path}#${range}`',
      '}',
    ].join('\n'),
  },
  'src/reconnect.ts': {
    language: 'typescript',
    content: [
      'export const RETRY_DELAY_MS = 500',
      '',
      'export function shouldReconnect(online: boolean, stopped: boolean): boolean {',
      '  return online && !stopped',
      '}',
    ].join('\n'),
  },
}

const DEMO_WORKSPACE_GIT_STATUS: WorkspaceGitStatusResponse = {
  available: true,
  branch: 'feat/workbench-p1',
  entries: [
    { path: 'src/workbench.ts', status: 'modified', staged: true, unstaged: true },
    { path: 'README.md', status: 'modified', staged: true, unstaged: false },
  ],
  truncated: false,
}

const DEMO_WORKSPACE_GIT_DIFFS: Record<string, { staged?: string; unstaged?: string }> = {
  'src/workbench.ts': {
    staged: [
      '--- a/src/workbench.ts',
      '+++ b/src/workbench.ts',
      '@@ -1,3 +1,3 @@',
      '-export type WorkbenchTab = "review" | "files" | "preview" | "runs"',
      '+export type WorkbenchTab = "review" | "files" | "git" | "preview" | "runs"',
      ' ',
      ' export function formatQuoteRef(path: string, startLine?: number, endLine?: number): string {',
    ].join('\n'),
    unstaged: [
      '--- a/src/workbench.ts',
      '+++ b/src/workbench.ts',
      '@@ -1,7 +1,7 @@',
      ' export type WorkbenchTab = "review" | "files" | "git" | "preview" | "runs"',
      ' ',
      ' export function formatQuoteRef(path: string, startLine?: number, endLine?: number): string {',
      '-  if (!startLine) return path',
      '+  if (!startLine) return `[引用文件] ${path}`',
      '   const range = endLine && endLine !== startLine ? `L${startLine}-L${endLine}` : `L${startLine}`',
      '   return `[引用文件] ${path}#${range}`',
      ' }',
    ].join('\n'),
  },
  'README.md': {
    staged: [
      '--- a/README.md',
      '+++ b/README.md',
      '@@ -1,4 +1,5 @@',
      ' # Ashore Demo Workspace',
      ' ',
      '+这是一个用于演示右侧完整工作台能力的内存工作区样本。',
      ' ',
      ' ## 模块概览',
    ].join('\n'),
  },
}

export function handleDemoWorkspaceRoute(
  projectId: string,
  subpath: string,
  searchParams: URLSearchParams,
  projects: readonly { id: string }[],
): Response {
  if (!projects.some((project) => project.id === projectId)) {
    return fail(404, 'project_not_found', '演示项目不存在。')
  }
  if (subpath === 'tree') {
    const dir = (searchParams.get('path') ?? '').replace(/^\/+|\/+$/gu, '')
    if (dir === '.env.local' || dir === '.git' || dir.includes('..')) {
      return fail(400, 'workspace_path_invalid', '路径不合法或受安全策略保护。')
    }
    const entries: WorkspaceTreeResponse['entries'] =
      !dir || dir === '.'
        ? [
            { name: 'src', path: 'src', kind: 'dir' },
            { name: 'README.md', path: 'README.md', kind: 'file', size: 220 },
            {
              name: '.env.local',
              path: '.env.local',
              kind: 'file',
              locked: true,
              lockedReason: '敏感凭据文件默认禁止读取',
            },
          ]
        : dir === 'src'
          ? [
              { name: 'reconnect.ts', path: 'src/reconnect.ts', kind: 'file', size: 120 },
              { name: 'workbench.ts', path: 'src/workbench.ts', kind: 'file', size: 260 },
            ]
          : []
    const payload: WorkspaceTreeResponse = {
      path: dir || '.',
      entries,
      truncated: false,
    }
    return json(payload)
  }
  if (subpath === 'file') {
    const filePath = (searchParams.get('path') ?? '').replace(/^\.\//u, '').trim()
    if (!filePath || filePath.includes('..') || filePath === '.env.local') {
      return fail(400, 'workspace_path_invalid', '文件路径不合法或受安全策略保护。')
    }
    const file = DEMO_WORKSPACE_FILES[filePath]
    if (!file) return fail(404, 'workspace_file_not_found', '演示工作区中未找到该文件。')
    const payload: WorkspaceFileResponse = {
      path: filePath,
      language: file.language,
      content: file.content,
      bytes: encoder.encode(file.content).byteLength,
      lineCount: file.content.split('\n').length,
      eol: 'lf',
      truncated: false,
      binary: false,
    }
    return json(payload)
  }
  if (subpath === 'search') {
    const query = (searchParams.get('q') ?? '').trim()
    if (!query) return fail(400, 'invalid_request', '搜索词不能为空。')
    const caseSensitive = searchParams.get('caseSensitive') === 'true'
    const needle = caseSensitive ? query : query.toLowerCase()
    const matches: WorkspaceSearchResponse['matches'] = []
    for (const [path, file] of Object.entries(DEMO_WORKSPACE_FILES)) {
      const lines = file.content.split('\n')
      lines.forEach((lineText, idx) => {
        const hay = caseSensitive ? lineText : lineText.toLowerCase()
        const pos = hay.indexOf(needle)
        if (pos >= 0) {
          matches.push({
            path,
            line: idx + 1,
            text: lineText,
            matchStart: pos,
            matchEnd: pos + query.length,
          })
        }
      })
    }
    const payload: WorkspaceSearchResponse = {
      query,
      path: '.',
      matches,
      truncated: false,
      incomplete: false,
    }
    return json(payload)
  }
  if (subpath === 'git/status') {
    return json(DEMO_WORKSPACE_GIT_STATUS)
  }
  if (subpath === 'git/diff') {
    const filePath = (searchParams.get('path') ?? '').replace(/^\.\//u, '').trim()
    if (!filePath || filePath.includes('..')) {
      return fail(400, 'workspace_path_invalid', '文件路径不合法。')
    }
    const scope = searchParams.get('scope') === 'staged' ? 'staged' : 'unstaged'
    const status =
      DEMO_WORKSPACE_GIT_STATUS.entries.find((entry) => entry.path === filePath)?.status ??
      'modified'
    const entryDiffs = DEMO_WORKSPACE_GIT_DIFFS[filePath]
    const payload: WorkspaceGitDiffResponse = {
      path: filePath,
      scope,
      status,
      diff: (scope === 'staged' ? entryDiffs?.staged : entryDiffs?.unstaged) ?? '',
      truncated: false,
      binary: false,
    }
    return json(payload)
  }
  return fail(
    404,
    'demo_not_found',
    `演示模式暂未提供接口 GET /projects/${projectId}/workspace/${subpath}。`,
  )
}
