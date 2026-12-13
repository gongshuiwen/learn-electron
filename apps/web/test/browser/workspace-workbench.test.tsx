import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page } from 'vitest/browser'
import type {
  Conversation,
  ConversationSnapshot,
  Project,
  StartConversationRunRequest,
  WorkspaceFileResponse,
  WorkspaceGitDiffResponse,
  WorkspaceGitStatusResponse,
  WorkspaceSearchResponse,
  WorkspaceTreeResponse,
} from '@/api'
import { platform, type Platform } from '@/platform'
import { makeMeta, renderApp } from './harness'

const timestamp = '2026-12-13T10:00:00.000Z'

const project: Project = {
  id: 'proj-wb',
  name: 'Ashore Workbench',
  workspaceName: 'ashore-workbench',
  executionMode: 'auto_edit',
}

const projectConversation: Conversation = {
  id: 'conv-wb-proj',
  title: '工作台联调会话',
  createdAt: timestamp,
  updatedAt: timestamp,
  pinned: false,
  agent: { projectId: project.id, workspaceName: project.workspaceName },
}

const generalConversation: Conversation = {
  id: 'conv-wb-general',
  title: '普通架构讨论',
  createdAt: timestamp,
  updatedAt: timestamp,
  pinned: false,
}

const filesData: Record<string, WorkspaceFileResponse> = {
  'README.md': {
    path: 'README.md',
    language: 'markdown',
    content: '# Workbench Guide\n\n只读浏览与源码引用示例。',
    lineCount: 3,
    bytes: 48,
    eol: 'lf',
    truncated: false,
    binary: false,
  },
  'src/workbench.ts': {
    path: 'src/workbench.ts',
    language: 'typescript',
    content: [
      'export type WorkbenchTab = "review" | "files" | "preview" | "runs"',
      '',
      'export function formatQuoteRef(path: string, line: number): string {',
      '  const target = `${path}#L${line}`',
      '  return `[引用文件] ${target}`',
      '}',
    ].join('\n'),
    lineCount: 6,
    bytes: 196,
    eol: 'lf',
    truncated: false,
    binary: false,
  },
}

function workspaceHandlers(gitStatus: WorkspaceGitStatusResponse) {
  return [
    http.get('/api/v1/projects/proj-wb/workspace/tree', ({ request }) => {
      const path = new URL(request.url).searchParams.get('path') ?? ''
      const payload: WorkspaceTreeResponse =
        !path || path === '.'
          ? {
              path: '.',
              entries: [
                { name: 'src', path: 'src', kind: 'dir' },
                { name: 'README.md', path: 'README.md', kind: 'file', size: 48 },
                {
                  name: '.env.local',
                  path: '.env.local',
                  kind: 'file',
                  locked: true,
                  lockedReason: '敏感凭据禁止读取',
                },
              ],
              truncated: false,
            }
          : {
              path: 'src',
              entries: [
                { name: 'workbench.ts', path: 'src/workbench.ts', kind: 'file', size: 196 },
              ],
              truncated: false,
            }
      return HttpResponse.json(payload)
    }),
    http.get('/api/v1/projects/proj-wb/workspace/file', ({ request }) => {
      const filePath = new URL(request.url).searchParams.get('path') ?? ''
      const match = filesData[filePath]
      if (!match) {
        return HttpResponse.json(
          { error: { code: 'workspace_file_not_found', message: '未找到文件' } },
          { status: 404 },
        )
      }
      return HttpResponse.json(match)
    }),
    http.get('/api/v1/projects/proj-wb/workspace/search', ({ request }) => {
      const q = new URL(request.url).searchParams.get('q') ?? ''
      const payload: WorkspaceSearchResponse = {
        query: q,
        path: '.',
        matches: q.toLowerCase().includes('formatquoteref')
          ? [
              {
                path: 'src/workbench.ts',
                line: 3,
                text: 'export function formatQuoteRef(path: string, line: number): string {',
                matchStart: 16,
                matchEnd: 30,
              },
            ]
          : [],
        truncated: false,
        incomplete: false,
      }
      return HttpResponse.json(payload)
    }),
    http.get('/api/v1/projects/proj-wb/workspace/git/status', () => HttpResponse.json(gitStatus)),
    http.get('/api/v1/projects/proj-wb/workspace/git/diff', ({ request }) => {
      const url = new URL(request.url)
      const filePath = url.searchParams.get('path') ?? ''
      const scope = url.searchParams.get('scope') === 'staged' ? 'staged' : 'unstaged'
      const diff =
        scope === 'staged'
          ? [
              '--- a/src/workbench.ts',
              '+++ b/src/workbench.ts',
              '@@ -1,2 +1,2 @@',
              '-export type WorkbenchTab = "review"',
              '+export type WorkbenchTab = "review" | "files" | "git" | "preview" | "runs"',
              ' ',
            ].join('\n')
          : [
              '--- a/src/workbench.ts',
              '+++ b/src/workbench.ts',
              '@@ -3,3 +3,3 @@',
              ' export function formatQuoteRef(path: string, line: number): string {',
              '-  const target = path',
              '+  const target = `${path}#L${line}`',
              '   return `[引用文件] ${target}`',
            ].join('\n')
      const payload: WorkspaceGitDiffResponse = {
        path: filePath,
        scope,
        status: 'modified',
        diff,
        truncated: false,
        binary: false,
      }
      return HttpResponse.json(payload)
    }),
  ]
}

test('empty project draft opens workbench, browses tree/search/multi-tab, quotes line range into composer and exercises layout presets without topbar jump', async () => {
  const sentMessages: string[] = []
  const mutablePlatform = platform as { projects?: Platform['projects'] }
  const previousProjectsBridge = mutablePlatform.projects
  mutablePlatform.projects = {
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('C:/fixtures'),
  }
  try {
    await renderApp({
      viewport: { width: 1280, height: 820 },
      waitForWelcome: false,
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json([project])),
        http.get('/api/v1/conversations', () => HttpResponse.json([])),
        ...workspaceHandlers({
          available: true,
          branch: 'feat/workbench-p1',
          entries: [
            { path: 'src/workbench.ts', status: 'modified', staged: false, unstaged: true },
          ],
          truncated: false,
        }),
        http.post('/api/v1/runs', async ({ request }) => {
          const body = (await request.json()) as StartConversationRunRequest
          sentMessages.push(body.message)
          return HttpResponse.json(
            {
              id: 'run-quote-1',
              conversationId: 'conv-quote-1',
              status: 'completed',
              createdAt: timestamp,
              updatedAt: timestamp,
            },
            { status: 202 },
          )
        }),
        http.get('/api/v1/conversations/conv-quote-1', () =>
          HttpResponse.json({
            conversation: { ...projectConversation, id: 'conv-quote-1' },
            messages: [
              {
                id: 'u-q1',
                role: 'user',
                content: sentMessages[0] ?? '',
                createdAt: timestamp,
                status: 'complete',
              },
            ],
            run: null,
            sequence: 1,
          } satisfies ConversationSnapshot),
        ),
      ],
    })

    // Switch into project scope empty draft — workbench toggle is immediately enabled even with zero messages.
    await page.getByRole('button', { name: '切换新对话归属空间', exact: true }).click()
    await page
      .getByRole('menu', { name: '选择新对话归属', exact: true })
      .getByRole('menuitemradio', { name: new RegExp(project.name) })
      .click()
    const toggleBtn = page.getByRole('button', { name: '展开工作台', exact: true })
    await expect.element(toggleBtn).toBeEnabled()

    const topbarHeightBefore = document
      .querySelector<HTMLElement>('[data-slot="app-topbar"]')!
      .getBoundingClientRect().height
    await toggleBtn.click()

    const workbench = page.getByRole('complementary', { name: '工作台', exact: true })
    await expect.element(workbench).toBeVisible()
    const sidebarHeaderTop = document
      .querySelector<HTMLElement>('.sidebar-header')!
      .getBoundingClientRect().top
    const wbTopbar = workbench
      .element()
      .querySelector<HTMLElement>('[data-slot="inspector-topbar"]')!
    const wbTopbarTop = wbTopbar.getBoundingClientRect().top
    expect(Math.abs(wbTopbarTop - sidebarHeaderTop)).toBeLessThanOrEqual(0.5)
    // Topbar tab rail must fill height cleanly without triggering a vertical scrollbar.
    const tabRail = wbTopbar.firstElementChild as HTMLElement
    expect(tabRail.scrollHeight).toBeLessThanOrEqual(tabRail.clientHeight)

    // Switch to Wide preset: left sidebar yields without clobbering user storage, and docked explorer (>= 700px) appears.
    await workbench.getByRole('button', { name: '切换工作台布局预设', exact: true }).click()
    const wideOption = page.getByRole('menuitemradio', { name: /宽工作台/ })
    await expect.element(wideOption).toBeVisible()
    // Multi-line radio item stays a compact horizontal row with aligned indicator rather than stacking into 3 rows.
    expect(getComputedStyle(wideOption.element()).flexDirection).toBe('row')
    expect(wideOption.element().getBoundingClientRect().height).toBeLessThan(64)
    await wideOption.click()
    expect(localStorage.getItem('ashore.workbench-preset.v1')).toBe('wide')
    expect(localStorage.getItem('ashore.sidebar-collapsed')).toBeNull()
    const dockedExplorer = workbench
      .element()
      .querySelector<HTMLElement>('[data-slot="files-docked-explorer"]')!
    await expect.poll(() => getComputedStyle(dockedExplorer).display).toBe('flex')

    // Verify locked .env.local item, open README.md + src/workbench.ts in multi-tab bar, then search & jump.
    const lockedEntry = workbench.getByRole('button', { name: /\.env\.local/ })
    await expect.element(lockedEntry).toHaveAttribute('aria-disabled', 'true')
    await workbench.getByRole('button', { name: 'README.md', exact: true }).click()
    await expect
      .element(workbench.getByRole('tab', { name: 'README.md', exact: true }))
      .toHaveAttribute('aria-selected', 'true')

    await workbench.getByRole('button', { name: '搜索', exact: true }).click()
    await workbench.getByRole('searchbox', { name: '搜索工作区文本' }).fill('formatQuoteRef')
    await expect.element(workbench.getByRole('button', { name: /workbench\.ts.*L3/ })).toBeVisible()
    await workbench.getByRole('button', { name: /workbench\.ts.*L3/ }).click()
    await expect
      .element(workbench.getByRole('tab', { name: 'workbench.ts', exact: true }))
      .toHaveAttribute('aria-selected', 'true')

    // Search jump already selects L3; Shift+click L5 extends selection cleanly to L3–L5 and quotes into composer.
    await expect
      .element(workbench.getByRole('button', { name: '引用 L3', exact: true }))
      .toBeVisible()
    await workbench
      .getByRole('button', { name: '选择第 5 行', exact: true })
      .click({ modifiers: ['Shift'] })
    const quoteBtn = workbench.getByRole('button', { name: '引用 L3–L5', exact: true })
    await expect.element(quoteBtn).toBeVisible()
    await quoteBtn.click()

    const quoteBar = page.getByLabelText('已引用的工作台上下文')
    await expect.element(quoteBar.getByText('workbench.ts:L3-L5')).toBeVisible()

    // Switch to Focus preset: chat primary hides, topbar keeps exact 40px height and exposes "返回对话".
    await workbench.getByRole('button', { name: '切换工作台布局预设', exact: true }).click()
    await page.getByRole('menuitemradio', { name: /专注展开/ }).click()
    const backBtn = page.getByRole('button', { name: '返回对话', exact: true })
    await expect.element(backBtn).toBeVisible()
    expect(
      document.querySelector<HTMLElement>('[data-slot="app-topbar"]')!.getBoundingClientRect()
        .height,
    ).toBe(topbarHeightBefore)
    await backBtn.click()
    await expect.element(backBtn).not.toBeInTheDocument()

    // Submit composer with quote chip attached -> serialized into message prefix cleanly.
    const input = page.getByRole('textbox', { name: '发送消息', exact: true })
    await input.fill('帮我检查这几行')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await expect.poll(() => sentMessages.length).toBe(1)
    expect(sentMessages[0]).toContain('[引用文件] src/workbench.ts#L3-L5')
    expect(sentMessages[0]).toContain('const target = `${path}#L${line}`')
    expect(sentMessages[0]).toContain('帮我检查这几行')
  } finally {
    mutablePlatform.projects = previousProjectsBridge
  }
})

test('supports Git workspace diff, OutputDrawer diagnostic jump, and degrades general conversations to Artifact Canvas', async () => {
  const projectSnap: ConversationSnapshot = {
    conversation: projectConversation,
    sequence: 2,
    run: null,
    messages: [
      { id: 'u1', role: 'user', content: '运行类型检查', createdAt: timestamp, status: 'complete' },
      {
        id: 'a1',
        role: 'assistant',
        content: '发现一处类型错误。',
        createdAt: timestamp,
        status: 'complete',
        toolSteps: [
          {
            tool: 'run_command',
            path: '.',
            status: 'failed',
            summary: '退出码 1',
            command: { program: 'pnpm', args: ['typecheck'] },
            output: 'src/workbench.ts(4,9): error TS2322: Type mismatch',
          },
        ],
      },
    ],
  }

  const generalSnap: ConversationSnapshot = {
    conversation: generalConversation,
    sequence: 1,
    run: null,
    messages: [
      {
        id: 'gu1',
        role: 'user',
        content: '总结一下架构',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'ga1',
        role: 'assistant',
        content: '# 架构摘要\n\n```mermaid\nflowchart LR\n  Chat --> Workbench\n```',
        createdAt: timestamp,
        status: 'complete',
      },
    ],
  }

  await renderApp({
    viewport: { width: 1280, height: 820 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({ capabilities: { tools: true, editFiles: true, runCommands: true } }),
        ),
      ),
      http.get('/api/v1/projects', () => HttpResponse.json([project])),
      http.get('/api/v1/conversations', () =>
        HttpResponse.json([projectConversation, generalConversation]),
      ),
      http.get(`/api/v1/conversations/${projectConversation.id}`, () =>
        HttpResponse.json(projectSnap),
      ),
      http.get(`/api/v1/conversations/${generalConversation.id}`, () =>
        HttpResponse.json(generalSnap),
      ),
      ...workspaceHandlers({
        available: true,
        branch: 'feat/workbench-p1',
        entries: [{ path: 'src/workbench.ts', status: 'modified', staged: true, unstaged: true }],
        truncated: false,
      }),
    ],
  })

  // Open project conversation with only a failed command -> workbench opens directly on 运行 tab (decoupled from 审阅).
  await page.getByRole('button', { name: projectConversation.title, exact: true }).click()
  await page.getByRole('button', { name: '展开工作台', exact: true }).click()
  const workbench = page.getByRole('complementary', { name: '工作台', exact: true })
  await expect
    .element(workbench.getByRole('tab', { name: /运行/ }))
    .toHaveAttribute('aria-selected', 'true')
  await expect.element(workbench.getByRole('region', { name: '命令记录' })).toBeVisible()

  // Switch to dedicated Git tab -> inspect both staged and unstaged views of an MM file, then jump from OutputDrawer diagnostic to FilesTab line 4.
  await workbench.getByRole('tab', { name: /^Git/ }).click()
  await expect.element(workbench.getByRole('region', { name: '工作区 Git 差异' })).toBeVisible()
  await expect.element(workbench.getByText('已暂存', { exact: true })).toBeVisible()
  await expect
    .element(
      workbench.getByText(
        'export type WorkbenchTab = "review" | "files" | "git" | "preview" | "runs"',
      ),
    )
    .toBeVisible()
  await workbench.getByRole('button', { name: /^未暂存/ }).click()
  await expect.element(workbench.getByText('const target = `${path}#L${line}`')).toBeVisible()

  await workbench.getByRole('button', { name: '切换底部输出抽屉', exact: true }).click()
  const drawer = workbench.getByRole('region', { name: '底部输出抽屉' })
  await expect.element(drawer).toBeVisible()
  await drawer.getByRole('tab', { name: /问题/ }).click()
  await drawer.getByRole('button', { name: /src\/workbench\.ts:4:9/ }).click()
  await expect
    .element(workbench.getByRole('tab', { name: 'workbench.ts', exact: true }))
    .toBeVisible()

  // Switch to general conversation -> degrades cleanly to lightweight Artifact Canvas without Files/Git/Runs tabs or OutputDrawer.
  await page.getByRole('button', { name: generalConversation.title, exact: true }).click()
  await page.getByRole('button', { name: '展开产物画布', exact: true }).click()
  const canvas = page.getByRole('complementary', { name: '产物画布', exact: true })
  await expect.element(canvas).toBeVisible()
  await expect
    .element(canvas.getByRole('tab', { name: '文件', exact: true }))
    .not.toBeInTheDocument()
  await expect.element(canvas.getByRole('tab', { name: /^Git/ })).not.toBeInTheDocument()
  await expect
    .element(canvas.getByRole('tab', { name: '运行', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(canvas.getByRole('button', { name: '切换底部输出抽屉', exact: true }))
    .not.toBeInTheDocument()
})
