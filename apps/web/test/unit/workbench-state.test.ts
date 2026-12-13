import { describe, expect, test } from 'vitest'
import type { Message } from '@/api'
import {
  collectPreviewableMessageBlocks,
  collectSessionArtifacts,
  isExecutionArtifact,
  isFileChangeArtifact,
} from '@/features/workbench/state/artifacts'
import { parseOutputDiagnostics } from '@/features/workbench/state/diagnostics'
import { expandGitReviewItems } from '@/features/workbench/state/git-items'
import { buildReviewTurnModel, buildRunTurnGroups } from '@/features/workbench/state/inspector-nav'
import {
  composeMessageWithWorkbenchQuotes,
  createWorkbenchQuoteRef,
} from '@/features/workbench/state/quote'

const createdAt = '2026-12-13T10:00:00.000Z'

describe('workbench quote serialization', () => {
  test('formats file line-range, diff and output quotes into clean message prefixes', () => {
    const fileQuote = createWorkbenchQuoteRef({
      kind: 'file',
      path: 'src/app/main.ts',
      startLine: 12,
      endLine: 15,
      language: 'typescript',
      snippet: 'export const ready = true',
    })
    expect(fileQuote.label).toBe('main.ts:L12-L15')

    const composed = composeMessageWithWorkbenchQuotes([fileQuote], '请帮我优化这段初始化逻辑')
    expect(composed).toContain('[引用文件] src/app/main.ts#L12-L15')
    expect(composed).toContain('```typescript\nexport const ready = true\n```')
    expect(composed.endsWith('请帮我优化这段初始化逻辑')).toBe(true)
  })

  test('supports sending quotes without extra user prose', () => {
    const outQuote = createWorkbenchQuoteRef({
      kind: 'output',
      path: '.',
      label: 'pnpm test',
      snippet: 'FAIL src/foo.test.ts:12:4',
    })
    expect(composeMessageWithWorkbenchQuotes([outQuote], '   ')).toBe(
      '[引用输出] pnpm test\n```\nFAIL src/foo.test.ts:12:4\n```',
    )
  })
})

describe('workbench output diagnostics and preview extraction', () => {
  test('parses TypeScript and generic path:line diagnostics while ignoring external or traversal paths', () => {
    const messages: Message[] = [
      { id: 'u1', role: 'user', content: 'run typecheck', createdAt, status: 'complete' },
      {
        id: 'a1',
        role: 'assistant',
        content: 'typecheck failed',
        createdAt,
        status: 'complete',
        toolSteps: [
          {
            tool: 'run_command',
            path: '.',
            status: 'failed',
            command: { program: 'pnpm', args: ['typecheck'] },
            output: [
              'src/workbench/quote.ts(28,5): error TS2322: Type string is not assignable',
              'apps/web/src/App.tsx:44:12 - warning unused variable',
              '../outside/secret.ts:10:1 error should be ignored',
              '/abs/path/file.ts:12:1 error should be ignored',
            ].join('\n'),
          },
        ],
      },
    ]
    const artifacts = collectSessionArtifacts(messages)
    const diagnostics = parseOutputDiagnostics(artifacts)
    expect(diagnostics).toHaveLength(2)
    expect(diagnostics[0]).toMatchObject({
      path: 'src/workbench/quote.ts',
      line: 28,
      column: 5,
      severity: 'error',
    })
    expect(diagnostics[1]).toMatchObject({
      path: 'apps/web/src/App.tsx',
      line: 44,
      column: 12,
      severity: 'warning',
    })
  })

  test('extracts Mermaid diagrams and structured Markdown replies for general conversation canvas', () => {
    const messages: Message[] = [
      { id: 'u1', role: 'user', content: '画一个流程图', createdAt, status: 'complete' },
      {
        id: 'a1',
        role: 'assistant',
        content: '# 架构概览\n\n```mermaid\nflowchart LR\n  A --> B\n```',
        createdAt,
        status: 'complete',
      },
    ]
    const blocks = collectPreviewableMessageBlocks(messages)
    expect(blocks.map((block) => block.kind)).toEqual(['mermaid', 'markdown'])
    expect(blocks[0]?.content).toContain('flowchart LR')
    expect(blocks[1]?.title).toBe('架构概览')
  })

  test('buildReviewTurnModel orders turns latest-first, extracts user prompt, deduplicates per-turn files and isolates each turn', () => {
    const messages: Message[] = [
      {
        id: 'u1',
        role: 'user',
        content: '调整重试常量并清理旧文件',
        createdAt,
        status: 'complete',
      },
      {
        id: 'a1',
        role: 'assistant',
        content: '第一轮完成',
        createdAt,
        status: 'complete',
        toolSteps: [
          {
            tool: 'edit_file',
            path: 'src/retry.ts',
            status: 'failed',
            summary: '第一次失败',
          },
          {
            tool: 'edit_file',
            path: 'src/retry.ts',
            status: 'completed',
            appliedDiff: '@@ -1,1 +1,1 @@\n-old\n+new',
          },
          {
            tool: 'delete_file',
            path: 'src/legacy.ts',
            status: 'completed',
            appliedDiff: '@@ -1,1 +0,0 @@\n-old',
          },
        ],
      },
      {
        id: 'u2',
        role: 'user',
        content: '[引用文件] src/retry.ts#L1\n```\nnew\n```\n把第二轮补丁改为可配置超时',
        createdAt,
        status: 'complete',
      },
      {
        id: 'a2',
        role: 'assistant',
        content: '',
        createdAt,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'edit_file',
            path: 'src/timeout.ts',
            status: 'waiting_approval',
            approval: {
              id: 'apr-t2',
              diff: '@@ -1,1 +1,2 @@\n-100\n+200\n+300',
            },
          },
        ],
      },
    ]

    const fileArtifacts = collectSessionArtifacts(messages).filter(isFileChangeArtifact)
    const model = buildReviewTurnModel(fileArtifacts, fileArtifacts[3]!)
    expect(model.turns.map((turn) => turn.turnNumber)).toEqual([2, 1])
    expect(model.activeTurn.turnNumber).toBe(2)
    expect(model.activeTurn.hasPending).toBe(true)
    expect(model.activeTurn.prompt).toBe('把第二轮补丁改为可配置超时')
    expect(model.activeTurn.files).toHaveLength(1)
    expect(model.activeTurn.artifacts).toHaveLength(1)

    const turn1 = model.turns[1]!
    expect(turn1.prompt).toBe('调整重试常量并清理旧文件')
    // Turn 1 deduplicates retry.ts (2 revisions -> 1 entry) and sorts deleted file ahead of normal completed edit.
    expect(turn1.files.map((entry) => entry.detail)).toEqual(['src/legacy.ts', 'src/retry.ts'])
    expect(turn1.files[1]?.revisionCount).toBe(2)
    expect(turn1.defaultArtifactId).toBe(turn1.files[0]?.id)
  })

  test('expandGitReviewItems groups staged and unstaged entries and splits MM files into both scopes', () => {
    const groups = expandGitReviewItems([
      { path: 'src/both.ts', status: 'modified', staged: true, unstaged: true },
      { path: 'README.md', status: 'added', staged: true, unstaged: false },
      { path: 'src/new.ts', status: 'untracked', staged: false, unstaged: true },
    ])
    expect(groups.staged.map((item) => item.key)).toEqual([
      'staged:src/both.ts',
      'staged:README.md',
    ])
    expect(groups.unstaged.map((item) => item.key)).toEqual([
      'unstaged:src/both.ts',
      'unstaged:src/new.ts',
    ])
    expect(groups.all.map((item) => `${item.scope}:${item.path}`)).toEqual([
      'staged:src/both.ts',
      'staged:README.md',
      'unstaged:src/both.ts',
      'unstaged:src/new.ts',
    ])
  })

  test('buildRunTurnGroups orders turns latest-first, deduplicates repeated commands and surfaces failed/pending priority', () => {
    const messages: Message[] = [
      { id: 'u1', role: 'user', content: '检索架构文档', createdAt, status: 'complete' },
      {
        id: 'a1',
        role: 'assistant',
        content: '完成检索',
        createdAt,
        status: 'complete',
        toolSteps: [
          {
            tool: 'mcp_tool',
            path: '.',
            status: 'completed',
            mcp: { serverId: 'docs', serverName: 'Docs', toolName: 'search_docs' },
          },
        ],
      },
      { id: 'u2', role: 'user', content: '运行单测', createdAt, status: 'complete' },
      {
        id: 'a2',
        role: 'assistant',
        content: '第一次失败后重跑',
        createdAt,
        status: 'complete',
        toolSteps: [
          {
            tool: 'run_command',
            path: '.',
            status: 'failed',
            command: { program: 'pnpm', args: ['test'] },
          },
          {
            tool: 'run_command',
            path: '.',
            status: 'completed',
            command: { program: 'pnpm', args: ['test'] },
          },
        ],
      },
    ]

    const runArtifacts = collectSessionArtifacts(messages).filter(isExecutionArtifact)
    const groups = buildRunTurnGroups(runArtifacts, runArtifacts[2]!.id)
    expect(groups.map((group) => group.turnNumber)).toEqual([2, 1])
    expect(groups[0]?.prompt).toBe('运行单测')
    expect(groups[0]?.hasFailed).toBe(true)
    expect(groups[0]?.items).toHaveLength(1)
    expect(groups[0]?.items[0]?.revisionCount).toBe(2)
    expect(groups[1]?.prompt).toBe('检索架构文档')
    expect(groups[1]?.items).toHaveLength(1)
  })
})
