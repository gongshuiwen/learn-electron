import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { McpServerView, SaveMcpServerRequest } from '@/api'
import { makeMcpServer, makeMcpServersState, makeMeta, renderApp } from './harness'

test('creates an HTTP MCP server with validation and secret headers, tests tools, and toggles a tool without resending secrets', async () => {
  const createdRequests: SaveMcpServerRequest[] = []
  const updatedRequests: SaveMcpServerRequest[] = []
  let servers: McpServerView[] = []

  await renderApp({
    viewport: { width: 1280, height: 720 },
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: false, mcp: true, mcpStdio: true } })),
      ),
      http.get('/api/v1/mcp-servers', () =>
        HttpResponse.json(makeMcpServersState({ enabled: true, stdioEnabled: true, servers })),
      ),
      http.post('/api/v1/mcp-servers', async ({ request }) => {
        const body = (await request.json()) as SaveMcpServerRequest
        createdRequests.push(body)
        const transport =
          body.transport.type === 'http'
            ? {
                type: 'http' as const,
                url: body.transport.url,
                hasHeaders: Boolean(
                  body.transport.headers && Object.keys(body.transport.headers).length > 0,
                ),
                headerNames: body.transport.headers ? Object.keys(body.transport.headers) : [],
              }
            : {
                type: 'stdio' as const,
                command: body.transport.command,
                args: body.transport.args ?? [],
                ...(body.transport.cwd ? { cwd: body.transport.cwd } : {}),
                hasEnv: Boolean(body.transport.env && Object.keys(body.transport.env).length > 0),
                envKeys: body.transport.env ? Object.keys(body.transport.env) : [],
              }
        const created = makeMcpServer('mcp-docs', {
          name: body.name,
          ...(body.description !== undefined ? { description: body.description } : {}),
          enabled: body.enabled ?? true,
          transport,
          timeoutSeconds: body.timeoutSeconds ?? 60,
          approvalPolicy: body.approvalPolicy ?? 'always',
          disabledTools: body.disabledTools ?? [],
          status: 'idle',
          tools: [],
        })
        servers = [...servers, created]
        return HttpResponse.json(
          makeMcpServersState({ enabled: true, stdioEnabled: true, servers }),
          { status: 201 },
        )
      }),
      http.post('/api/v1/mcp-servers/:id/test', ({ params }) => {
        servers = servers.map((server) => {
          if (server.id !== params.id) return server
          const { lastError: _, ...rest } = server
          return {
            ...rest,
            status: 'connected',
            tools: [
              {
                name: 'search_docs',
                title: '搜索文档',
                description: '按关键字查询内部知识库',
                annotations: { readOnlyHint: true },
              },
              {
                name: 'purge_cache',
                description: '清空远程缓存索引',
                annotations: { destructiveHint: true },
              },
            ],
          }
        })
        const updated = servers.find((server) => server.id === params.id)!
        return HttpResponse.json(updated)
      }),
      http.patch('/api/v1/mcp-servers/:id', async ({ params, request }) => {
        const body = (await request.json()) as SaveMcpServerRequest
        updatedRequests.push(body)
        servers = servers.map((server) =>
          server.id === params.id
            ? {
                ...server,
                revision: server.revision + 1,
                name: body.name,
                enabled: body.enabled ?? server.enabled,
                timeoutSeconds: body.timeoutSeconds ?? server.timeoutSeconds,
                approvalPolicy: body.approvalPolicy ?? server.approvalPolicy,
                disabledTools: body.disabledTools ?? server.disabledTools,
              }
            : server,
        )
        return HttpResponse.json(
          makeMcpServersState({ enabled: true, stdioEnabled: true, servers }),
        )
      }),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })
  await nav.getByRole('link', { name: 'MCP', exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('heading', { name: 'MCP', exact: true, level: 1 }))
    .toBeInTheDocument()
  await expect.element(settingsDialog.getByText('还没有 MCP 服务器', { exact: true })).toBeVisible()

  await settingsDialog.getByRole('button', { name: '添加 MCP 服务器', exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '添加服务器', exact: true, level: 1 }))
    .toBeVisible()

  // Empty name validation focuses name field without shifting subsequent controls.
  const fieldOffset = () => {
    const name = document.getElementById('setting-mcp-name')!.getBoundingClientRect()
    const desc = document.getElementById('setting-mcp-description')!.getBoundingClientRect()
    return desc.top - name.top
  }
  const idleOffset = fieldOffset()
  const saveBtn = settingsDialog.getByRole('button', { name: '保存服务器', exact: true })
  await saveBtn.click()
  await expect.element(settingsDialog.getByText('请输入服务器名称', { exact: true })).toBeVisible()
  await expect
    .element(settingsDialog.getByRole('textbox', { name: '名称', exact: true }))
    .toHaveFocus()
  expect(fieldOffset()).toBe(idleOffset)

  await settingsDialog.getByRole('textbox', { name: '名称', exact: true }).fill('文档知识库')
  await settingsDialog
    .getByRole('textbox', { name: 'HTTP 地址', exact: true })
    .fill('https://docs.example.com/mcp')

  // Valid Authorization header stays masked by default and can toggle visibility.
  await settingsDialog.getByRole('button', { name: '添加请求头', exact: true }).click()
  const headerKey = settingsDialog.getByRole('textbox', { name: '自定义请求头名称 1', exact: true })
  const headerVal = settingsDialog.getByLabelText('自定义请求头值 1', { exact: true })
  await headerKey.fill('Authorization')
  await headerVal.fill('Bearer test-mcp-secret-999')
  expect((headerVal.element() as HTMLInputElement).type).toBe('password')
  await settingsDialog.getByRole('button', { name: '显示自定义请求头值 1', exact: true }).click()
  expect((headerVal.element() as HTMLInputElement).type).toBe('text')
  await settingsDialog.getByRole('button', { name: '隐藏自定义请求头值 1', exact: true }).click()
  expect((headerVal.element() as HTMLInputElement).type).toBe('password')

  await saveBtn.click()
  // Detail view displays redacted header key name without exposing the secret value anywhere in DOM.
  await expect
    .element(settingsDialog.getByRole('heading', { name: '文档知识库', exact: true, level: 1 }))
    .toBeVisible()
  expect(createdRequests).toHaveLength(1)
  expect(createdRequests[0]?.transport).toEqual({
    type: 'http',
    url: 'https://docs.example.com/mcp',
    headers: { Authorization: 'Bearer test-mcp-secret-999' },
  })
  await expect
    .element(settingsDialog.getByText('请求头：Authorization', { exact: true }))
    .toBeVisible()
  expect(document.body.textContent).not.toContain('test-mcp-secret-999')

  // Test connection populates tool catalog with read-only / destructive badges.
  await settingsDialog.getByRole('button', { name: '测试连接', exact: true }).click()
  await expect
    .element(settingsDialog.getByText('连接正常，已获取 2 个工具', { exact: true }))
    .toBeVisible()
  await expect.element(settingsDialog.getByText('search_docs', { exact: true })).toBeVisible()
  await expect.element(settingsDialog.getByText('只读', { exact: true })).toBeVisible()
  await expect.element(settingsDialog.getByText('破坏性', { exact: true })).toBeVisible()

  // Toggling a tool sends PATCH with disabledTools and omits headers to keep stored secrets.
  await settingsDialog.getByRole('switch', { name: '禁用工具 purge_cache', exact: true }).click()
  await expect
    .element(settingsDialog.getByText('已禁用工具 purge_cache', { exact: true }))
    .toBeVisible()
  expect(updatedRequests).toHaveLength(1)
  expect(updatedRequests[0]?.disabledTools).toEqual(['purge_cache'])
  expect(
    updatedRequests[0]?.transport.type === 'http' ? updatedRequests[0].transport.headers : 'wrong',
  ).toBeUndefined()
})

test('guards unsaved MCP form edits with DiscardChangesDialog and confirms server deletion', async () => {
  let servers: McpServerView[] = [
    makeMcpServer('mcp-docs', {
      name: '文档知识库',
      transport: {
        type: 'http',
        url: 'https://docs.example.com/mcp',
        hasHeaders: true,
        headerNames: ['Authorization'],
      },
      status: 'connected',
    }),
  ]

  await renderApp({
    viewport: { width: 1280, height: 720 },
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: false, mcp: true, mcpStdio: true } })),
      ),
      http.get('/api/v1/mcp-servers', () =>
        HttpResponse.json(makeMcpServersState({ enabled: true, stdioEnabled: true, servers })),
      ),
      http.patch('/api/v1/mcp-servers/:id', async ({ params, request }) => {
        const body = (await request.json()) as SaveMcpServerRequest
        servers = servers.map((server) =>
          server.id === params.id
            ? { ...server, revision: server.revision + 1, enabled: body.enabled ?? server.enabled }
            : server,
        )
        return HttpResponse.json(
          makeMcpServersState({ enabled: true, stdioEnabled: true, servers }),
        )
      }),
      http.post('/api/v1/mcp-servers/:id/reconnect', ({ params }) => {
        const updated = servers.find((server) => server.id === params.id)!
        return HttpResponse.json(updated)
      }),
      http.delete('/api/v1/mcp-servers/:id', ({ params }) => {
        servers = servers.filter((server) => server.id !== params.id)
        return HttpResponse.json(
          makeMcpServersState({ enabled: true, stdioEnabled: true, servers }),
        )
      }),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('link', { name: 'MCP', exact: true })
    .click()

  // Toggling server switch updates footer notice without shifting list rows.
  await expect
    .element(settingsDialog.getByRole('button', { name: '查看 文档知识库', exact: true }))
    .toBeVisible()
  const serverRow = document.getElementById('mcp-row-mcp-docs')!
  const rowTopBefore = serverRow.getBoundingClientRect().top
  await settingsDialog.getByRole('switch', { name: '停用 文档知识库', exact: true }).click()
  await expect
    .element(settingsDialog.getByText('已停用「文档知识库」', { exact: true }))
    .toBeVisible()
  expect(serverRow.getBoundingClientRect().top).toBe(rowTopBefore)
  await settingsDialog.getByRole('switch', { name: '启用 文档知识库', exact: true }).click()
  await expect
    .element(settingsDialog.getByText('已启用「文档知识库」', { exact: true }))
    .toBeVisible()
  expect(serverRow.getBoundingClientRect().top).toBe(rowTopBefore)

  // Clicking the trailing chevron edge enters detail view without toggling the inline switch.
  const rowRect = serverRow.getBoundingClientRect()
  await userEvent.click(serverRow, {
    position: { x: Math.max(4, rowRect.width - 10), y: rowRect.height / 2 },
  })
  await expect
    .element(settingsDialog.getByRole('heading', { name: '文档知识库', exact: true, level: 1 }))
    .toBeVisible()
  expect(servers[0]?.enabled).toBe(true)

  // Reconnect button lives inside the detail summary card and updates the persistent footer.
  await settingsDialog.getByRole('button', { name: '重连', exact: true }).click()
  await expect
    .element(settingsDialog.getByText('重连成功，已刷新 0 个工具', { exact: true }))
    .toBeVisible()

  // Unsaved edits in 连接配置 tab trigger DiscardChangesDialog on switching back to 工具列表 tab.
  const mcpConfigTab = settingsDialog.getByRole('tab', { name: '连接配置', exact: true })
  const mcpToolsTab = settingsDialog.getByRole('tab', { name: /^工具列表/ })
  await mcpConfigTab.click()
  const nameInput = settingsDialog.getByRole('textbox', { name: '名称', exact: true })
  await nameInput.fill('文档知识库（草稿）')
  await mcpToolsTab.click()
  const discardDialog = page.getByRole('alertdialog', { name: '放弃未保存的更改？', exact: true })
  await expect.element(discardDialog).toBeVisible()
  await discardDialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect.element(nameInput).toHaveValue('文档知识库（草稿）')

  await mcpToolsTab.click()
  await discardDialog.getByRole('button', { name: '放弃更改', exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '文档知识库', exact: true, level: 1 }))
    .toBeVisible()
  await expect.element(mcpToolsTab).toHaveAttribute('aria-selected', 'true')

  // Deleting server requires confirmation modal and returns to list.
  await mcpConfigTab.click()
  await settingsDialog.getByRole('button', { name: '删除 MCP 服务器', exact: true }).click()
  const deleteDialog = page.getByRole('alertdialog', { name: '删除「文档知识库」？', exact: true })
  await expect.element(deleteDialog).toBeVisible()
  await deleteDialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect.element(deleteDialog).not.toBeInTheDocument()
  await expect
    .element(settingsDialog.getByText('已删除「文档知识库」', { exact: true }))
    .toBeVisible()
  await expect.element(settingsDialog.getByText('还没有 MCP 服务器', { exact: true })).toBeVisible()
})

test('disables local Stdio when stdioEnabled is false and navigates to MCP tools via SettingsSearch', async () => {
  const githubServer = makeMcpServer('mcp-github', {
    name: 'GitHub MCP',
    status: 'connected',
    tools: [
      {
        name: 'list_pull_requests',
        description: '列出仓库的 Pull Requests',
        annotations: { readOnlyHint: true },
      },
    ],
  })

  await renderApp({
    viewport: { width: 1280, height: 720 },
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: false, mcp: true, mcpStdio: false } })),
      ),
      http.get('/api/v1/mcp-servers', () =>
        HttpResponse.json(
          makeMcpServersState({ enabled: true, stdioEnabled: false, servers: [githubServer] }),
        ),
      ),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('link', { name: 'MCP', exact: true })
    .click()

  await expect
    .element(
      settingsDialog.getByText(
        '当前服务已禁用本地 Stdio MCP，仅支持配置与连接 Streamable HTTP 服务器。',
        { exact: true },
      ),
    )
    .toBeVisible()

  await settingsDialog.getByRole('button', { name: '添加', exact: true }).click()
  const stdioButton = settingsDialog
    .getByRole('group', { name: 'MCP 传输方式', exact: true })
    .getByRole('button', { name: '本地 Stdio', exact: true })
  await expect.element(stdioButton).toBeDisabled()

  await settingsDialog.getByRole('button', { name: '返回 MCP 服务器列表', exact: true }).click()
  await settingsDialog.getByRole('button', { name: '搜索设置', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '设置搜索', exact: true })
  const search = palette.getByRole('combobox', { name: '搜索设置项', exact: true })
  await search.fill('list_pull_requests')
  await expect
    .element(palette.getByRole('option', { name: 'list_pull_requests GitHub MCP', exact: true }))
    .toBeVisible()
  await userEvent.keyboard('{Enter}')
  await expect.element(palette).not.toBeInTheDocument()
  await expect
    .element(settingsDialog.getByRole('heading', { name: 'GitHub MCP', exact: true, level: 1 }))
    .toBeVisible()
  await expect
    .element(settingsDialog.getByRole('searchbox', { name: '搜索 MCP 工具', exact: true }))
    .toHaveValue('list_pull_requests')
})
