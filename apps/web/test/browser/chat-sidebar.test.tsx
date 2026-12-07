import { useState, type CSSProperties } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { Conversation, ConversationSnapshot, Project } from '@/api'
import {
  ChatSidebar,
  computeSmartProjectBadges,
  deriveSidebarContext,
  useChatSidebar,
  WorkspaceRail,
  type ChatController,
} from '@/features/chat'
import { renderApp } from './harness'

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

  // Primary CTA and conversation rows share the 13px panel type scale; rail holds 52px icon buttons.
  const newChatStyle = window.getComputedStyle(
    sidebar.getByRole('button', { name: '新建对话', exact: true }).element(),
  )
  const rowStyle = window.getComputedStyle(
    history.getByRole('button', { name: '今天对话一', exact: true }).element(),
  )
  expect(rowStyle.fontSize).toBe(newChatStyle.fontSize)
  expect(newChatStyle.minHeight).toBe('34px')
  expect(rowStyle.minHeight).toBe('32px')
  expect(rail.element().getBoundingClientRect().width).toBe(52)

  // Web mode rail filters pinned conversations and persists scope.
  await rail.getByRole('button', { name: '已置顶', exact: true }).click()
  expect(localStorage.getItem('ashore.sidebar-scope')).toBe('pinned')
  await expect.element(history.getByRole('button', { name: '置顶记录', exact: true })).toBeVisible()
  await expect
    .element(history.getByRole('button', { name: '今天对话一', exact: true }))
    .not.toBeInTheDocument()

  await rail.getByRole('button', { name: '全部对话', exact: true }).click()
  expect(localStorage.getItem('ashore.sidebar-scope')).toBeNull()

  // Collapsing the outer group containing the active conversation shows an aria-current="location" indicator.
  const pinnedToggle = history.getByRole('button', { name: '置顶', exact: true })
  await pinnedToggle.click()
  await expect.element(pinnedToggle).toHaveAttribute('aria-expanded', 'false')
  await expect.element(pinnedToggle).toHaveAttribute('aria-current', 'location')

  // Collapse desktop panel: Web has no OS window bar, rail toggle stays 0px stationary, and 52px rail remains.
  expect(document.querySelector('.desktop-window-bar')).toBeNull()
  const closeButton = rail.getByRole('button', { name: '收起侧栏', exact: true })
  const beforeRect = closeButton.element().getBoundingClientRect()
  await closeButton.click()
  expect(localStorage.getItem('ashore.sidebar-collapsed')).toBe('1')
  expect(JSON.parse(localStorage.getItem('ashore.sidebar-groups') ?? '[]')).toEqual(['pinned'])
  await expect.element(rail).toBeVisible()
  const openButton = rail.getByRole('button', { name: '展开侧栏', exact: true })
  const afterRect = openButton.element().getBoundingClientRect()
  expect(afterRect.x).toBe(beforeRect.x)
  expect(afterRect.y).toBe(beforeRect.y)
  expect(document.querySelector('.workspace-rail-brand .ashore-mark')).not.toBeNull()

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

test('renders running and waiting-approval status in place and reflects status on the rail', async () => {
  const runningChat = makeConversation('run-chat', '正在生成的会话')
  const approvalChat = makeConversation('approval-chat', '待审批的会话')
  const idleChat = makeConversation('idle-chat', '空闲历史会话')
  const conversations = [runningChat, approvalChat, idleChat]

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
      http.get('/api/v1/conversations/run-chat', () =>
        HttpResponse.json(makeSnapshot(runningChat, { runStatus: 'running' })),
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
  // Running conversations stay in place in the list instead of jumping into a separate 进行中 group.
  await expect
    .element(history.getByRole('region', { name: '进行中', exact: true }))
    .not.toBeInTheDocument()
  await expect
    .element(history.getByRole('button', { name: '正在生成的会话', exact: true }))
    .toBeVisible()
  await expect.element(history.getByText('正在生成回复…', { exact: true })).toBeVisible()
  await expect
    .poll(() =>
      document
        .querySelector('.conversation-row[data-conversation-id="run-chat"] .conversation-status')
        ?.getAttribute('data-status'),
    )
    .toBe('running')
  await expect
    .element(rail.getByRole('button', { name: '全部对话', exact: true }))
    .toHaveAttribute('data-run-status', 'running')

  // Switching to a conversation waiting for tool approval shows in-place status + summary without reordering rows.
  await history.getByRole('button', { name: '待审批的会话', exact: true }).click()
  await expect
    .element(history.getByRole('button', { name: '待审批的会话', exact: true }))
    .toBeVisible()
  await expect.element(history.getByText('等待审批 · 删除文件', { exact: true })).toBeVisible()
  expect(document.querySelectorAll('[data-conversation-id="approval-chat"]')).toHaveLength(1)
  await expect
    .element(rail.getByRole('button', { name: '全部对话', exact: true }))
    .toHaveAttribute('data-run-status', 'waiting_approval')

  // Switching to an idle conversation clears in-place live indicators cleanly.
  await history.getByRole('button', { name: '空闲历史会话', exact: true }).click()
  await expect
    .element(history.getByText('等待审批 · 删除文件', { exact: true }))
    .not.toBeInTheDocument()
  expect(document.querySelector('.conversation-status')).toBeNull()
})

test('supports dual-rail project scoping, collision-free badges, project menus and Mica translucency', async () => {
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

  function ProjectSidebarHarness() {
    const sidebar = useChatSidebar()
    const [collapsed, setCollapsed] = useState(false)
    const chat = {
      conversations,
      projects,
      selectedId: null,
      draftProject: projects[1],
      loading: false,
      pending: false,
      active: false,
      sending: false,
      waitingApproval: false,
      pinOrderError: undefined,
      error: null,
      projectsEnabled: true,
      selectConversation: vi.fn(),
      openDraft: vi.fn(),
      setPinned: vi.fn().mockResolvedValue(true),
      movePinned: vi.fn().mockResolvedValue(1),
      rename: vi.fn().mockResolvedValue(true),
      remove: vi.fn().mockResolvedValue(true),
    } as unknown as ChatController
    const { activeScope, activeProject } = deriveSidebarContext(chat, sidebar.scope)
    const badges = computeSmartProjectBadges(projects)

    return (
      <div
        className={collapsed ? 'app-shell sidebar-collapsed' : 'app-shell'}
        data-window-chrome="overlay"
        data-window-material="mica"
      >
        <div className="desktop-window-bar" />
        <div className="app-shell-body">
          <aside className="sidebar-shell" aria-label="会话侧栏">
            <WorkspaceRail
              chat={chat}
              sidebar={sidebar}
              projectBadges={badges}
              inSettings={false}
              narrow={false}
              panelVisible={!collapsed}
              settingsHref="#/settings"
              searchAction={<button type="button" aria-label="搜索对话" />}
              onSelectScope={(next) => {
                sidebar.setScope(next)
                setCollapsed(false)
              }}
              onTogglePanel={() => setCollapsed((value) => !value)}
              onOpenSettings={vi.fn()}
              onOpenNewDraft={chat.openDraft}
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

  // In 全部对话 view, project conversations show workspace origin cues while keeping titles left-aligned.
  const pinnedProjectRow = page.getByRole('button', { name: '置顶项目会话', exact: true })
  await expect.element(pinnedProjectRow).toBeVisible()
  expect(pinnedProjectRow.element().querySelector('.conversation-workspace')?.textContent).toBe(
    'learn-electron',
  )

  // Clicking project icon scopes the context panel, switches CTA to the project draft, and avoids badge duplication in sidebar header.
  await electronRailBtn.click()
  await expect.element(electronRailBtn).toHaveAttribute('aria-current', 'page')
  expect(document.querySelector('.sidebar-header .project-badge')).toBeNull()
  const projectCta = page.getByRole('button', {
    name: '在「learn-electron」中新建对话',
    exact: true,
  })
  await expect.element(projectCta).toHaveAttribute('aria-current', 'page')
  await expect
    .poll(() => window.getComputedStyle(projectCta.element()).color)
    .toBe('rgb(255, 255, 255)')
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

  // Desktop window bar stays 32px translucent on Mica without business elements.
  const windowBarEl = document.querySelector<HTMLElement>('.desktop-window-bar')!
  expect(windowBarEl.getBoundingClientRect().height).toBe(32)
  expect(window.getComputedStyle(windowBarEl).backgroundColor).toMatch(/\/\s*0\.68\)|rgba\(/)

  // The right-click menu opens the editor for the project it was invoked on.
  electronRailBtn
    .element()
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const projectMenu = page.getByRole('dialog', {
    name: '项目菜单「learn-electron」',
    exact: true,
  })
  await expect.element(projectMenu).toBeVisible()
  await projectMenu.getByRole('button', { name: '编辑项目', exact: true }).click()
  expect(onEditProject).toHaveBeenCalledWith(projects[1])
  await expect.element(projectMenu).not.toBeInTheDocument()
  electronRailBtn
    .element()
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  await userEvent.keyboard('{Escape}')
  await expect.element(projectMenu).not.toBeInTheDocument()

  // Mica keeps both rail and panel translucent, and fine-pointer hover does not reflow row padding.
  const railEl = document.querySelector<HTMLElement>('.workspace-rail')!
  const sidebarEl = document.querySelector<HTMLElement>('.sidebar')!
  expect(window.getComputedStyle(railEl).backgroundColor).toMatch(/\/\s*0\.74\)|rgba\(/)
  expect(window.getComputedStyle(sidebarEl).backgroundColor).toMatch(/\/\s*0\.64\)|rgba\(/)

  const mainRow = page.getByRole('button', { name: '主仓库会话', exact: true })
  const idlePaddingEnd = window.getComputedStyle(mainRow.element()).paddingInlineEnd
  await userEvent.hover(mainRow)
  expect(window.getComputedStyle(mainRow.element()).paddingInlineEnd).toBe(idlePaddingEnd)
})
