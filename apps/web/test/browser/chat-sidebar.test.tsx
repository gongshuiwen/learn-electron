import type { CSSProperties } from 'react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { Conversation, ConversationSnapshot, Project } from '@/api'
import { ChatSidebar, useChatSidebar, type ChatController } from '@/features/chat'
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

test('persists sidebar and group collapse states, groups multi-day recent chats and unifies sidebar scale', async () => {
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

  // Top action, conversation row, and footer settings link share the same 13px / 32px desktop scale.
  const newChatStyle = window.getComputedStyle(
    sidebar.getByRole('button', { name: '新建对话', exact: true }).element(),
  )
  const footerSettingsStyle = window.getComputedStyle(
    sidebar.getByRole('link', { name: '设置', exact: true }).element(),
  )
  expect(footerSettingsStyle.fontSize).toBe(newChatStyle.fontSize)
  expect(footerSettingsStyle.minHeight).toBe(newChatStyle.minHeight)

  // Collapsing the outer group containing the active conversation shows an aria-current="location" indicator.
  const pinnedToggle = history.getByRole('button', { name: '置顶', exact: true })
  await pinnedToggle.click()
  await expect.element(pinnedToggle).toHaveAttribute('aria-expanded', 'false')
  await expect.element(pinnedToggle).toHaveAttribute('aria-current', 'location')

  // Collapse desktop sidebar and verify both sidebar and group collapse persist across remount.
  await sidebar.getByRole('button', { name: '收起侧栏', exact: true }).click()
  expect(localStorage.getItem('ashore.sidebar-collapsed')).toBe('1')
  expect(JSON.parse(localStorage.getItem('ashore.sidebar-groups') ?? '[]')).toEqual(['pinned'])

  await firstView.unmount()

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers,
  })
  expect(document.querySelector('.app-shell')).toHaveClass('sidebar-collapsed')
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  expect(document.querySelector('.app-shell')).not.toHaveClass('sidebar-collapsed')
  await expect
    .element(page.getByRole('button', { name: '置顶', exact: true }))
    .toHaveAttribute('aria-expanded', 'false')
})

test('shows subtle running and waiting-approval indicators on active rows and collapsed groups', async () => {
  const runningChat = makeConversation('run-chat', '正在生成的会话')
  const approvalChat = makeConversation('approval-chat', '待审批的会话')
  const conversations = [runningChat, approvalChat]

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

  const history = page.getByRole('navigation', { name: '对话列表', exact: true })
  const runningButton = history.getByRole('button', { name: '正在生成的会话', exact: true })
  await expect.element(runningButton).toBeVisible()
  await expect
    .poll(() =>
      document
        .querySelector('.conversation-row[data-conversation-id="run-chat"] .conversation-status')
        ?.getAttribute('data-status'),
    )
    .toBe('running')

  // Switching to a conversation waiting for tool approval reflects the attention state.
  const approvalButton = history.getByRole('button', { name: '待审批的会话', exact: true })
  await approvalButton.click()
  await expect
    .poll(() =>
      document
        .querySelector(
          '.conversation-row[data-conversation-id="approval-chat"] .conversation-status',
        )
        ?.getAttribute('data-status'),
    )
    .toBe('waiting_approval')

  // Collapsing the recent group propagates the waiting_approval status onto the group toggle.
  const recentToggle = history.getByRole('button', { name: '对话', exact: true })
  await recentToggle.click()
  await expect.element(recentToggle).toHaveAttribute('aria-current', 'location')
  await expect.element(recentToggle).toHaveAttribute('data-run-status', 'waiting_approval')
})

test('highlights non-empty project drafts, marks pinned project origin and keeps Mica surfaces translucent', async () => {
  const projects: Project[] = [
    { id: 'proj-alpha', name: 'Alpha Workspace' },
    { id: 'proj-beta', name: 'Beta Workspace' },
  ]
  const conversations: Conversation[] = [
    makeConversation('pinned-proj', '置顶项目会话', {
      pinned: true,
      agent: { projectId: 'proj-alpha', workspaceName: 'Alpha Workspace' },
    }),
    makeConversation('alpha-1', '项目内会话', {
      agent: { projectId: 'proj-alpha', workspaceName: 'Alpha Workspace' },
    }),
    makeConversation('beta-1', '第二个项目会话', {
      agent: { projectId: 'proj-beta', workspaceName: 'Beta Workspace' },
    }),
  ]

  function ProjectSidebarHarness() {
    const sidebar = useChatSidebar()
    const chat = {
      conversations,
      projects,
      selectedId: null,
      draftProject: projects[0],
      loading: false,
      pending: false,
      active: false,
      sending: false,
      waitingApproval: false,
      pinOrderError: undefined,
      error: null,
      createProject: vi.fn(),
      selectConversation: vi.fn(),
      openDraft: vi.fn(),
      setPinned: vi.fn().mockResolvedValue(true),
      movePinned: vi.fn().mockResolvedValue(1),
      rename: vi.fn().mockResolvedValue(true),
      remove: vi.fn().mockResolvedValue(true),
    } as unknown as ChatController

    return (
      <div className="app-shell" data-window-chrome="overlay" data-window-material="mica">
        <div className="desktop-sidebar-frame" style={{ '--rail-width': '240px' } as CSSProperties}>
          <aside className="sidebar">
            <ChatSidebar
              chat={chat}
              sidebar={sidebar}
              hidden={false}
              narrow={false}
              visible
              onOpen={vi.fn()}
              onNavigate={vi.fn()}
            />
          </aside>
        </div>
      </div>
    )
  }

  await render(<ProjectSidebarHarness />)

  // Non-empty project draft visibly highlights the project heading and '+' trigger.
  const alphaGroup = page.getByRole('group', { name: 'Alpha Workspace', exact: true })
  const alphaHeading = alphaGroup.element().querySelector<HTMLElement>('.project-heading')!
  expect(alphaHeading.dataset.draftCurrent).toBe('')
  expect(window.getComputedStyle(alphaHeading, '::before').content).not.toBe('none')
  await expect
    .element(
      alphaGroup.getByRole('button', { name: '在「Alpha Workspace」中新建对话', exact: true }),
    )
    .toHaveAttribute('aria-current', 'page')

  // Pinned project conversation displays origin cues without polluting its accessible name.
  const pinnedProjectRow = page.getByRole('button', { name: '置顶项目会话', exact: true })
  await expect.element(pinnedProjectRow).toBeVisible()
  expect(pinnedProjectRow.element().querySelector('.conversation-project-icon')).not.toBeNull()
  expect(pinnedProjectRow.element().querySelector('.conversation-workspace')?.textContent).toBe(
    'Alpha Workspace',
  )

  // Project conversation container shows a tree guide line and keeps translucent Mica selection variables.
  const projectList = alphaGroup.element().querySelector<HTMLElement>('.project-conversations')!
  expect(Number.parseFloat(window.getComputedStyle(projectList).borderInlineStartWidth)).toBe(1)

  const sidebarEl = document.querySelector<HTMLElement>('.sidebar')!
  const micaSelected = window
    .getComputedStyle(projectList)
    .getPropertyValue('--sidebar-selected')
    .trim()
  expect(micaSelected).toContain('transparent')

  // Hovering a conversation in desktop fine-pointer mode does not expand padding-inline-end (no text reflow jump).
  const betaRow = page.getByRole('button', { name: '第二个项目会话', exact: true })
  const idlePaddingEnd = window.getComputedStyle(betaRow.element()).paddingInlineEnd
  await userEvent.hover(betaRow)
  expect(window.getComputedStyle(betaRow.element()).paddingInlineEnd).toBe(idlePaddingEnd)
  expect(window.getComputedStyle(sidebarEl).backgroundColor).toMatch(/\/\s*0\.28\)|rgba\(/)
})
