import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { AcpAgentView, ConversationSnapshot, SaveAcpAgentRequest } from '@/api'
import { makeAcpAgent, makeAcpAgentsState, makeMeta, renderApp } from './harness'

test('creates a Codex ACP agent with Windows pnpm quick-fill and env vars, tests connection, toggles without resending env, guards unsaved changes, and deletes', async () => {
  const createdRequests: SaveAcpAgentRequest[] = []
  const updatedRequests: SaveAcpAgentRequest[] = []
  let profiles: AcpAgentView[] = []

  await renderApp({
    viewport: { width: 1280, height: 720 },
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true, acp: true } })),
      ),
      http.get('/api/v1/acp-agents', () =>
        HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles })),
      ),
      http.post('/api/v1/acp-agents', async ({ request }) => {
        const body = (await request.json()) as SaveAcpAgentRequest
        createdRequests.push(body)
        const created = makeAcpAgent('acp-codex', {
          name: body.name,
          preset: body.preset,
          enabled: body.enabled ?? true,
          command: body.command,
          args: body.args ?? [],
          hasEnv: Boolean(body.env && Object.keys(body.env).length > 0),
          envKeys: body.env ? Object.keys(body.env) : [],
          timeoutMs: body.timeoutMs ?? 30_000,
          status: 'idle',
        })
        profiles = [...profiles, created]
        return HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles }), { status: 201 })
      }),
      http.post('/api/v1/acp-agents/:id/test', ({ params }) => {
        profiles = profiles.map((profile) =>
          profile.id === params.id
            ? {
                ...profile,
                status: 'connected',
                agentName: '@agentclientprotocol/codex-acp',
                agentVersion: '2.13.0',
                supportsLoadSession: true,
                supportsImages: true,
              }
            : profile,
        )
        const updated = profiles.find((profile) => profile.id === params.id)
        return updated ? HttpResponse.json(updated) : new HttpResponse(null, { status: 404 })
      }),
      http.patch('/api/v1/acp-agents/:id', async ({ params, request }) => {
        const body = (await request.json()) as SaveAcpAgentRequest
        updatedRequests.push(body)
        profiles = profiles.map((profile) =>
          profile.id === params.id
            ? {
                ...profile,
                name: body.name,
                preset: body.preset,
                enabled: body.enabled ?? profile.enabled,
                command: body.command,
                args: body.args ?? profile.args,
                timeoutMs: body.timeoutMs ?? profile.timeoutMs,
                status: (body.enabled ?? profile.enabled) ? profile.status : 'disabled',
              }
            : profile,
        )
        return HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles }))
      }),
      http.delete('/api/v1/acp-agents/:id', ({ params }) => {
        profiles = profiles.filter((profile) => profile.id !== params.id)
        return HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles }))
      }),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  const nav = settingsDialog.getByRole('navigation', { name: '设置分类', exact: true })
  await nav.getByRole('link', { name: 'ACP', exact: true }).click()

  await expect
    .element(settingsDialog.getByRole('heading', { name: 'ACP', exact: true, level: 1 }))
    .toBeVisible()
  await expect.element(settingsDialog.getByText('还没有 ACP 代理', { exact: true })).toBeVisible()

  await settingsDialog.getByRole('button', { name: '添加 OpenAI Codex', exact: true }).click()
  await expect
    .element(settingsDialog.getByRole('heading', { name: '添加 ACP 代理', exact: true, level: 1 }))
    .toBeVisible()
  await expect.element(settingsDialog.getByLabelText('名称')).toHaveValue('OpenAI Codex')
  await expect.element(settingsDialog.getByLabelText('启动命令')).toHaveValue('npx')

  // Windows quick-fill switches to pnpm dlx cleanly.
  await settingsDialog
    .getByRole('button', { name: 'pnpm dlx（Windows 推荐）', exact: true })
    .click()
  await expect.element(settingsDialog.getByLabelText('启动命令')).toHaveValue('pnpm')
  await expect
    .element(settingsDialog.getByLabelText('启动参数'))
    .toHaveValue('dlx\n@agentclientprotocol/codex-acp')

  await settingsDialog.getByRole('button', { name: '添加环境变量', exact: true }).click()
  await settingsDialog.getByLabelText('环境变量名称 1').fill('OPENAI_API_KEY')
  await settingsDialog.getByLabelText('环境变量值 1').fill('sk-test-123')

  await settingsDialog.getByRole('button', { name: '保存代理', exact: true }).click()

  await expect.element(settingsDialog.getByText('已保存「OpenAI Codex」')).toBeVisible()
  expect(createdRequests).toEqual([
    {
      name: 'OpenAI Codex',
      preset: 'codex',
      enabled: true,
      command: 'pnpm',
      args: ['dlx', '@agentclientprotocol/codex-acp'],
      env: { OPENAI_API_KEY: 'sk-test-123' },
      timeoutMs: 30_000,
    },
  ])

  // Inline test updates row capabilities and status.
  await settingsDialog.getByRole('button', { name: '测试 OpenAI Codex', exact: true }).click()
  await expect.element(settingsDialog.getByText('已连通', { exact: true })).toBeVisible()
  await expect
    .element(
      settingsDialog
        .getByRole('listitem')
        .getByText(/@agentclientprotocol\/codex-acp 2\.13\.0 · 支持续聊/),
    )
    .toBeVisible()

  // Toggle disabled omits env field so stored secrets remain intact.
  await settingsDialog.getByRole('switch', { name: '停用 OpenAI Codex', exact: true }).click()
  await expect.element(settingsDialog.getByText('已停用「OpenAI Codex」')).toBeVisible()
  expect(updatedRequests).toHaveLength(1)
  expect(updatedRequests[0]?.enabled).toBe(false)
  expect('env' in updatedRequests[0]!).toBe(false)

  // Open edit form, dirty it, press Escape -> discard confirmation protects unsaved edits.
  await settingsDialog.getByRole('button', { name: '编辑 OpenAI Codex', exact: true }).click()
  await expect.element(settingsDialog.getByText('OPENAI_API_KEY', { exact: true })).toBeVisible()
  await settingsDialog.getByLabelText('名称').fill('OpenAI Codex Pro')
  await userEvent.keyboard('{Escape}')
  const discardDialog = page.getByRole('alertdialog', { name: '放弃未保存的更改？' })
  await expect.element(discardDialog).toBeVisible()
  await discardDialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect.element(settingsDialog.getByLabelText('名称')).toHaveValue('OpenAI Codex Pro')

  // Delete profile through confirmation dialog.
  await settingsDialog.getByRole('button', { name: '删除 ACP 代理', exact: true }).click()
  const deleteDialog = page.getByRole('alertdialog', { name: '删除「OpenAI Codex」？' })
  await expect.element(deleteDialog).toBeVisible()
  await deleteDialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect.element(settingsDialog.getByText('还没有 ACP 代理', { exact: true })).toBeVisible()
})

test('locks active ACP profile during running task', async () => {
  const now = '2026-12-12T10:00:00.000Z'
  const profile = makeAcpAgent('acp-agy', { name: 'Antigravity (agy)', status: 'connected' })
  const activeSnapshot: ConversationSnapshot = {
    conversation: {
      id: 'conv-acp-active',
      title: 'ACP 任务中',
      createdAt: now,
      updatedAt: now,
      agent: { projectId: 'proj-1', workspaceName: 'demo', executionMode: 'auto_edit' },
      agentId: `acp:${profile.id}`,
    },
    messages: [
      { id: 'u1', role: 'user', content: 'run', createdAt: now, status: 'complete' },
      { id: 'a1', role: 'assistant', content: 'working...', createdAt: now, status: 'streaming' },
    ],
    run: {
      id: 'run-acp-1',
      conversationId: 'conv-acp-active',
      status: 'running',
      createdAt: now,
      updatedAt: now,
      executionMode: 'auto_edit',
      agentId: `acp:${profile.id}`,
    },
    sequence: 1,
    session: {
      agent: { id: `acp:${profile.id}`, kind: 'acp', label: profile.name, preset: profile.preset },
      ready: true,
      capabilities: {
        approvalModel: 'approval_gate',
        supportsImages: false,
        supportsMcp: false,
        supportsMcpHttp: false,
        supportsRegenerate: false,
      },
    },
  }

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true, acp: true } })),
      ),
      http.get('/api/v1/acp-agents', () =>
        HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles: [profile] })),
      ),
      http.get('/api/v1/conversations', () => HttpResponse.json([activeSnapshot.conversation])),
      http.get('/api/v1/conversations/:id', () => HttpResponse.json(activeSnapshot)),
      http.get('/api/v1/runs/:id/events', () => {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({
                  apiVersion: 1,
                  conversationId: activeSnapshot.conversation.id,
                  runId: activeSnapshot.run!.id,
                  sequence: 1,
                  type: 'snapshot',
                  snapshot: activeSnapshot,
                })}\n\n`,
              ),
            )
          },
        })
        return new HttpResponse(stream, {
          headers: { 'Content-Type': 'text/event-stream' },
        })
      }),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('link', { name: 'ACP', exact: true })
    .click()

  await expect.element(settingsDialog.getByText(/回复仍在后台生成/)).toBeVisible()
  await expect
    .element(settingsDialog.getByRole('button', { name: '测试 Antigravity (agy)', exact: true }))
    .toBeDisabled()
  await expect
    .element(settingsDialog.getByRole('switch', { name: '停用 Antigravity (agy)', exact: true }))
    .toBeDisabled()
})

test('shows disabled notice when ACP capability is off', async () => {
  await renderApp({
    viewport: { width: 1280, height: 720 },
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: false, acp: false } })),
      ),
    ],
  })

  await page.getByRole('link', { name: '设置', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: '设置', exact: true })
  await settingsDialog
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('link', { name: 'ACP', exact: true })
    .click()

  await expect.element(settingsDialog.getByText(/当前运行模式未启用本地 ACP 代理/)).toBeVisible()
})
