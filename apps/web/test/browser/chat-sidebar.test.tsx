import { useState, type CSSProperties } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { Conversation, ConversationSnapshot, Project } from '@/api'
import { workspaceRailWidth } from '@/app/shell/workbench-layout'
import {
  ChatSidebar,
  computeSmartProjectBadges,
  deriveSidebarContext,
  useChatSidebar,
  WorkspaceRail,
  type ChatController,
} from '@/features/chat'
import { platform, type Platform } from '@/platform'
import { createConversationActivityStream, makeMeta, renderApp } from './harness'

function daysAgoIso(daysAgo: number, hour = 10): string {
  const now = new Date()
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysAgo,
    hour,
    0,
    0,
  ).toISOString()
}

function makeConversation(
  id: string,
  title: string,
  overrides: Partial<Conversation> = {},
): Conversation {
  const timestamp = overrides.updatedAt ?? daysAgoIso(0, 12)
  return {
    id,
    title,
    createdAt: timestamp,
    updatedAt: timestamp,
    pinned: false,
    ...overrides,
  }
}

function makeSnapshot(
  conversation: Conversation,
  options: { runStatus?: 'running' | 'completed'; waitingApproval?: boolean } = {},
): ConversationSnapshot {
  const runStatus = options.runStatus ?? 'completed'
  return {
    conversation,
    messages: [
      {
        id: `${conversation.id}-user`,
        role: 'user',
        content: 'hello',
        createdAt: conversation.createdAt,
        status: 'complete',
      },
      {
        id: `${conversation.id}-assistant`,
        role: 'assistant',
        content: runStatus === 'running' ? '正在处理…' : '完成',
        createdAt: conversation.updatedAt,
        status: runStatus === 'running' ? 'streaming' : 'complete',
        ...(options.waitingApproval
          ? {
              toolSteps: [
                {
                  tool: 'delete_file',
                  path: 'notes.txt',
                  status: 'waiting_approval',
                  approval: {
                    id: '00000000-0000-4000-8000-000000000001',
                    diff: '--- notes.txt\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-old\n',
                  },
                },
              ],
            }
          : {}),
      },
    ],
    run: {
      id: `${conversation.id}-run`,
      conversationId: conversation.id,
      status: runStatus,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
    },
    sequence: 1,
  }
}

test('persists dual-rail collapse, scope and group states, groups multi-day recent chats and unifies panel scale', async () => {
  const conversations: Conversation[] = [
    makeConversation('pin-1', '置顶记录', { pinned: true, updatedAt: daysAgoIso(0, 11) }),
    makeConversation('recent-1', '今天对话一', { updatedAt: daysAgoIso(0, 10) }),
    makeConversation('recent-2', '今天对话二', { updatedAt: daysAgoIso(0, 9) }),
    makeConversation('recent-3', '昨天对话', { updatedAt: daysAgoIso(1, 16) }),
    makeConversation('recent-4', '本周对话', { updatedAt: daysAgoIso(4, 15) }),
    makeConversation('recent-5', '本月对话', { updatedAt: daysAgoIso(14, 15) }),
    makeConversation('recent-6', '更早对话', { updatedAt: daysAgoIso(45, 15) }),
  ]
  const handlers = [
    http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
    http.get('/api/v1/conversations/:id', ({ params }) => {
      const target = conversations.find((item) => item.id === params.id) ?? conversations[0]!
      return HttpResponse.json(makeSnapshot(target))
    }),
  ]

  const firstView = await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers,
  })

  const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
  const rail = sidebar.getByRole('navigation', { name: '空间导航', exact: true })
  const history = sidebar.getByRole('navigation', { name: '对话列表', exact: true })
  await expect
    .element(history.getByRole('button', { name: '今天对话一', exact: true }))
    .toBeVisible()

  // Multi-day recent conversations (>= 6 across >= 2 buckets) show quiet time sections.
  await expect.element(history.getByRole('group', { name: '今天', exact: true })).toBeVisible()
  await expect.element(history.getByRole('group', { name: '昨天', exact: true })).toBeVisible()
  await expect.element(history.getByRole('group', { name: '7 天内', exact: true })).toBeVisible()
  await expect.element(history.getByRole('group', { name: '30 天内', exact: true })).toBeVisible()
  await expect.element(history.getByRole('group', { name: '更早', exact: true })).toBeVisible()

  // Left rail hosts the permanently anchored compose action slot (never inside panel header or wide CTA row).
  expect(document.querySelector('.sidebar-primary-action')).toBeNull()
  expect(document.querySelector('.sidebar-header .compose-button')).toBeNull()
  expect(document.querySelector('[data-slot="app-topbar"] .header-new-chat')).toBeNull()
  const railCompose = rail.getByRole('button', { name: '新建对话', exact: true })
  const railComposeRect = railCompose.element().getBoundingClientRect()
  expect(
    document.querySelector('.sidebar-header [data-slot="sidebar-scope-count"]')?.textContent,
  ).toBe('7')

  // Rail search button uses the unified rail tooltip (no native title) and dismisses on Escape.
  const searchBtn = rail.getByRole('button', { name: '搜索对话', exact: true })
  expect(searchBtn.element().getAttribute('title')).toBeNull()
  await userEvent.hover(searchBtn)
  await expect
    .poll(() => document.querySelector('[data-slot="workspace-rail-tooltip-label"]')?.textContent)
    .toBe('搜索对话')
  await userEvent.keyboard('{Escape}')
  await expect.poll(() => document.querySelector('[data-slot="workspace-rail-tooltip"]')).toBeNull()

  // Web mode rail filters pinned conversations and persists scope while keeping the compose anchor stationary.
  await rail.getByRole('button', { name: '已置顶', exact: true }).click()
  expect(localStorage.getItem('ashore.sidebar-scope')).toBe('pinned')
  expect(railCompose.element().getBoundingClientRect().x).toBe(railComposeRect.x)
  expect(railCompose.element().getBoundingClientRect().y).toBe(railComposeRect.y)
  await expect.element(history.getByRole('button', { name: '置顶记录', exact: true })).toBeVisible()
  await expect
    .element(history.getByRole('button', { name: '今天对话一', exact: true }))
    .not.toBeInTheDocument()

  await rail.getByRole('button', { name: '全部对话', exact: true }).click()
  expect(localStorage.getItem('ashore.sidebar-scope')).toBeNull()

  // Collapsing the outer group containing the active conversation shows an aria-current="location" indicator.
  const pinnedToggle = history.getByRole('button', { name: '置顶', exact: true })
  expect(pinnedToggle.element().querySelector('.history-group-count')?.textContent).toBe('1')
  await pinnedToggle.click()
  await expect.element(pinnedToggle).toHaveAttribute('aria-expanded', 'false')
  await expect.element(pinnedToggle).toHaveAttribute('aria-current', 'location')

  // Collapse desktop panel: Web mounts the unified global topbar (no desktop utility buttons), topbar toggle & rail compose stay 0px stationary.
  const topBar = page.getByRole('banner')
  expect(document.querySelector('.desktop-window-bar')).toBeNull()
  await expect
    .element(topBar.getByRole('button', { name: '应用菜单', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(topBar.getByRole('button', { name: '窗口置顶', exact: true }))
    .not.toBeInTheDocument()
  const closeButton = topBar.getByRole('button', { name: '收起侧栏', exact: true })
  const beforeRect = closeButton.element().getBoundingClientRect()
  await closeButton.click()
  expect(localStorage.getItem('ashore.sidebar-collapsed')).toBe('1')
  expect(JSON.parse(localStorage.getItem('ashore.sidebar-groups') ?? '[]')).toEqual(['pinned'])
  await expect.element(rail).toBeVisible()
  const openButton = topBar.getByRole('button', { name: '展开侧栏', exact: true })
  const afterRect = openButton.element().getBoundingClientRect()
  expect(afterRect.x).toBe(beforeRect.x)
  expect(afterRect.y).toBe(beforeRect.y)
  expect(document.querySelector('[data-slot="workspace-rail-brand"] .ashore-mark')).not.toBeNull()
  expect(document.querySelector('[data-slot="app-topbar"] .header-new-chat')).toBeNull()
  const collapsedCompose = rail.getByRole('button', { name: '新建对话', exact: true })
  await expect.element(collapsedCompose).toBeVisible()
  const collapsedComposeRect = collapsedCompose.element().getBoundingClientRect()
  expect(collapsedComposeRect.x).toBe(railComposeRect.x)
  expect(collapsedComposeRect.y).toBe(railComposeRect.y)

  await firstView.unmount()

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers,
  })
  expect(document.querySelector('.app-shell')).toHaveClass('sidebar-collapsed')
  await expect
    .element(page.getByRole('navigation', { name: '空间导航', exact: true }))
    .toBeVisible()
  // Clicking a rail scope while collapsed expands the panel again.
  await page.getByRole('button', { name: '全部对话', exact: true }).click()
  expect(document.querySelector('.app-shell')).not.toHaveClass('sidebar-collapsed')
  await expect
    .element(page.getByRole('button', { name: '置顶', exact: true }))
    .toHaveAttribute('aria-expanded', 'false')
})

test('keeps the desktop collapse preference but discards the navigation drawer on resize', async () => {
  await renderApp({ viewport: { width: 840, height: 720 } })
  const shell = document.querySelector<HTMLElement>('[data-slot="app-shell"]')!
  const toggle = page.getByRole('banner').getByRole('button', { name: /侧栏/ })
  const drawer = page.getByRole('dialog', { name: '会话导航' })
  const rail = page.getByRole('complementary', { name: '会话侧栏' })
  const handle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
  const panel = document.querySelector<HTMLElement>('[data-slot="chat-panel"]')!
  const sidebarWidth = Number(handle.element().getAttribute('aria-valuenow'))
  expect(shell.hasAttribute('data-compact')).toBe(false)
  expect(rail.element().getBoundingClientRect().width).toBe(workspaceRailWidth + sidebarWidth)
  expect(panel.getBoundingClientRect().width).toBeGreaterThanOrEqual(560)
  await toggle.click()
  await page.viewport(825, 720)
  await expect.element(rail).not.toBeInTheDocument()
  expect(shell.hasAttribute('data-compact')).toBe(true)
  await toggle.click()
  await expect.element(drawer).toBeVisible()
  await page.viewport(1280, 720)
  await expect.element(drawer).not.toBeInTheDocument()
  await expect.element(rail).toBeVisible()
  expect(shell.hasAttribute('data-compact')).toBe(false)
  await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect.element(toggle).toHaveFocus()
  expect(rail.element().getBoundingClientRect().width).toBe(workspaceRailWidth)
  await page.viewport(720, 720)
  await expect.element(rail).not.toBeInTheDocument()
  await expect.element(drawer).not.toBeInTheDocument()
  expect(localStorage.getItem('ashore.sidebar-collapsed')).toBe('1')
  expect(localStorage.getItem('ashore.sidebar-width')).toBeNull()
})

test('renders minimalist right-slot multi-conversation status with zero layout shift, on-demand filter, and unread lifecycle', async () => {
  const runningChat = makeConversation('run-chat', '正在生成的会话', {
    activity: {
      status: 'running',
      runId: 'run-chat-run',
      updatedAt: daysAgoIso(0, 12),
      tool: 'edit_file',
      summary: 'App.tsx',
    },
  })
  const approvalChat = makeConversation('approval-chat', '待审批的会话', {
    activity: {
      status: 'waiting_approval',
      runId: 'approval-chat-run',
      updatedAt: daysAgoIso(0, 12),
      tool: 'delete_file',
      summary: 'notes.txt',
    },
  })
  const idleChat = makeConversation('idle-chat', '空闲历史会话', {
    activity: {
      status: 'completed',
      runId: 'idle-chat-run',
      updatedAt: daysAgoIso(0, 11),
    },
  })
  const conversations = [runningChat, approvalChat, idleChat]
  let runChatStatus: 'running' | 'completed' = 'running'
  const activityStream = createConversationActivityStream([
    { conversationId: runningChat.id, activity: runningChat.activity! },
    { conversationId: approvalChat.id, activity: approvalChat.activity! },
  ])

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers: [
      activityStream.handler,
      http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
      http.get('/api/v1/conversations/run-chat', () =>
        HttpResponse.json(makeSnapshot(runningChat, { runStatus: runChatStatus })),
      ),
      http.get('/api/v1/conversations/approval-chat', () =>
        HttpResponse.json(
          makeSnapshot(approvalChat, { runStatus: 'running', waitingApproval: true }),
        ),
      ),
      http.get('/api/v1/conversations/idle-chat', () => HttpResponse.json(makeSnapshot(idleChat))),
      http.get('/api/v1/runs/:id/events', ({ request }) => {
        const stream = new ReadableStream({
          start(controller) {
            request.signal.addEventListener(
              'abort',
              () => {
                try {
                  controller.close()
                } catch {
                  // Ignore already closed streams.
                }
              },
              { once: true },
            )
          },
        })
        return new HttpResponse(stream, {
          headers: { 'Content-Type': 'text/event-stream' },
        })
      }),
    ],
  })

  const rail = page.getByRole('navigation', { name: '空间导航', exact: true })
  const history = page.getByRole('navigation', { name: '对话列表', exact: true })

  // Running and waiting-approval conversations both stay visible simultaneously in place.
  await expect
    .element(history.getByRole('button', { name: '正在生成的会话', exact: true }))
    .toBeVisible()
  await expect
    .element(history.getByRole('button', { name: '待审批的会话', exact: true }))
    .toBeVisible()
  await expect
    .poll(() =>
      document
        .querySelector('.conversation-row[data-conversation-id="run-chat"] .conversation-status')
        ?.getAttribute('data-status'),
    )
    .toBe('running')
  await expect
    .poll(() =>
      document
        .querySelector(
          '.conversation-row[data-conversation-id="approval-chat"] .conversation-status',
        )
        ?.getAttribute('data-status'),
    )
    .toBe('waiting_approval')
  // Historical completed conversation produces zero false unread indicators.
  expect(
    document.querySelector(
      '.conversation-row[data-conversation-id="idle-chat"] .conversation-status',
    ),
  ).toBeNull()
  const expectOpaqueStatusDot = (container: Element, status: string) => {
    const dot = container.querySelector<HTMLElement>(`[data-status="${status}"]`)!
    expect(window.getComputedStyle(dot).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  }

  // Rail aggregates highest priority (waiting_approval > running) with an opaque computed dot fill.
  const allScopeBtn = rail.getByRole('button', { name: '全部对话', exact: true })
  await expect.element(allScopeBtn).toHaveAttribute('data-run-status', 'waiting_approval')
  expectOpaqueStatusDot(allScopeBtn.element(), 'waiting_approval')

  // Strict zero-shift geometry: identical left title alignment and identical single-line row height across all states.
  const titleRect = (id: string) =>
    document
      .querySelector<HTMLElement>(
        `.conversation-row[data-conversation-id="${id}"] [data-slot="conversation-title"]`,
      )!
      .getBoundingClientRect()
  const rowRect = (id: string) =>
    document
      .querySelector<HTMLElement>(`.conversation-row[data-conversation-id="${id}"]`)!
      .getBoundingClientRect()
  expect(Math.abs(titleRect('run-chat').left - titleRect('idle-chat').left)).toBe(0)
  expect(Math.abs(titleRect('approval-chat').left - titleRect('idle-chat').left)).toBe(0)
  expect(Math.abs(rowRect('run-chat').height - rowRect('idle-chat').height)).toBe(0)
  expect(Math.abs(rowRect('approval-chat').height - rowRect('idle-chat').height)).toBe(0)
  const historyEl = history.element() as HTMLElement
  expect(historyEl.scrollWidth).toBeLessThanOrEqual(historyEl.clientWidth)

  // On-demand status filter bar stays pinned above the scrollable list with zero horizontal shift when switching tabs.
  const filterGroup = page.getByRole('group', { name: '按会话状态筛选', exact: true })
  await expect.element(filterGroup).toBeVisible()
  expect(historyEl.contains(filterGroup.element())).toBe(false)
  const allFilterBtn = filterGroup.getByRole('button', { name: '全部', exact: true })
  const attentionFilterBtn = filterGroup.getByRole('button', { name: /待关注/ })
  const activeFilterBtn = filterGroup.getByRole('button', { name: /进行中/ })
  const allLeftBefore = allFilterBtn.element().getBoundingClientRect().left
  const allFilterLabelLeft = allFilterBtn
    .element()
    .querySelector('span')!
    .getBoundingClientRect().left
  const scopeTitleLeft = document
    .querySelector<HTMLElement>('[data-slot="sidebar-scope-title"]')!
    .getBoundingClientRect().left
  const attentionLeftBefore = attentionFilterBtn.element().getBoundingClientRect().left
  const activeLeftBefore = activeFilterBtn.element().getBoundingClientRect().left
  expect(Math.abs(allLeftBefore - rowRect('run-chat').left)).toBeLessThanOrEqual(1)
  expect(Math.abs(allFilterLabelLeft - scopeTitleLeft)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(allFilterLabelLeft - titleRect('run-chat').left)).toBeLessThanOrEqual(0.5)
  await attentionFilterBtn.click()
  await expect.element(attentionFilterBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(allFilterBtn).toHaveAttribute('aria-pressed', 'false')
  expect(
    Math.abs(attentionFilterBtn.element().getBoundingClientRect().left - attentionLeftBefore),
  ).toBeLessThan(0.5)
  expect(
    Math.abs(activeFilterBtn.element().getBoundingClientRect().left - activeLeftBefore),
  ).toBeLessThan(0.5)
  await expect
    .element(history.getByRole('button', { name: '待审批的会话', exact: true }))
    .toBeVisible()
  await expect
    .element(history.getByRole('button', { name: '空闲历史会话', exact: true }))
    .not.toBeInTheDocument()
  await activeFilterBtn.click()
  await expect.element(activeFilterBtn).toHaveAttribute('aria-pressed', 'true')
  await expect
    .element(history.getByRole('button', { name: '正在生成的会话', exact: true }))
    .toBeVisible()
  await expect
    .element(history.getByRole('button', { name: '待审批的会话', exact: true }))
    .toBeVisible()
  await allFilterBtn.click()
  await expect.element(allFilterBtn).toHaveAttribute('aria-pressed', 'true')

  // Minimum sidebar width keeps all 3 status filter chips on a single row without wrapping or overflowing.
  const resizeHandle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
  ;(resizeHandle.element() as HTMLElement).focus()
  await userEvent.keyboard('{Home}')
  await expect.element(resizeHandle).toHaveAttribute('aria-valuenow', '220')
  const filterGroupEl = filterGroup.element() as HTMLElement
  expect(filterGroupEl.scrollWidth).toBeLessThanOrEqual(filterGroupEl.clientWidth)
  const allTopMin = allFilterBtn.element().getBoundingClientRect().top
  expect(
    Math.abs(attentionFilterBtn.element().getBoundingClientRect().top - allTopMin),
  ).toBeLessThan(1)
  expect(Math.abs(activeFilterBtn.element().getBoundingClientRect().top - allTopMin)).toBeLessThan(
    1,
  )
  await userEvent.keyboard('{Enter}')
  await expect.element(resizeHandle).toHaveAttribute('aria-valuenow', '236')

  // Clicking a waiting-approval row and moving the pointer away keeps its status glyph visible (no sticky focus-within hiding).
  const approvalRow = history.getByRole('button', { name: '待审批的会话', exact: true })
  await approvalRow.click()
  await userEvent.hover(rail.getByRole('button', { name: '全部对话', exact: true }))
  const approvalStatusSlot = document.querySelector<HTMLElement>(
    '.conversation-row[data-conversation-id="approval-chat"] .conversation-status-slot',
  )!
  await expect.poll(() => window.getComputedStyle(approvalStatusSlot).opacity).toBe('1')

  // Switching to idle conversation keeps background statuses visible AND disables delete on background busy rows.
  await history.getByRole('button', { name: '空闲历史会话', exact: true }).click()
  expect(
    document
      .querySelector('.conversation-row[data-conversation-id="run-chat"] .conversation-status')
      ?.getAttribute('data-status'),
  ).toBe('running')
  const runRow = history.getByRole('button', { name: '正在生成的会话', exact: true })
  await userEvent.hover(runRow)
  const runStatusSlot = document.querySelector<HTMLElement>(
    '.conversation-row[data-conversation-id="run-chat"] .conversation-status-slot',
  )!
  await expect.poll(() => window.getComputedStyle(runStatusSlot).opacity).toBe('0')
  const runMenuButton = page.getByRole('button', {
    name: '更多操作：正在生成的会话',
    exact: true,
  })
  await runMenuButton.click()
  await expect
    .element(page.getByRole('menuitem', { name: '删除对话', exact: true }))
    .toHaveAttribute('aria-disabled', 'true')
  await userEvent.keyboard('{Escape}')

  // Collapsed group surfaces a single highest-priority status dot on the group header.
  const recentToggle = history.getByRole('button', { name: /对话/ }).first()
  await recentToggle.click()
  await expect.element(recentToggle).toHaveAttribute('data-group-status', 'waiting_approval')
  expectOpaqueStatusDot(recentToggle.element(), 'waiting_approval')
  await recentToggle.click()

  // Background transitions via SSE: running -> completed marks unread_done with 0px sibling Y-shift; approval -> null clears.
  const idleYBefore = rowRect('idle-chat').top
  runChatStatus = 'completed'
  activityStream.emitUpdate('run-chat', {
    status: 'completed',
    runId: 'run-chat-run',
    updatedAt: daysAgoIso(0, 13),
  })
  activityStream.emitUpdate('approval-chat', null)
  await expect
    .poll(() =>
      document
        .querySelector('.conversation-row[data-conversation-id="run-chat"] .conversation-status')
        ?.getAttribute('data-status'),
    )
    .toBe('unread_done')
  expect(Math.abs(rowRect('idle-chat').top - idleYBefore)).toBe(0)
  await expect.element(allScopeBtn).toHaveAttribute('data-run-status', 'unread_done')
  expectOpaqueStatusDot(allScopeBtn.element(), 'unread_done')

  // Clicking the unread conversation clears unread_done and removes the on-demand filter bar cleanly.
  await history.getByRole('button', { name: '正在生成的会话', exact: true }).click()
  await expect.poll(() => document.querySelector('.conversation-status')).toBeNull()
  await expect.element(filterGroup).not.toBeInTheDocument()
})

test('supports dual-rail project scoping, collision-free badges, project menus and solid desktop shell', async () => {
  const projects: Project[] = [
    {
      id: 'proj-proto',
      name: 'learn-electron-prototypes',
      workspaceName: 'learn-electron-prototypes',
    },
    { id: 'proj-electron', name: 'learn-electron', workspaceName: 'learn-electron' },
  ]
  const onEditProject = vi.fn()
  const conversations: Conversation[] = [
    makeConversation('pinned-proj', '置顶项目会话', {
      pinned: true,
      agent: { projectId: 'proj-electron', workspaceName: 'learn-electron' },
    }),
    makeConversation('electron-1', '主仓库会话', {
      agent: { projectId: 'proj-electron', workspaceName: 'learn-electron' },
    }),
    makeConversation('proto-1', '原型仓库会话', {
      agent: { projectId: 'proj-proto', workspaceName: 'learn-electron-prototypes' },
    }),
    makeConversation('general-1', '普通闲聊会话'),
  ]

  const openDraft = vi.fn<(project?: Project, options?: { reveal?: boolean }) => void>()

  function ProjectSidebarHarness() {
    const sidebar = useChatSidebar()
    const [collapsed, setCollapsed] = useState(false)
    const discardNewDraft = vi.fn().mockResolvedValue(undefined)
    const chat = {
      conversations,
      conversationStatuses: new Map(),
      statusAnnouncement: '',
      projects,
      selectedId: null,
      draftProject: projects[1],
      unsentNewDrafts: [
        {
          scope: 'project:proj-electron',
          projectId: 'proj-electron',
          text: '检查侧栏草稿槽',
          fileCount: 0,
        },
      ],
      loading: false,
      pending: false,
      active: false,
      sending: false,
      waitingApproval: false,
      pinOrderError: undefined,
      error: null,
      projectsEnabled: true,
      selectConversation: vi.fn(),
      openDraft,
      discardNewDraft,
      setPinned: vi.fn().mockResolvedValue(true),
      movePinned: vi.fn().mockResolvedValue(1),
      rename: vi.fn().mockResolvedValue(true),
      remove: vi.fn().mockResolvedValue(true),
    } as unknown as ChatController
    const { activeScope, activeProject } = deriveSidebarContext(chat, sidebar.scope)
    const badges = computeSmartProjectBadges(projects)

    return (
      <div
        className={
          collapsed
            ? 'app-shell sidebar-collapsed flex h-dvh min-w-0 flex-col overflow-clip'
            : 'app-shell flex h-dvh min-w-0 flex-col overflow-clip'
        }
        data-window-chrome="overlay"
      >
        <header data-slot="app-topbar" className="app-topbar">
          <div className="app-topbar-inner" />
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 overflow-clip">
          <aside className="sidebar-shell" aria-label="会话侧栏">
            <WorkspaceRail
              width={workspaceRailWidth}
              chat={chat}
              sidebar={sidebar}
              projectBadges={badges}
              inSettings={false}
              panelVisible={!collapsed}
              settingsHref="#/settings"
              searchAction={<button type="button" aria-label="搜索对话" />}
              onSelectScope={(next) => {
                sidebar.setScope(next)
                setCollapsed(false)
              }}
              onOpenSettings={vi.fn()}
              onOpenNewDraft={openDraft}
              onAddProject={vi.fn()}
              onEditProject={onEditProject}
            />
            <div
              className="desktop-sidebar-frame"
              data-collapsed={collapsed || undefined}
              style={{ '--panel-width': '240px' } as CSSProperties}
            >
              <div className="sidebar">
                <div className="sidebar-header">
                  <div className="sidebar-header-title">
                    <span className="sidebar-scope-title">
                      {activeProject
                        ? activeProject.name
                        : activeScope === 'general'
                          ? '普通对话'
                          : '全部对话'}
                    </span>
                  </div>
                </div>
                <ChatSidebar
                  chat={chat}
                  sidebar={sidebar}
                  hidden={false}
                  narrow={false}
                  visible={!collapsed}
                  onOpenDraft={(project) => openDraft(project)}
                  onNavigate={vi.fn()}
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
    )
  }

  await render(<ProjectSidebarHarness />)

  const rail = page.getByRole('navigation', { name: '空间导航', exact: true })
  const electronRailBtn = rail.getByRole('button', { name: 'learn-electron', exact: true })
  const protoRailBtn = rail.getByRole('button', { name: 'learn-electron-prototypes', exact: true })

  // Collision-free smart abbreviations on the left rail.
  expect(electronRailBtn.element().querySelector('.project-badge')?.textContent).toBe('LE')
  expect(protoRailBtn.element().querySelector('.project-badge')?.textContent).toBe('LP')

  // In 全部对话 view, project conversations show muted workspace origin labels without competing hue dots.
  const pinnedProjectRow = page.getByRole('button', { name: '置顶项目会话', exact: true })
  await expect.element(pinnedProjectRow).toBeVisible()
  const pinnedOrigin = pinnedProjectRow
    .element()
    .querySelector<HTMLElement>('.conversation-workspace')!
  expect(pinnedOrigin.textContent).toBe('learn-electron')
  expect(pinnedOrigin.getAttribute('data-hue')).toBeNull()
  await userEvent.hover(pinnedProjectRow)
  await expect.poll(() => window.getComputedStyle(pinnedOrigin).opacity).toBe('0')

  const initialComposeRect = rail
    .getByRole('button', { name: '新建对话', exact: true })
    .element()
    .getBoundingClientRect()

  // Clicking project icon scopes the context panel, updates rail compose target at 0px drift, and surfaces the live draft slot.
  await electronRailBtn.click()
  await expect.element(electronRailBtn).toHaveAttribute('aria-current', 'page')
  expect(document.querySelector('.sidebar-header .project-badge')).toBeNull()
  const projectCta = rail.getByRole('button', {
    name: '在「learn-electron」中新建对话',
    exact: true,
  })
  await expect.element(projectCta).toHaveAttribute('aria-current', 'page')
  await expect.element(projectCta).toHaveAttribute('data-active', 'true')
  expect(projectCta.element().getBoundingClientRect().x).toBe(initialComposeRect.x)
  expect(projectCta.element().getBoundingClientRect().y).toBe(initialComposeRect.y)
  await projectCta.click()
  expect(openDraft).toHaveBeenCalledWith(projects[1], { reveal: true })
  const draftRegion = page.getByRole('region', { name: '未发送草稿', exact: true })
  await expect.element(draftRegion).toBeVisible()
  await expect
    .element(
      draftRegion.getByRole('button', {
        name: '草稿（learn-electron）：检查侧栏草稿槽',
        exact: true,
      }),
    )
    .toHaveAttribute('aria-current', 'page')
  await expect.element(page.getByRole('button', { name: '主仓库会话', exact: true })).toBeVisible()
  await expect
    .element(page.getByRole('button', { name: '原型仓库会话', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(page.getByRole('button', { name: '普通闲聊会话', exact: true }))
    .not.toBeInTheDocument()
  // No redundant workspace origin label inside the project's own scope.
  expect(
    page
      .getByRole('button', { name: '主仓库会话', exact: true })
      .element()
      .querySelector('.conversation-workspace'),
  ).toBeNull()

  // The right-click menu opens the editor for the project it was invoked on.
  electronRailBtn
    .element()
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const projectMenu = page.getByRole('menu', {
    name: '项目菜单「learn-electron」',
    exact: true,
  })
  await expect.element(projectMenu).toBeVisible()
  await projectMenu.getByRole('menuitem', { name: '编辑项目', exact: true }).click()
  expect(onEditProject).toHaveBeenCalledWith(projects[1])
  await expect.element(projectMenu).not.toBeInTheDocument()
  electronRailBtn
    .element()
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  await userEvent.keyboard('{Escape}')
  await expect.element(projectMenu).not.toBeInTheDocument()
})

test('supports live draft slots, in-draft scope switching with text carry, and Omnibox @project zero-step send', async () => {
  const projects: Project[] = [
    { id: 'proj-electron', name: 'learn-electron', workspaceName: 'learn-electron' },
    { id: 'proj-icon', name: 'athena-icon', workspaceName: 'athena-icon' },
  ]
  const conversations: Conversation[] = [makeConversation('existing-1', '已有普通对话')]
  const snapshots = new Map<string, ConversationSnapshot>([
    ['existing-1', makeSnapshot(conversations[0]!)],
  ])
  const createdRequests: Array<{ message?: string; projectId?: string; draftId?: string }> = []
  let createdSeq = 0

  // Temporarily enable the project bridge on the shared platform object so projectsEnabled activates.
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
      viewport: { width: 1280, height: 760 },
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
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/:id', ({ params }) => {
          const snap = snapshots.get(String(params.id))
          if (!snap) return new HttpResponse(null, { status: 404 })
          return HttpResponse.json(snap)
        }),
        http.post('/api/v1/runs', async ({ request }) => {
          const body = (await request.json()) as {
            message?: string
            projectId?: string
            draftId?: string
          }
          createdRequests.push(body)
          const id = `conv-new-${++createdSeq}`
          const project = body.projectId
            ? projects.find((item) => item.id === body.projectId)
            : undefined
          const message = body.message ?? ''
          const conv = makeConversation(id, message || (project ? '新项目对话' : '新对话'), {
            ...(project
              ? { agent: { projectId: project.id, workspaceName: project.workspaceName } }
              : {}),
          })
          conversations.unshift(conv)
          snapshots.set(id, {
            conversation: conv,
            messages: [
              {
                id: `${id}-u`,
                role: 'user',
                content: message,
                createdAt: conv.createdAt,
                status: 'complete',
              },
              {
                id: `${id}-a`,
                role: 'assistant',
                content: project ? '已收到项目任务' : '已收到普通消息',
                createdAt: conv.updatedAt,
                status: 'complete',
              },
            ],
            run: {
              id: `${id}-run`,
              conversationId: id,
              status: 'completed',
              createdAt: conv.createdAt,
              updatedAt: conv.updatedAt,
            },
            sequence: 1,
          })
          return HttpResponse.json(
            {
              id: `${id}-run`,
              conversationId: id,
              status: 'completed',
              createdAt: conv.createdAt,
              updatedAt: conv.updatedAt,
            },
            { status: 202 },
          )
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    const input = page.getByRole('textbox', { name: '发送消息', exact: true })

    // 1. Open new ordinary draft from header compose button, type text, verify Live Draft Slot appears.
    await sidebar.getByRole('button', { name: '新建对话', exact: true }).click()
    await expect
      .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
      .toBeVisible()
    await expect.element(input).toHaveFocus()
    await input.fill('先记录一条跨空间草稿')

    const draftsSection = sidebar.getByRole('region', { name: '未发送草稿', exact: true })
    await expect.element(draftsSection).toBeVisible()
    await expect
      .element(
        draftsSection.getByRole('button', { name: '草稿：先记录一条跨空间草稿', exact: true }),
      )
      .toBeVisible()

    // 2. Switch scope in place on the empty draft page and carry text over cleanly.
    const scopeTrigger = page.getByRole('button', { name: '切换新对话归属空间', exact: true })
    await scopeTrigger.click()
    const scopeMenu = page.getByRole('menu', { name: '选择新对话归属', exact: true })
    await scopeMenu.getByRole('menuitemradio', { name: /learn-electron/ }).click()
    await expect
      .element(page.getByRole('heading', { name: '你想在项目里做什么？', exact: true }))
      .toBeVisible()
    await expect.element(input).toHaveValue('')
    await expect.element(page.getByText('已保留刚才在「普通对话」输入的文字')).toBeVisible()
    await page.getByRole('button', { name: '带入此空间', exact: true }).click()
    await expect.element(input).toHaveValue('先记录一条跨空间草稿')
    await expect
      .element(
        draftsSection.getByRole('button', {
          name: '草稿（learn-electron）：先记录一条跨空间草稿',
          exact: true,
        }),
      )
      .toBeVisible()
    await expect
      .element(
        draftsSection.getByRole('button', { name: '草稿：先记录一条跨空间草稿', exact: true }),
      )
      .not.toBeInTheDocument()

    // 3. Discard the draft via the Live Draft Slot and verify both input and slot clear.
    await sidebar.getByRole('button', { name: '清空「learn-electron」的草稿', exact: true }).click()
    await expect.element(input).toHaveValue('')
    await expect.element(draftsSection).not.toBeInTheDocument()

    // 4. Omnibox: open Ctrl+K, use `@` project completion and zero-step send to athena-icon.
    await sidebar.getByRole('button', { name: '已有普通对话', exact: true }).click()
    await page.getByRole('button', { name: '搜索对话', exact: true }).click()
    const palette = page.getByRole('dialog', { name: '对话搜索', exact: true })
    const combobox = palette.getByRole('combobox', { name: '搜索项目或对话', exact: true })
    await combobox.fill('@')
    await palette.getByRole('option', { name: /@AI · athena-icon/ }).click()
    await expect.element(palette).toBeVisible()
    await expect.element(combobox).toHaveValue('@AI ')
    await combobox.fill('@AI 检查矢量路径导出')
    await expect
      .element(
        palette.getByRole('option', { name: /直接向「athena-icon」提问：“检查矢量路径导出”/ }),
      )
      .toBeVisible()
    await userEvent.keyboard('{Enter}')

    await expect.element(palette).not.toBeInTheDocument()
    await expect.element(page.getByText('已收到项目任务', { exact: true })).toBeVisible()
    expect(createdRequests).toHaveLength(1)
    expect(createdRequests[0]?.projectId).toBe('proj-icon')
    expect(createdRequests[0]?.message).toBe('检查矢量路径导出')

    // 5. When the target space already holds an unsent draft, Omnibox appends instead of overwriting or auto-sending.
    await sidebar.getByRole('button', { name: '全部对话', exact: true }).click()
    await sidebar.getByRole('button', { name: '新建对话', exact: true }).click()
    await input.fill('原有未发草稿')
    await sidebar.getByRole('button', { name: '已有普通对话', exact: true }).click()
    await page.getByRole('button', { name: '搜索对话', exact: true }).click()
    await combobox.fill('追加一段新说明')
    await expect
      .element(palette.getByRole('option', { name: /追加到普通对话草稿继续编辑/ }))
      .toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(palette).not.toBeInTheDocument()
    await expect.element(input).toHaveValue('原有未发草稿\n\n追加一段新说明')
    expect(createdRequests).toHaveLength(1)
  } finally {
    mutablePlatform.projects = previousProjectsBridge
  }
})

test('shows stable light breadcrumb, inline title rename, and right-anchored action menu', async () => {
  const projects: Project[] = [
    { id: 'proj-electron', name: 'learn-electron', workspaceName: 'learn-electron' },
    { id: 'proj-icon', name: 'athena-icon', workspaceName: 'athena-icon' },
  ]
  let projChat = makeConversation('proj-chat', '前端侧栏改造', {
    agent: { projectId: 'proj-electron', workspaceName: 'learn-electron' },
  })
  const generalChat = makeConversation('general-chat', '普通闲聊记录')
  const conversations = [projChat, generalChat]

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
      viewport: { width: 1280, height: 760 },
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
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/proj-chat', () =>
          HttpResponse.json(makeSnapshot(projChat, { runStatus: 'running' })),
        ),
        http.get('/api/v1/conversations/general-chat', () =>
          HttpResponse.json(makeSnapshot(generalChat)),
        ),
        http.patch('/api/v1/conversations/:id', async ({ params, request }) => {
          const patch = (await request.json()) as { title?: string; pinned?: boolean }
          if (params.id === projChat.id) {
            projChat = {
              ...projChat,
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
            }
            conversations[0] = projChat
            return HttpResponse.json(projChat)
          }
          return HttpResponse.json(generalChat)
        }),
        http.get('/api/v1/runs/:id/events', ({ request }) => {
          const stream = new ReadableStream({
            start(controller) {
              request.signal.addEventListener(
                'abort',
                () => {
                  try {
                    controller.close()
                  } catch {
                    // Ignore already closed streams.
                  }
                },
                { once: true },
              )
            },
          })
          return new HttpResponse(stream, {
            headers: { 'Content-Type': 'text/event-stream' },
          })
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    const rail = sidebar.getByRole('navigation', { name: '空间导航', exact: true })
    const electronRailBtn = rail.getByRole('button', { name: 'learn-electron', exact: true })
    const iconRailBtn = rail.getByRole('button', { name: 'athena-icon', exact: true })
    const generalRailBtn = rail.getByRole('button', { name: '普通对话', exact: true })
    const composeBaseRect = rail
      .getByRole('button', { name: '新建对话', exact: true })
      .element()
      .getBoundingClientRect()

    // 1. Same project: sidebar header stays plain text with project menu on right while rail compose stays 0px stationary.
    await electronRailBtn.click()
    await expect.element(electronRailBtn).toHaveAttribute('aria-current', 'page')
    await expect.element(electronRailBtn).not.toHaveAttribute('data-session-scope')
    await expect.element(electronRailBtn).not.toHaveAttribute('data-scope-diverged')
    expect(document.querySelector('.sidebar-header .project-badge')).toBeNull()
    expect(document.querySelector('.sidebar-header .compose-button')).toBeNull()
    const projectComposeRect = rail
      .getByRole('button', { name: '在「learn-electron」中新建对话', exact: true })
      .element()
      .getBoundingClientRect()
    expect(projectComposeRect.x).toBe(composeBaseRect.x)
    expect(projectComposeRect.y).toBe(composeBaseRect.y)

    // Resizing and collapsing desktop sidebar keep the rail compose button at the exact same coordinates.
    const widthHandle = page.getByRole('separator', { name: '侧栏宽度', exact: true })
    widthHandle.element().focus()
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    const resizedComposeRect = rail
      .getByRole('button', { name: '在「learn-electron」中新建对话', exact: true })
      .element()
      .getBoundingClientRect()
    expect(resizedComposeRect.x).toBe(composeBaseRect.x)
    expect(resizedComposeRect.y).toBe(composeBaseRect.y)

    const topBar = page.getByRole('banner')
    await topBar.getByRole('button', { name: '收起侧栏', exact: true }).click()
    await expect
      .poll(() =>
        Math.round(
          document.querySelector<HTMLElement>('.desktop-sidebar-frame')!.getBoundingClientRect()
            .width,
        ),
      )
      .toBe(0)
    expect(document.querySelector('[data-slot="app-topbar"] .header-new-chat')).toBeNull()
    const collapsedComposeRect = rail
      .getByRole('button', { name: '在「learn-electron」中新建对话', exact: true })
      .element()
      .getBoundingClientRect()
    expect(collapsedComposeRect.x).toBe(composeBaseRect.x)
    expect(collapsedComposeRect.y).toBe(composeBaseRect.y)
    await topBar.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await expect
      .poll(() =>
        Math.round(
          document.querySelector<HTMLElement>('.desktop-sidebar-frame')!.getBoundingClientRect()
            .width,
        ),
      )
      .toBe(268)
    const electronHue = electronRailBtn
      .element()
      .querySelector('.project-badge')
      ?.getAttribute('data-hue')
    expect(
      document.querySelector('.sidebar-header .project-hue-dot')?.getAttribute('data-hue'),
    ).toBe(electronHue)
    expect(
      document.querySelector('[data-slot="app-topbar"] .project-context-chip .project-hue-dot'),
    ).toBeNull()
    expect(
      document
        .querySelector(
          '[data-slot="app-topbar"] .project-context-chip .project-badge.project-badge-xs',
        )
        ?.getAttribute('data-hue'),
    ).toBe(electronHue)
    await expect
      .element(page.getByRole('button', { name: '定位项目「learn-electron」', exact: true }))
      .not.toBeInTheDocument()

    // Global topbar keeps the title cluster dead-center at 50% across Web, macOS inset, and Windows overlay chrome.
    const appShellEl = document.querySelector<HTMLElement>('.app-shell')!
    const topBarEl = document.querySelector<HTMLElement>('[data-slot="app-topbar"]')!
    const topBarCenterEl = document.querySelector<HTMLElement>('[data-slot="app-topbar-center"]')!
    const assertCenteredAt50Percent = () => {
      const barRect = topBarEl.getBoundingClientRect()
      const centerRect = topBarCenterEl.getBoundingClientRect()
      const barMid = barRect.left + barRect.width / 2
      const centerMid = centerRect.left + centerRect.width / 2
      expect(Math.abs(centerMid - barMid)).toBeLessThanOrEqual(1)
    }
    assertCenteredAt50Percent()
    appShellEl.dataset.windowChrome = 'inset'
    assertCenteredAt50Percent()
    appShellEl.dataset.windowChrome = 'overlay'
    assertCenteredAt50Percent()
    delete appShellEl.dataset.windowChrome

    const titleLeftWhenSame = document
      .querySelector<HTMLElement>('[data-slot="app-topbar"] .chat-title')!
      .getBoundingClientRect().left
    const titleTriggerEl = document.querySelector<HTMLElement>(
      '[data-slot="app-topbar"] [data-slot="chat-title-trigger"]',
    )!
    const pencil = titleTriggerEl.querySelector('svg')!
    const titleText = titleTriggerEl.querySelector('#conversation-title-text')!
    const menu = topBarEl.querySelector('.chat-menu-trigger')!
    const titlePositions = () => [
      titleText.getBoundingClientRect().left,
      menu.getBoundingClientRect().left,
    ]
    await expect.poll(() => getComputedStyle(pencil).opacity).toBe('0')
    const idlePositions = titlePositions()
    await userEvent.hover(titleTriggerEl)
    await expect.poll(() => Number(getComputedStyle(pencil).opacity)).toBeGreaterThan(0.8)
    expect(titlePositions()).toEqual(idlePositions)

    const sidebarToggleBeforeRename = document
      .querySelector<HTMLElement>('[data-slot="sidebar-toggle"]')!
      .getBoundingClientRect()
    const inspectorToggleBeforeRename = document
      .querySelector<HTMLElement>('[data-slot="inspector-toggle"]')!
      .getBoundingClientRect()

    // 2. Cross-project browsing: sidebar header updates to plain text, topbar breadcrumb becomes clickable in place with 0px title jump.
    await iconRailBtn.click()
    expect(document.querySelector('.sidebar-header .project-badge')).toBeNull()
    expect(
      document.querySelector('.sidebar-header [data-slot="sidebar-scope-title"]')?.textContent,
    ).toBe('athena-icon')
    const locateProjectBtn = page.getByRole('button', {
      name: '定位项目「learn-electron」',
      exact: true,
    })
    await expect.element(locateProjectBtn).toBeVisible()
    expect(locateProjectBtn.element().querySelector('.project-hue-dot')).toBeNull()
    expect(
      locateProjectBtn
        .element()
        .querySelector('.project-badge.project-badge-xs')
        ?.getAttribute('data-hue'),
    ).toBe(electronHue)
    const titleLeftWhenDiverged = document
      .querySelector<HTMLElement>('[data-slot="app-topbar"] .chat-title')!
      .getBoundingClientRect().left
    expect(Math.abs(titleLeftWhenDiverged - titleLeftWhenSame)).toBeLessThanOrEqual(1)

    await locateProjectBtn.click()
    await expect.element(electronRailBtn).toHaveAttribute('aria-current', 'page')
    await expect.element(locateProjectBtn).not.toBeInTheDocument()

    // 3. Direct click-to-rename matches display height (0px jump), supports Escape cancel and Enter commit while keeping symmetric anchors fixed and title 50% centered.
    const titleHeightBeforeRename = titleTriggerEl.getBoundingClientRect().height
    await page.getByRole('button', { name: '重命名对话「前端侧栏改造」', exact: true }).click()
    const inlineInput = page.getByRole('textbox', { name: '对话标题', exact: true })
    await expect.element(inlineInput).toHaveFocus()
    expect(
      Math.abs(inlineInput.element().getBoundingClientRect().height - titleHeightBeforeRename),
    ).toBeLessThanOrEqual(1)
    await inlineInput.fill('取消掉的临时标题')
    await userEvent.keyboard('{Escape}')
    await expect.element(inlineInput).not.toBeInTheDocument()
    await expect
      .element(page.getByRole('heading', { name: '前端侧栏改造', exact: true }))
      .toBeVisible()

    const longRenamedTitle = '用于验证左右对称锚点不会因超长会话名称而移动的完整标题'
    await page.getByRole('button', { name: '重命名对话「前端侧栏改造」', exact: true }).click()
    await inlineInput.fill(longRenamedTitle)
    await userEvent.keyboard('{Enter}')
    await expect.element(inlineInput).not.toBeInTheDocument()
    await expect
      .element(page.getByRole('heading', { name: longRenamedTitle, exact: true }))
      .toBeVisible()
    assertCenteredAt50Percent()
    const sidebarToggleAfterRename = document
      .querySelector<HTMLElement>('[data-slot="sidebar-toggle"]')!
      .getBoundingClientRect()
    const inspectorToggleAfterRename = document
      .querySelector<HTMLElement>('[data-slot="inspector-toggle"]')!
      .getBoundingClientRect()
    expect(
      Math.abs(sidebarToggleAfterRename.left - sidebarToggleBeforeRename.left),
    ).toBeLessThanOrEqual(1)
    expect(
      Math.abs(inspectorToggleAfterRename.left - inspectorToggleBeforeRename.left),
    ).toBeLessThanOrEqual(1)

    // 4. Narrow viewports omit project name text and retain the compact abbreviation badge.
    await page.viewport(390, 760)
    await expect.element(locateProjectBtn).toBeVisible()
    expect(locateProjectBtn.element().querySelector('.project-badge')?.textContent).toBe('LE')
    expect(locateProjectBtn.element().querySelector('.project-hue-dot')).toBeNull()
    await page.viewport(1280, 760)

    // 5. Reverse divergence: open an ordinary chat (verify title text itself stays dead-center at 50%), then switch sidebar to a project.
    await generalRailBtn.click()
    await sidebar.getByRole('button', { name: '普通闲聊记录', exact: true }).click()
    await expect
      .element(page.getByRole('heading', { name: '普通闲聊记录', exact: true }))
      .toBeVisible()
    await expect
      .element(page.getByRole('button', { name: '定位「普通对话」', exact: true }))
      .not.toBeInTheDocument()
    const ordinaryTitleEl = document.querySelector<HTMLElement>(
      '[data-slot="app-topbar"] .chat-title',
    )!
    const assertOrdinaryTitleCentered = () => {
      const barRect = topBarEl.getBoundingClientRect()
      for (const element of [
        ordinaryTitleEl,
        ordinaryTitleEl.querySelector('#conversation-title-text')!,
      ]) {
        const rect = element.getBoundingClientRect()
        expect(
          Math.abs(rect.left + rect.width / 2 - (barRect.left + barRect.width / 2)),
        ).toBeLessThanOrEqual(1)
      }
    }
    assertOrdinaryTitleCentered()
    appShellEl.dataset.windowChrome = 'inset'
    assertOrdinaryTitleCentered()
    appShellEl.dataset.windowChrome = 'overlay'
    assertOrdinaryTitleCentered()
    delete appShellEl.dataset.windowChrome
    expect(topBarEl.querySelector('[data-slot="separator"]')).toBeNull()

    await iconRailBtn.click()
    const locateGeneralBtn = page.getByRole('button', { name: '定位「普通对话」', exact: true })
    await expect.element(locateGeneralBtn).toBeVisible()
    await locateGeneralBtn.click()
    await expect.element(generalRailBtn).toHaveAttribute('aria-current', 'page')
    await expect.element(locateGeneralBtn).not.toBeInTheDocument()
  } finally {
    mutablePlatform.projects = previousProjectsBridge
  }
})

test('removes a project from ProjectMenu on the rail/header and cleans up project draft and scope', async () => {
  const timestamp = '2026-12-08T12:00:00.000Z'
  let projects: Project[] = [
    {
      id: 'proj-menu-remove',
      name: 'Temp Sandbox',
      workspaceName: 'temp-sandbox',
      shortName: 'TS',
      color: 'slate',
    },
  ]
  const conversations: Conversation[] = [
    {
      id: 'keep-general',
      title: '日常记录',
      createdAt: timestamp,
      updatedAt: timestamp,
      pinned: false,
    },
  ]
  const mutablePlatform = platform as { projects?: Platform['projects'] }
  const previousProjectsBridge = mutablePlatform.projects
  mutablePlatform.projects = {
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:\\workspace\\temp-sandbox'),
  }

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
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
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/keep-general', () =>
          HttpResponse.json(makeSnapshot(conversations[0]!)),
        ),
        http.delete('/api/v1/projects/:id', ({ params }) => {
          projects = projects.filter((item) => item.id !== String(params.id))
          return new HttpResponse(null, { status: 204 })
        }),
      ],
    })

    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    const rail = sidebar.getByRole('navigation', { name: '空间导航', exact: true })
    await rail.getByRole('button', { name: 'Temp Sandbox', exact: true }).click()
    await rail.getByRole('button', { name: '在「Temp Sandbox」中新建对话', exact: true }).click()
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('待清理的项目草稿')

    // Trigger removal directly from sidebar header ProjectMenu.
    await sidebar.getByRole('button', { name: '项目菜单「Temp Sandbox」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「Temp Sandbox」', exact: true })
      .getByRole('menuitem', { name: '移除项目', exact: true })
      .click()

    const confirmDialog = page.getByRole('alertdialog', {
      name: '移除项目「Temp Sandbox」？',
      exact: true,
    })
    await expect.element(confirmDialog).toBeVisible()
    await expect
      .element(
        confirmDialog.getByText('将从 Ashore 移除该项目配置。本机目录中的文件不会被删除。', {
          exact: true,
        }),
      )
      .toBeVisible()
    await confirmDialog.getByRole('button', { name: '确认移除', exact: true }).click()

    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect
      .element(rail.getByRole('button', { name: 'Temp Sandbox', exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(rail.getByRole('button', { name: '全部对话', exact: true }))
      .toHaveAttribute('aria-current', 'page')
    await expect
      .element(sidebar.getByRole('button', { name: '日常记录', exact: true }))
      .toBeVisible()
  } finally {
    mutablePlatform.projects = previousProjectsBridge
  }
})

test('acts on non-active conversations via sidebar row menus, supports global shortcuts, and keeps narrow drawer open on scope switch', async () => {
  let conversations: Conversation[] = [
    {
      id: 'conv-second',
      title: '第二条会话',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:02:00.000Z',
      pinned: false,
    },
    {
      id: 'conv-first',
      title: '第一条会话',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:01:00.000Z',
      pinned: false,
    },
  ]

  await renderApp({
    viewport: { width: 1280, height: 760 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
      http.get('/api/v1/conversations/:id', ({ params }) => {
        const current = conversations.find((item) => item.id === String(params.id))!
        return HttpResponse.json(makeSnapshot(current))
      }),
      http.patch('/api/v1/conversations/:id', async ({ params, request }) => {
        const patch = (await request.json()) as { title?: string; pinned?: boolean }
        conversations = conversations.map((item) =>
          item.id === String(params.id)
            ? {
                ...item,
                ...(patch.title !== undefined ? { title: patch.title } : {}),
                ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
              }
            : item,
        )
        return HttpResponse.json(conversations.find((item) => item.id === String(params.id)))
      }),
      http.delete('/api/v1/conversations/:id', ({ params }) => {
        conversations = conversations.filter((item) => item.id !== String(params.id))
        return new HttpResponse(null, { status: 204 })
      }),
    ],
  })

  const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
  await sidebar.getByRole('button', { name: '第二条会话', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()

  // Row hover menu pins, renames, and deletes another conversation without switching away from the active one.
  const firstRow = sidebar.getByRole('button', { name: '第一条会话', exact: true })
  await firstRow.hover()
  const firstTrigger = sidebar.getByRole('button', { name: '更多操作：第一条会话', exact: true })
  await firstTrigger.click()
  const rowMenu = page.getByRole('menu', { name: '「第一条会话」的操作', exact: true })
  const renameItem = rowMenu.getByRole('menuitem', { name: '重命名', exact: true })
  const pinItem = rowMenu.getByRole('menuitem', { name: '置顶会话', exact: true })
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(renameItem).toHaveFocus()
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(pinItem).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await expect.element(rowMenu).not.toBeInTheDocument()
  await expect.element(firstTrigger).toHaveFocus()

  await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
  const pinnedFirst = sidebar.getByRole('button', { name: '第一条会话', exact: true })
  await expect.element(pinnedFirst).toHaveAttribute('aria-description', '已置顶')
  await expect.element(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()

  await pinnedFirst.hover()
  await sidebar.getByRole('button', { name: '更多操作：第一条会话', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  await page.getByRole('textbox', { name: '对话标题' }).fill('侧栏改名')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect.element(sidebar.getByRole('button', { name: '侧栏改名', exact: true })).toBeVisible()
  await expect.element(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()

  await sidebar.getByRole('button', { name: '侧栏改名', exact: true }).hover()
  await sidebar.getByRole('button', { name: '更多操作：侧栏改名', exact: true }).click()
  await page.getByRole('menuitem', { name: '删除对话', exact: true }).click()
  await page
    .getByRole('alertdialog', { name: '删除对话', exact: true })
    .getByRole('button', { name: '删除对话', exact: true })
    .click()
  await expect
    .element(sidebar.getByRole('button', { name: '侧栏改名', exact: true }))
    .not.toBeInTheDocument()
  await expect.element(page.getByRole('heading', { name: '第二条会话', exact: true })).toBeVisible()

  // Global shortcuts: Ctrl+K, Ctrl+B, Ctrl+Shift+O, Ctrl+,
  await userEvent.keyboard('{Control>}k{/Control}')
  const search = page.getByRole('combobox', { name: '搜索对话标题', exact: true })
  await expect.element(search).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await userEvent.keyboard('{Control>}b{/Control}')
  await expect.element(page.getByRole('button', { name: '展开侧栏', exact: true })).toHaveFocus()
  await userEvent.keyboard('{Control>}b{/Control}')
  await expect.element(page.getByRole('button', { name: '收起侧栏', exact: true })).toHaveFocus()
  await userEvent.keyboard('{Control>}{Shift>}O{/Shift}{/Control}')
  await expect
    .element(page.getByRole('heading', { name: '从哪里开始？', exact: true }))
    .toBeVisible()
  await userEvent.keyboard('{Control>},{/Control}')
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect.element(settingsDialog).toBeVisible()
  await settingsDialog.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect.element(settingsDialog).not.toBeInTheDocument()

  // Narrow drawer stays open when switching rail scopes.
  await page.viewport(390, 600)
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: '会话导航' })
  await expect.element(drawer).toBeVisible()
  await drawer.getByRole('button', { name: '已置顶', exact: true }).click()
  await expect.element(drawer).toBeVisible()
  await drawer.getByRole('button', { name: '全部对话', exact: true }).click()
  await expect.element(drawer).toBeVisible()
})
