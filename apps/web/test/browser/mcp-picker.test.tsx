import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Conversation, ConversationSnapshot, Project } from '@/api'
import { platform, type Platform } from '@/platform'
import {
  makeEndpoint,
  makeMcpServer,
  makeMcpServersState,
  makeMeta,
  makeModel,
  makeProvidersState,
  renderApp,
} from './harness'

const timestamp = '2026-12-08T10:00:00.000Z'

test('selects MCP servers in ordinary chat, patches existing conversation, recovers from 409 conflict, and preserves 28px composer alignment', async () => {
  const servers = [
    makeMcpServer('mcp-docs', {
      name: 'Docs MCP',
      status: 'connected',
      tools: [{ name: 'search_docs', description: '查询文档' }],
    }),
    makeMcpServer('mcp-local', {
      name: 'Local Tools',
      transport: {
        type: 'stdio',
        command: 'npx',
        args: ['-y', 'local-mcp'],
        hasEnv: false,
        envKeys: [],
      },
      status: 'idle',
    }),
    makeMcpServer('mcp-disabled', {
      name: 'Offline Server',
      enabled: false,
      status: 'disabled',
    }),
  ]

  const runRequests: Array<Record<string, unknown>> = []
  const followUpRequests: Array<Record<string, unknown>> = []
  const patchRequests: Array<Record<string, unknown>> = []
  const conversations: Conversation[] = []
  const snapshots = new Map<string, ConversationSnapshot>()
  let mcpReads = 0
  let failConflictOnce = true

  const selection = { instanceId: 'gw-1', modelId: 'gpt-5' }
  const endpoint = makeEndpoint('gw-1', {
    name: 'Gateway',
    models: [makeModel('gpt-5', { name: 'GPT-5' })],
  })

  await renderApp({
    viewport: { width: 1280, height: 720 },
    selection,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            model: { provider: 'Gateway', id: 'gpt-5' },
            selection,
            target: selection,
            capabilities: { tools: false, mcp: true, mcpStdio: true },
          }),
        ),
      ),
      http.get('/api/v1/model-providers', () =>
        HttpResponse.json(
          makeProvidersState({ defaultSelection: selection, instances: [endpoint] }),
        ),
      ),
      http.get('/api/v1/model', () =>
        HttpResponse.json({
          model: { provider: 'Gateway', id: 'gpt-5' },
          configured: true,
          selection,
          target: selection,
        }),
      ),
      http.get('/api/v1/mcp-servers', () => {
        mcpReads += 1
        return HttpResponse.json(
          makeMcpServersState({ enabled: true, stdioEnabled: true, servers }),
        )
      }),
      http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
      http.get('/api/v1/conversations/:id', ({ params }) => {
        const snap = snapshots.get(String(params.id))
        return snap ? HttpResponse.json(snap) : new HttpResponse(null, { status: 404 })
      }),
      http.patch('/api/v1/conversations/:id', async ({ params, request }) => {
        const body = (await request.json()) as { mcpServerIds?: string[] }
        patchRequests.push(body)
        const id = String(params.id)
        const current = conversations.find((item) => item.id === id)
        if (!current) return new HttpResponse(null, { status: 404 })
        const updated: Conversation = {
          ...current,
          ...(body.mcpServerIds !== undefined ? { mcpServerIds: body.mcpServerIds } : {}),
        }
        conversations.splice(
          conversations.findIndex((item) => item.id === id),
          1,
          updated,
        )
        const snap = snapshots.get(id)
        if (snap) snapshots.set(id, { ...snap, conversation: updated })
        return HttpResponse.json(updated)
      }),
      http.post('/api/v1/conversations/:id/runs', async ({ params, request }) => {
        const body = (await request.json()) as {
          message?: string
          expectedMcpServerIds?: string[]
        }
        followUpRequests.push(body)
        const id = String(params.id)
        if (failConflictOnce) {
          failConflictOnce = false
          const existing = snapshots.get(id)
          if (existing) {
            const synced: Conversation = {
              ...existing.conversation,
              mcpServerIds: ['mcp-docs'],
            }
            conversations.splice(
              conversations.findIndex((item) => item.id === synced.id),
              1,
              synced,
            )
            snapshots.set(synced.id, { ...existing, conversation: synced, sequence: 2 })
          }
          return HttpResponse.json(
            {
              error: {
                code: 'mcp_selection_changed',
                message: 'MCP 服务器选择已在其他窗口变更，请确认后重发。',
              },
            },
            { status: 409 },
          )
        }
        return HttpResponse.json(
          {
            id: `${id}-run-2`,
            conversationId: id,
            status: 'completed',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          { status: 202 },
        )
      }),
      http.post('/api/v1/runs', async ({ request }) => {
        const body = (await request.json()) as {
          conversationId?: string
          message?: string
          mcpServerIds?: string[]
        }
        runRequests.push(body)

        const id = body.conversationId ?? 'conv-mcp-1'
        const conv: Conversation = {
          id,
          title: body.message || 'MCP 对话',
          createdAt: timestamp,
          updatedAt: timestamp,
          pinned: false,
          mcpServerIds: body.mcpServerIds ?? ['mcp-docs'],
        }
        if (!conversations.some((item) => item.id === id)) conversations.unshift(conv)
        snapshots.set(id, {
          conversation: conv,
          messages: [
            {
              id: `${id}-u1`,
              role: 'user',
              content: body.message ?? '',
              createdAt: timestamp,
              status: 'complete',
            },
            {
              id: `${id}-a1`,
              role: 'assistant',
              content: '已通过 MCP 查到结果。',
              createdAt: timestamp,
              status: 'complete',
              toolSteps: [
                {
                  tool: 'mcp_tool',
                  path: '',
                  status: 'completed',
                  summary: '找到 1 篇文档',
                  mcp: {
                    serverId: 'mcp-docs',
                    serverName: 'Docs MCP',
                    toolName: 'search_docs',
                  },
                },
              ],
            },
          ],
          run: {
            id: `${id}-run`,
            conversationId: id,
            status: 'completed',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          sequence: 1,
        })
        return HttpResponse.json(
          {
            id: `${id}-run`,
            conversationId: id,
            status: 'completed',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          { status: 202 },
        )
      }),
    ],
  })

  await document.fonts.ready
  const mcpTrigger = page.getByRole('button', { name: 'MCP 服务器', exact: true })
  await expect.element(mcpTrigger).toBeVisible()
  expect(mcpReads).toBe(0)

  // Layout stability check: 28x28 icon-only MCP trigger aligned with sibling model trigger, zero horizontal overflow.
  const modelTriggerEl = page.getByRole('button', { name: '选择聊天模型', exact: true }).element()
  const mcpTriggerEl = mcpTrigger.element()
  expect(Math.round(mcpTriggerEl.getBoundingClientRect().height)).toBe(28)
  expect(Math.round(mcpTriggerEl.getBoundingClientRect().width)).toBe(28)
  expect(mcpTriggerEl.textContent?.trim()).toBe('')
  expect(mcpTriggerEl.querySelector('[data-slot="composer-trigger-chevron"]')).toBeNull()
  expect(Math.round(modelTriggerEl.getBoundingClientRect().height)).toBe(28)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
    document.documentElement.clientWidth,
  )

  await mcpTrigger.click()
  const menu = page.getByRole('dialog', { name: '本会话 MCP 服务器', exact: true })
  await expect.element(menu).toBeVisible()
  await expect.element(menu.getByRole('checkbox', { name: /Offline Server/ })).toBeDisabled()
  await menu.getByRole('checkbox', { name: /Docs MCP/ }).click()

  const activeTrigger = page.getByRole('button', { name: 'MCP（已选 1 个服务器）', exact: true })
  await expect.element(activeTrigger).toBeVisible()
  await expect.element(activeTrigger).toHaveTextContent('1')
  expect(Math.round(activeTrigger.element().getBoundingClientRect().height)).toBe(28)
  expect(activeTrigger.element().querySelector('[data-slot="composer-trigger-chevron"]')).toBeNull()

  await userEvent.keyboard('{Escape}')
  await expect.element(menu).not.toBeInTheDocument()
  await expect.element(activeTrigger).toHaveFocus()

  // Send first message on ordinary draft and assert mcpServerIds is forwarded.
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('查一下文档')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect.element(page.getByText('已通过 MCP 查到结果。', { exact: true })).toBeVisible()
  expect(runRequests[0]?.mcpServerIds).toEqual(['mcp-docs'])

  // Ordinary reply containing toolSteps disables regenerate button.
  await expect
    .element(page.getByRole('button', { name: '重新生成', exact: true }))
    .not.toBeInTheDocument()

  // Existing conversation toggle sends PATCH /api/v1/conversations/:id.
  await activeTrigger.click()
  await menu.getByRole('checkbox', { name: /Local Tools/ }).click()
  await expect
    .element(page.getByRole('button', { name: 'MCP（已选 2 个服务器）', exact: true }))
    .toBeVisible()
  expect(patchRequests[0]).toEqual({ mcpServerIds: ['mcp-docs', 'mcp-local'] })
  await userEvent.keyboard('{Escape}')

  // Follow-up send includes expectedMcpServerIds and syncs back on 409 mcp_selection_changed.
  await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('继续追问')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect
    .element(page.getByText('MCP 服务器选择已在其他窗口变更，请确认后重发。', { exact: true }))
    .toBeVisible()
  expect(followUpRequests[0]?.expectedMcpServerIds).toEqual(['mcp-docs', 'mcp-local'])
  await expect
    .element(page.getByRole('button', { name: 'MCP（已选 1 个服务器）', exact: true }))
    .toBeVisible()

  // Narrow viewport maintains composer height alignment and avoids horizontal overflow.
  await page.viewport(390, 720)
  const narrowMcpRect = page
    .getByRole('button', { name: 'MCP（已选 1 个服务器）', exact: true })
    .element()
    .getBoundingClientRect()
  const narrowModelRect = page
    .getByRole('button', { name: '选择聊天模型', exact: true })
    .element()
    .getBoundingClientRect()
  expect(Math.round(narrowMcpRect.height)).toBe(Math.round(narrowModelRect.height))
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
    document.documentElement.clientWidth,
  )
  await page.viewport(1280, 720)
})

test('inherits project default MCP servers on project drafts, supports explicit empty override, and updates project defaults in ProjectDialog', async () => {
  const servers = [
    makeMcpServer('mcp-docs', { name: 'Docs MCP', status: 'connected' }),
    makeMcpServer('mcp-local', { name: 'Local Tools', status: 'idle' }),
  ]
  const projects: Project[] = [
    {
      id: 'proj-1',
      name: 'learn-electron',
      workspaceName: 'learn-electron',
      mcpServerIds: ['mcp-docs'],
    },
  ]
  const runRequests: Array<Record<string, unknown>> = []
  const projectPatches: Array<Record<string, unknown>> = []

  const mutablePlatform = platform as { projects?: Platform['projects'] }
  const previousProjectsBridge = mutablePlatform.projects
  mutablePlatform.projects = {
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:/workspace/learn-electron'),
  }

  try {
    await renderApp({
      viewport: { width: 1280, height: 760 },
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              engine: 'mock',
              capabilities: { tools: true, editFiles: true, runCommands: true, mcp: true },
            }),
          ),
        ),
        http.get('/api/v1/mcp-servers', () =>
          HttpResponse.json(makeMcpServersState({ enabled: true, stdioEnabled: true, servers })),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json(projects)),
        http.patch('/api/v1/projects/:id', async ({ params, request }) => {
          const body = (await request.json()) as { mcpServerIds?: string[] }
          projectPatches.push(body)
          const idx = projects.findIndex((item) => item.id === params.id)
          if (idx < 0) return new HttpResponse(null, { status: 404 })
          projects[idx] = { ...projects[idx]!, ...body }
          return HttpResponse.json(projects[idx])
        }),
        http.post('/api/v1/runs', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          runRequests.push(body)
          return HttpResponse.json(
            {
              id: 'run-proj-1',
              conversationId: 'conv-proj-1',
              status: 'completed',
              createdAt: timestamp,
              updatedAt: timestamp,
            },
            { status: 202 },
          )
        }),
        http.get('/api/v1/conversations/conv-proj-1', () =>
          HttpResponse.json({
            conversation: {
              id: 'conv-proj-1',
              title: '项目检查',
              createdAt: timestamp,
              updatedAt: timestamp,
              pinned: false,
              agent: { projectId: 'proj-1', workspaceName: 'learn-electron' },
              mcpServerIds: [],
            },
            messages: [
              {
                id: 'u-1',
                role: 'user',
                content: '无需外部 MCP',
                createdAt: timestamp,
                status: 'complete',
              },
              {
                id: 'a-1',
                role: 'assistant',
                content: '已完成项目检查。',
                createdAt: timestamp,
                status: 'complete',
              },
            ],
            run: {
              id: 'run-proj-1',
              conversationId: 'conv-proj-1',
              status: 'completed',
              createdAt: timestamp,
              updatedAt: timestamp,
            },
            sequence: 1,
          }),
        ),
      ],
    })

    // Switch welcome draft to project learn-electron via scope selector.
    await page.getByRole('button', { name: '切换新对话归属空间', exact: true }).click()
    await page
      .getByRole('menu', { name: '选择新对话归属', exact: true })
      .getByRole('menuitemradio', { name: /learn-electron/ })
      .click()

    // Draft automatically inherits project default mcpServerIds: ['mcp-docs'].
    const inheritedTrigger = page.getByRole('button', {
      name: 'MCP（已选 1 个服务器）',
      exact: true,
    })
    await expect.element(inheritedTrigger).toBeVisible()

    // Explicit clear sets empty override [] and exposes "恢复项目默认".
    await inheritedTrigger.click()
    const menu = page.getByRole('dialog', { name: '本会话 MCP 服务器', exact: true })
    await menu.getByRole('button', { name: '清空', exact: true }).click()
    await expect
      .element(menu.getByRole('button', { name: '恢复项目默认', exact: true }))
      .toBeVisible()
    await userEvent.keyboard('{Escape}')

    // Sending project draft forwards explicit mcpServerIds: [].
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('无需外部 MCP')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await expect.element(page.getByText('已完成项目检查。', { exact: true })).toBeVisible()
    expect(runRequests[0]?.projectId).toBe('proj-1')
    expect(runRequests[0]?.mcpServerIds).toEqual([])

    // Edit project in ProjectDialog and add Local Tools to default MCP servers.
    const sidebar = page.getByRole('complementary', { name: '会话侧栏', exact: true })
    await sidebar.getByRole('button', { name: 'learn-electron', exact: true }).click()
    await sidebar.getByRole('button', { name: '项目菜单「learn-electron」', exact: true }).click()
    await page
      .getByRole('menu', { name: '项目菜单「learn-electron」', exact: true })
      .getByRole('menuitem', { name: '编辑项目', exact: true })
      .click()
    const editDialog = page.getByRole('dialog', { name: '编辑项目', exact: true })
    await expect.element(editDialog).toBeVisible()
    await editDialog.getByRole('tab', { name: /MCP/ }).click()
    await expect.element(editDialog.getByRole('checkbox', { name: /Docs MCP/ })).toBeChecked()
    await editDialog.getByRole('checkbox', { name: /Local Tools/ }).click()
    await editDialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect.element(editDialog).not.toBeInTheDocument()
    expect(projectPatches[0]).toEqual({ mcpServerIds: ['mcp-docs', 'mcp-local'] })
  } finally {
    mutablePlatform.projects = previousProjectsBridge
  }
})

test('shows empty MCP guide link in composer popover that opens settings add-MCP form', async () => {
  const selection = { instanceId: 'gw-1', modelId: 'gpt-5' }
  const endpoint = makeEndpoint('gw-1', {
    name: 'Gateway',
    models: [makeModel('gpt-5', { name: 'GPT-5' })],
  })

  await renderApp({
    viewport: { width: 1280, height: 720 },
    selection,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            model: { provider: 'Gateway', id: 'gpt-5' },
            selection,
            target: selection,
            capabilities: { tools: false, mcp: true, mcpStdio: true },
          }),
        ),
      ),
      http.get('/api/v1/model-providers', () =>
        HttpResponse.json(
          makeProvidersState({ defaultSelection: selection, instances: [endpoint] }),
        ),
      ),
      http.get('/api/v1/model', () =>
        HttpResponse.json({
          model: { provider: 'Gateway', id: 'gpt-5' },
          configured: true,
          selection,
          target: selection,
        }),
      ),
      http.get('/api/v1/mcp-servers', () =>
        HttpResponse.json(makeMcpServersState({ enabled: true, stdioEnabled: true, servers: [] })),
      ),
    ],
  })

  await page.getByRole('button', { name: 'MCP 服务器', exact: true }).click()
  const menu = page.getByRole('dialog', { name: '本会话 MCP 服务器', exact: true })
  await expect.element(menu.getByText('尚未配置 MCP 服务器', { exact: true })).toBeVisible()
  await menu.getByRole('link', { name: '前往设置添加 MCP', exact: true }).click()

  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await expect.element(settingsDialog).toBeVisible()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '添加服务器', exact: true, level: 1 }))
    .toBeVisible()
})
