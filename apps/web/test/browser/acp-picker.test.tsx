import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Conversation, ConversationSnapshot, Project, SessionView } from '@/api'
import { platform, type Platform } from '@/platform'
import {
  makeAcpAgent,
  makeAcpAgentsState,
  makeMcpServer,
  makeMcpServersState,
  makeMeta,
  renderApp,
} from './harness'

const timestamp = '2026-12-12T10:00:00.000Z'

const project: Project = {
  id: 'proj-acp',
  name: 'Ashore',
  workspaceName: 'learn-electron',
  executionMode: 'auto_edit',
}

function makeAcpSessionView(profileId: string, overrides: Partial<SessionView> = {}): SessionView {
  return {
    agent: {
      id: `acp:${profileId}`,
      kind: 'acp',
      label: profileId,
      preset: 'agy',
    },
    ready: true,
    capabilities: {
      approvalModel: 'approval_gate',
      supportsImages: false,
      supportsMcp: true,
      supportsMcpHttp: false,
      supportsRegenerate: false,
    },
    ...overrides,
  }
}

test('switches project draft to ACP even without built-in Pi model configured, passes compatible Stdio MCP while disabling HTTP MCP, submits agentId, and locks picker', async () => {
  const mutablePlatform = platform as { projects?: Platform['projects'] }
  const previousProjectsBridge = mutablePlatform.projects
  mutablePlatform.projects = {
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:/workspace/learn-electron'),
  }

  const agy = makeAcpAgent('acp-agy', {
    name: 'Antigravity (agy)',
    preset: 'agy',
    status: 'connected',
    agentName: 'Antigravity ACP Server',
    agentVersion: '1.5.18',
    supportsLoadSession: true,
    supportsMcpHttp: false,
  })
  const disabledCodex = makeAcpAgent('acp-codex', {
    name: 'OpenAI Codex',
    preset: 'codex',
    enabled: false,
    status: 'disabled',
  })
  const stdioMcp = makeMcpServer('mcp-stdio', {
    name: 'Local Stdio MCP',
    transport: { type: 'stdio', command: 'node', args: ['mcp.js'], hasEnv: false, envKeys: [] },
  })
  const httpMcp = makeMcpServer('mcp-http', {
    name: 'Remote HTTP MCP',
    transport: {
      type: 'http',
      url: 'https://mcp.example.test',
      hasHeaders: false,
      headerNames: [],
    },
  })

  const runRequests: Array<Record<string, unknown>> = []
  const conversations: Conversation[] = []
  const snapshots = new Map<string, ConversationSnapshot>()

  try {
    await renderApp({
      viewport: { width: 1280, height: 720 },
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              configured: false,
              model: { provider: 'unconfigured', id: 'unconfigured' },
              selection: null,
              target: null,
              capabilities: {
                tools: true,
                editFiles: true,
                runCommands: true,
                mcp: true,
                mcpStdio: true,
                acp: true,
              },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json([project])),
        http.get('/api/v1/mcp-servers', () =>
          HttpResponse.json(
            makeMcpServersState({
              enabled: true,
              stdioEnabled: true,
              servers: [stdioMcp, httpMcp],
            }),
          ),
        ),
        http.get('/api/v1/acp-agents', () =>
          HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles: [agy, disabledCodex] })),
        ),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/:id', ({ params }) => {
          const snap = snapshots.get(String(params.id))
          return snap ? HttpResponse.json(snap) : new HttpResponse(null, { status: 404 })
        }),
        http.post('/api/v1/runs', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          runRequests.push(body)
          const conversation: Conversation = {
            id: 'conv-acp-1',
            title: '分析仓库架构',
            createdAt: timestamp,
            updatedAt: timestamp,
            agent: {
              projectId: project.id,
              workspaceName: project.workspaceName,
              executionMode: 'auto_edit',
            },
            agentId: `acp:${agy.id}`,
            ...(Array.isArray(body.mcpServerIds)
              ? { mcpServerIds: body.mcpServerIds as string[] }
              : {}),
          }
          const snapshot: ConversationSnapshot = {
            conversation,
            messages: [
              {
                id: 'm-u1',
                role: 'user',
                content: typeof body.message === 'string' ? body.message : '',
                createdAt: timestamp,
                status: 'complete',
              },
              {
                id: 'm-a1',
                role: 'assistant',
                content: '已由 Antigravity ACP 分析完成。',
                createdAt: timestamp,
                status: 'complete',
              },
            ],
            run: {
              id: 'run-acp-1',
              conversationId: conversation.id,
              status: 'completed',
              createdAt: timestamp,
              updatedAt: timestamp,
              executionMode: 'auto_edit',
              agentId: `acp:${agy.id}`,
            },
            sequence: 2,
            session: makeAcpSessionView(agy.id, {
              agent: { id: `acp:${agy.id}`, kind: 'acp', label: agy.name, preset: agy.preset },
            }),
          }
          conversations.unshift(conversation)
          snapshots.set(conversation.id, snapshot)
          return HttpResponse.json(snapshot.run, { status: 202 })
        }),
      ],
    })

    // Ordinary (non-project) draft does not render AcpAgentPicker.
    expect(document.querySelector('[aria-label="选择项目执行代理"]')).toBeNull()

    // Switch welcome draft scope into project Ashore.
    await page.getByRole('button', { name: '切换新对话归属空间', exact: true }).click()
    await page.getByRole('menuitemradio', { name: /Ashore/ }).click()
    await expect.element(page.getByRole('heading', { name: '你想在项目里做什么？' })).toBeVisible()

    // In project draft (Pi mode), Pi model/MCP controls and ACP trigger all appear, and Pi unconfigured notice is visible.
    const acpTrigger = page.getByRole('button', { name: '选择项目执行代理', exact: true })
    await expect.element(acpTrigger).toBeVisible()
    await expect
      .element(page.getByRole('button', { name: '选择聊天模型', exact: true }))
      .toBeVisible()
    await expect
      .element(page.getByRole('button', { name: 'MCP 服务器', exact: true }))
      .toBeVisible()
    await expect.element(page.getByText(/请先配置模型/)).toBeVisible()

    const bottomBar = document.querySelector<HTMLElement>('.composer-bottom')!
    const sendButton = document.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const beforeBarHeight = bottomBar.getBoundingClientRect().height
    const beforeSendRect = sendButton.getBoundingClientRect()

    // Select Antigravity (agy) ACP agent.
    await acpTrigger.click()
    const popover = page.getByRole('dialog', { name: '选择项目执行代理', exact: true })
    await expect.element(popover.getByRole('radio', { name: /OpenAI Codex/ })).toBeDisabled()
    await popover.getByRole('radio', { name: /Antigravity \(agy\)/ }).click()

    // Pi model controls & model unconfigured notice hide cleanly; MCP picker remains available for passthrough; bottom bar stays aligned.
    expect(document.querySelector('[aria-label="选择聊天模型"]')).toBeNull()
    expect(document.getElementById('model-availability')).toBeNull()
    expect(
      Math.abs(bottomBar.getBoundingClientRect().height - beforeBarHeight),
    ).toBeLessThanOrEqual(1)
    expect(
      Math.abs(sendButton.getBoundingClientRect().height - beforeSendRect.height),
    ).toBeLessThanOrEqual(1)

    // MCP picker supports Stdio passthrough while disabling HTTP MCP when agent does not declare HTTP MCP capability.
    const mcpTrigger = page.getByRole('button', { name: 'MCP 服务器', exact: true })
    await expect.element(mcpTrigger).toBeVisible()
    await mcpTrigger.click()
    const mcpDialog = page.getByRole('dialog', { name: '本会话 MCP 服务器', exact: true })
    await expect.element(mcpDialog.getByText(/当前代理不支持 HTTP MCP/)).toBeVisible()
    await expect
      .element(mcpDialog.getByRole('checkbox', { name: /Remote HTTP MCP/ }))
      .toBeDisabled()
    await mcpDialog.getByRole('checkbox', { name: /Local Stdio MCP/ }).click()
    await userEvent.keyboard('{Escape}')

    // PermissionPicker narrows to true ACP approval policies (no fake read_only) with clarity note.
    const permTrigger = page.getByRole('button', { name: '选择会话执行权限', exact: true })
    await expect.element(permTrigger).toHaveTextContent('逐次确认')
    await permTrigger.click()
    await expect.element(page.getByRole('menuitemradio', { name: /逐次确认/ })).toBeVisible()
    await expect.element(page.getByRole('menuitemradio', { name: /自动放行/ })).toBeVisible()
    expect(document.querySelector('[role="menuitemradio"][data-tone="muted"]')).toBeNull()
    await expect.element(page.getByText(/仅控制 Ashore 是否自动批准外部代理请求/)).toBeVisible()
    await userEvent.keyboard('{Escape}')

    // Send first prompt via ACP without any Pi model configured, carrying selected Stdio MCP server.
    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('帮我分析仓库架构')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()

    await expect.element(page.getByText('已由 Antigravity ACP 分析完成。')).toBeVisible()
    expect(runRequests).toHaveLength(1)
    expect(runRequests[0]).toMatchObject({
      message: '帮我分析仓库架构',
      projectId: project.id,
      executionMode: 'auto_edit',
      agentId: `acp:${agy.id}`,
      mcpServerIds: [stdioMcp.id],
    })
    expect('expectedTarget' in runRequests[0]!).toBe(false)

    // After conversation creation, ACP picker is locked.
    const lockedTrigger = document.querySelector<HTMLButtonElement>(
      '[aria-label="选择项目执行代理"]',
    )
    expect(lockedTrigger?.dataset.locked).toBe('true')
    expect(lockedTrigger?.getAttribute('aria-disabled')).toBe('true')
  } finally {
    if (previousProjectsBridge) mutablePlatform.projects = previousProjectsBridge
    else delete mutablePlatform.projects
  }
})

test('shows ACP-specific recovery banner pointing to #/settings/acp when bound ACP agent is unavailable', async () => {
  const brokenSnapshot: ConversationSnapshot = {
    conversation: {
      id: 'conv-acp-broken',
      title: '历史 Codex 会话',
      createdAt: timestamp,
      updatedAt: timestamp,
      agent: {
        projectId: project.id,
        workspaceName: project.workspaceName,
        executionMode: 'auto_edit',
      },
      agentId: 'acp:acp-removed',
    },
    messages: [
      { id: 'u1', role: 'user', content: 'hi', createdAt: timestamp, status: 'complete' },
      { id: 'a1', role: 'assistant', content: 'done', createdAt: timestamp, status: 'complete' },
    ],
    run: null,
    sequence: 2,
    session: makeAcpSessionView('acp-removed', {
      agent: { id: 'acp:acp-removed', kind: 'acp', label: 'OpenAI Codex', preset: 'codex' },
      ready: false,
      unavailableReason: 'acp_profile_unavailable',
      recoveryTarget: 'acp',
    }),
  }

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true, acp: true } })),
      ),
      http.get('/api/v1/projects', () => HttpResponse.json([project])),
      http.get('/api/v1/acp-agents', () => HttpResponse.json(makeAcpAgentsState())),
      http.get('/api/v1/conversations', () => HttpResponse.json([brokenSnapshot.conversation])),
      http.get('/api/v1/conversations/:id', () => HttpResponse.json(brokenSnapshot)),
    ],
  })

  await expect.element(page.getByText(/ACP 代理「OpenAI Codex」已停用或不可用/)).toBeVisible()
  const settingsLink = page.getByRole('link', { name: '打开 ACP 设置', exact: true })
  await expect.element(settingsLink).toHaveAttribute('href', '#/settings/acp')
  expect(document.getElementById('model-availability')).toBeNull()
})

test('inherits project default ACP agent, switches configOptions in draft and live session, and allows overriding back to built-in Pi', async () => {
  const mutablePlatform = platform as { projects?: Platform['projects'] }
  const previousProjectsBridge = mutablePlatform.projects
  mutablePlatform.projects = {
    pickProjectDirectory: () => Promise.resolve(null),
    confirmProject: () => Promise.reject(new Error('unused')),
    discardProjectSelection: () => Promise.resolve(),
    getProjectDirectory: () => Promise.resolve('E:/workspace/learn-electron'),
  }

  const defaultAcpProject: Project = { ...project, defaultAgentId: 'acp:acp-agy' }
  const agy = makeAcpAgent('acp-agy', {
    name: 'Antigravity (agy)',
    preset: 'agy',
    status: 'connected',
    supportsLoadSession: true,
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        currentValue: 'gemini-4-neon',
        options: [
          { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
          { value: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
        ],
      },
      {
        id: 'reasoning_effort',
        name: 'Reasoning Effort',
        category: 'thought_level',
        currentValue: 'medium',
        options: [
          { value: 'low', name: 'low' },
          { value: 'medium', name: 'medium' },
          { value: 'xhigh', name: 'xhigh' },
        ],
      },
      {
        id: 'mode',
        name: 'Mode',
        category: 'mode',
        currentValue: 'default',
        options: [
          { value: 'default', name: 'Default' },
          { value: 'plan', name: 'Plan' },
        ],
      },
    ],
  })

  const runRequests: Array<Record<string, unknown>> = []
  const optionRequests: Array<{ optionId: string; value: string }> = []
  const conversations: Conversation[] = []
  const snapshots = new Map<string, ConversationSnapshot>()

  try {
    await renderApp({
      viewport: { width: 1280, height: 720 },
      handlers: [
        http.get('/api/v1/meta', () =>
          HttpResponse.json(
            makeMeta({
              capabilities: {
                tools: true,
                editFiles: true,
                runCommands: true,
                mcp: true,
                mcpStdio: true,
                acp: true,
              },
            }),
          ),
        ),
        http.get('/api/v1/projects', () => HttpResponse.json([defaultAcpProject])),
        http.get('/api/v1/mcp-servers', () => HttpResponse.json(makeMcpServersState())),
        http.get('/api/v1/acp-agents', () =>
          HttpResponse.json(makeAcpAgentsState({ enabled: true, profiles: [agy] })),
        ),
        http.get('/api/v1/conversations', () => HttpResponse.json(conversations)),
        http.get('/api/v1/conversations/:id', ({ params }) => {
          const snap = snapshots.get(String(params.id))
          return snap ? HttpResponse.json(snap) : new HttpResponse(null, { status: 404 })
        }),
        http.post('/api/v1/runs', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          runRequests.push(body)
          const opts = (body.sessionOptions as Record<string, string> | undefined) ?? {}
          const conversation: Conversation = {
            id: 'conv-acp-cfg',
            title: 'ACP 配置切换',
            createdAt: timestamp,
            updatedAt: timestamp,
            agent: {
              projectId: defaultAcpProject.id,
              workspaceName: defaultAcpProject.workspaceName,
              executionMode: 'auto_edit',
            },
            agentId: `acp:${agy.id}`,
            ...(Object.keys(opts).length ? { sessionOptions: opts } : {}),
          }
          const snapshot: ConversationSnapshot = {
            conversation,
            messages: [
              {
                id: 'u1',
                role: 'user',
                content: String(body.message),
                createdAt: timestamp,
                status: 'complete',
              },
              {
                id: 'a1',
                role: 'assistant',
                content: 'ACP 配置已生效。',
                createdAt: timestamp,
                status: 'complete',
              },
            ],
            run: {
              id: 'run-acp-cfg',
              conversationId: conversation.id,
              status: 'completed',
              createdAt: timestamp,
              updatedAt: timestamp,
              executionMode: 'auto_edit',
              agentId: `acp:${agy.id}`,
            },
            sequence: 2,
            session: makeAcpSessionView(agy.id, {
              agent: { id: `acp:${agy.id}`, kind: 'acp', label: agy.name, preset: agy.preset },
              options: agy.configOptions!.map((option) =>
                opts[option.id] ? { ...option, currentValue: opts[option.id]! } : option,
              ),
            }),
          }
          conversations.unshift(conversation)
          snapshots.set(conversation.id, snapshot)
          return HttpResponse.json(snapshot.run, { status: 202 })
        }),
        http.put('/api/v1/conversations/:id/options', async ({ params, request }) => {
          const body = (await request.json()) as { optionId: string; value: string }
          optionRequests.push(body)
          const snap = snapshots.get(String(params.id))!
          const nextOptions = {
            ...(snap.conversation.sessionOptions ?? {}),
            [body.optionId]: body.value,
          }
          const nextSnap: ConversationSnapshot = {
            ...snap,
            conversation: {
              ...snap.conversation,
              sessionOptions: nextOptions,
            },
            ...(snap.session
              ? {
                  session: {
                    ...snap.session,
                    ...(snap.session.options
                      ? {
                          options: snap.session.options.map((opt) =>
                            opt.id === body.optionId ? { ...opt, currentValue: body.value } : opt,
                          ),
                        }
                      : {}),
                  },
                }
              : {}),
          }
          snapshots.set(String(params.id), nextSnap)
          return HttpResponse.json(nextSnap)
        }),
      ],
    })

    // Enter project draft -> inherits project default ACP agent and renders configOptions pills.
    await page.getByRole('button', { name: '切换新对话归属空间', exact: true }).click()
    await page.getByRole('menuitemradio', { name: /Ashore/ }).click()

    const modelTrigger = page.getByRole('button', { name: '切换 ACP 模型', exact: true })
    const thoughtTrigger = page.getByRole('button', { name: '切换 ACP 思考等级', exact: true })
    const moreConfigTrigger = page.getByRole('button', { name: '更多 ACP 会话配置', exact: true })
    const acpAgentTrigger = page.getByRole('button', { name: '选择项目执行代理', exact: true })
    const mcpTrigger = page.getByRole('button', { name: 'MCP 服务器', exact: true })
    await expect.element(modelTrigger).toHaveTextContent('Gemini 4 Neon')
    await expect.element(thoughtTrigger).toHaveTextContent('中')
    await expect.element(moreConfigTrigger).toHaveAttribute('title', '模式：Default')
    expect(document.querySelector('[aria-label="切换 ACP 模式"]')).toBeNull()
    const acpDuo = document.querySelector('.composer-model-duo')
    expect(acpDuo?.querySelector('[aria-label="切换 ACP 模型"]')).not.toBeNull()
    expect(acpDuo?.querySelector('[aria-label="切换 ACP 思考等级"]')).not.toBeNull()
    expect(acpDuo?.querySelector(':scope > .composer-model-duo-sep')).not.toBeNull()
    // De-noised ACP bar: duo model trigger omits redundant Cpu icon & chevron; agent/config/MCP omit chevrons.
    expect(modelTrigger.element().querySelector('svg')).toBeNull()
    for (const trigger of [acpAgentTrigger, moreConfigTrigger, mcpTrigger]) {
      expect(trigger.element().querySelector('[data-slot="composer-trigger-chevron"]')).toBeNull()
    }
    expect(Math.round(moreConfigTrigger.element().getBoundingClientRect().width)).toBe(28)
    expect(Math.round(mcpTrigger.element().getBoundingClientRect().width)).toBe(28)

    // Mid-width desktop viewport (~650px primary pane) keeps the full ACP toolbar single-row without truncating the model name.
    await page.viewport(960, 720)
    await expect.poll(() => Math.round(document.documentElement.clientWidth)).toBe(960)
    const midBottomBar = document.querySelector<HTMLElement>('.composer-bottom')!
    const modelLabelSpan = modelTrigger.element().querySelector<HTMLElement>('span')!
    expect(midBottomBar.getBoundingClientRect().height).toBeLessThanOrEqual(36)
    expect(midBottomBar.scrollWidth).toBeLessThanOrEqual(midBottomBar.clientWidth + 1)
    expect(modelLabelSpan.scrollWidth).toBeLessThanOrEqual(modelLabelSpan.clientWidth + 1)
    await page.viewport(1280, 720)
    await expect.poll(() => Math.round(document.documentElement.clientWidth)).toBe(1280)

    const barHeightBefore = document
      .querySelector('.composer-bottom')!
      .getBoundingClientRect().height

    // Override back to built-in Pi and verify Pi controls & 3-tier permissions return cleanly, then switch back to ACP.
    await page.getByRole('button', { name: '选择项目执行代理', exact: true }).click()
    const pickerDialog = page.getByRole('dialog', { name: '选择项目执行代理', exact: true })
    await expect.element(pickerDialog.getByText('项目默认', { exact: true })).toBeVisible()
    await pickerDialog.getByRole('radio', { name: /内置 Pi/ }).click()
    await expect
      .element(page.getByRole('button', { name: '选择聊天模型', exact: true }))
      .toBeVisible()
    await expect
      .element(page.getByRole('button', { name: '选择会话执行权限', exact: true }))
      .toHaveTextContent('自动编辑')
    expect(document.querySelector('[aria-label="切换 ACP 模型"]')).toBeNull()

    await page.getByRole('button', { name: '选择项目执行代理', exact: true }).click()
    await page
      .getByRole('dialog', { name: '选择项目执行代理', exact: true })
      .getByRole('radio', { name: /Antigravity \(agy\)/ })
      .click()

    // Select non-default model in draft before sending first message.
    await modelTrigger.click()
    await page.getByRole('menuitemradio', { name: 'Claude Sonnet 5.5' }).click()
    await expect.element(modelTrigger).toHaveTextContent('Claude Sonnet 5.5')
    expect(
      Math.abs(
        document.querySelector('.composer-bottom')!.getBoundingClientRect().height -
          barHeightBefore,
      ),
    ).toBeLessThanOrEqual(1)

    await page.getByRole('textbox', { name: '发送消息', exact: true }).fill('切模型并发送')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await expect.element(page.getByText('ACP 配置已生效。')).toBeVisible()
    expect(runRequests[0]).toMatchObject({
      agentId: `acp:${agy.id}`,
      sessionOptions: { model: 'claude-sonnet-5-5' },
    })

    // In existing ACP conversation, switch thought level and folded mode option via PUT /conversations/:id/options.
    await thoughtTrigger.click()
    await page.getByRole('menuitemradio', { name: /极高/ }).click()
    await expect.element(thoughtTrigger).toHaveTextContent('极高')
    await moreConfigTrigger.click()
    await page.getByRole('menuitemradio', { name: 'Plan' }).click()
    await expect.element(moreConfigTrigger).toHaveAttribute('title', '模式：Plan')
    expect(optionRequests).toEqual([
      { optionId: 'reasoning_effort', value: 'xhigh' },
      { optionId: 'mode', value: 'plan' },
    ])
  } finally {
    if (previousProjectsBridge) mutablePlatform.projects = previousProjectsBridge
    else delete mutablePlatform.projects
  }
})

test('renders ACP multi-option approval buttons and ACP diff preview in ArtifactInspector and submits selected optionId', async () => {
  const approvalId = '44444444-4444-4444-8444-444444444444'
  const acpMeta = {
    profileId: 'acp-codex',
    profileName: 'OpenAI Codex',
    toolName: 'edit_file',
    title: 'Edit src/app.ts',
    kind: 'edit',
    locations: ['src/app.ts'],
  }
  const acpDiff =
    '--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,2 +1,2 @@\n-const v = 1\n+const v = 2\n export { v }'
  const pendingSnap: ConversationSnapshot = {
    conversation: {
      id: 'conv-acp-approval',
      title: 'ACP 多选审批与 Diff',
      createdAt: timestamp,
      updatedAt: timestamp,
      agent: {
        projectId: project.id,
        workspaceName: project.workspaceName,
        executionMode: 'auto_edit',
      },
      agentId: 'acp:acp-codex',
    },
    messages: [
      {
        id: 'u1',
        role: 'user',
        content: '改一下版本常量',
        createdAt: timestamp,
        status: 'complete',
      },
      {
        id: 'a1',
        role: 'assistant',
        content: '',
        createdAt: timestamp,
        status: 'streaming',
        toolSteps: [
          {
            tool: 'acp_tool',
            path: 'src/app.ts',
            acp: acpMeta,
            status: 'waiting_approval',
            approval: {
              id: approvalId,
              acp: acpMeta,
              options: [
                { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
                { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
                { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
                { optionId: 'reject-always', name: 'Always reject', kind: 'reject_always' },
              ],
              diff: acpDiff,
            },
          },
        ],
      },
    ],
    run: {
      id: 'run-acp-approval',
      conversationId: 'conv-acp-approval',
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
      executionMode: 'auto_edit',
      agentId: 'acp:acp-codex',
    },
    sequence: 3,
    session: makeAcpSessionView('acp-codex', {
      agent: { id: 'acp:acp-codex', kind: 'acp', label: 'OpenAI Codex', preset: 'codex' },
    }),
  }
  const approvalRequests: Array<Record<string, unknown>> = []
  let currentSnap = pendingSnap

  await renderApp({
    viewport: { width: 1280, height: 720 },
    waitForWelcome: false,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(makeMeta({ capabilities: { tools: true, editFiles: true, acp: true } })),
      ),
      http.get('/api/v1/projects', () => HttpResponse.json([project])),
      http.get('/api/v1/acp-agents', () => HttpResponse.json(makeAcpAgentsState())),
      http.get('/api/v1/conversations', () => HttpResponse.json([currentSnap.conversation])),
      http.get('/api/v1/conversations/:id', () => HttpResponse.json(currentSnap)),
      http.get('/api/v1/runs/:id/events', () => {
        const encoder = new TextEncoder()
        const stream = new ReadableStream({
          start(controller) {
            const payload = JSON.stringify({
              apiVersion: 1,
              conversationId: currentSnap.conversation.id,
              runId: 'run-acp-approval',
              sequence: currentSnap.sequence,
              type: 'snapshot',
              snapshot: currentSnap,
            })
            controller.enqueue(encoder.encode(`id: ${currentSnap.sequence}\ndata: ${payload}\n\n`))
          },
        })
        return new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } })
      }),
      http.post('/api/v1/runs/:id/approval', async ({ request }) => {
        approvalRequests.push((await request.json()) as Record<string, unknown>)
        currentSnap = {
          ...currentSnap,
          sequence: 4,
          run: { ...currentSnap.run!, status: 'completed' },
          messages: [
            currentSnap.messages[0]!,
            {
              ...currentSnap.messages[1]!,
              status: 'complete',
              content: '已完成修改。',
              toolSteps: [
                {
                  tool: 'acp_tool',
                  path: 'src/app.ts',
                  acp: acpMeta,
                  status: 'completed',
                  appliedDiff: acpDiff,
                  summary: '执行完成',
                },
              ],
            },
          ],
        }
        return new HttpResponse(null, { status: 204 })
      }),
    ],
  })

  // Inspector auto-opens for the pending ACP approval, displays DiffReader and all 4 native options.
  const inspector = page.getByRole('complementary', { name: '随行审阅台', exact: true })
  await expect.element(inspector).toBeVisible()
  await expect.element(inspector.getByText('const v = 2')).toBeVisible()
  await expect
    .element(inspector.getByRole('button', { name: '允许一次', exact: true }))
    .toBeVisible()
  await expect
    .element(inspector.getByRole('button', { name: '始终允许', exact: true }))
    .toBeVisible()
  await expect
    .element(inspector.getByRole('button', { name: '始终拒绝', exact: true }))
    .toBeVisible()

  await inspector.getByRole('button', { name: '始终允许', exact: true }).click()
  await expect.poll(() => approvalRequests.length).toBe(1)
  expect(approvalRequests[0]).toEqual({
    approvalId,
    decision: 'approve',
    optionId: 'allow-always',
  })
  await expect.element(page.getByText('已完成修改。')).toBeVisible()

  // Completed ACP file diff enters TurnDeliverables, inspector file navigation, and fullscreen diff review.
  const deliverables = page.getByRole('region', { name: '本轮文件修改', exact: true })
  await expect.element(deliverables).toBeVisible()
  const deliverableBtn = deliverables.getByRole('button', { name: /src\/app\.ts/ })
  await expect.element(deliverableBtn).toBeVisible()
  await deliverableBtn.click()

  await expect.element(inspector).toBeVisible()
  await inspector.getByRole('button', { name: '切换审阅项', exact: true }).click()
  await expect.element(page.getByText('第 1 轮 · 文件变更 (1)', { exact: true })).toBeVisible()
  await userEvent.keyboard('{Escape}')

  await inspector.getByRole('button', { name: '宽幅审阅', exact: true }).click()
  const fullscreen = page.getByRole('dialog', { name: '宽幅审阅 · src/app.ts', exact: true })
  await expect.element(fullscreen).toBeVisible()
  await expect.element(fullscreen.getByText('const v = 2')).toBeVisible()
})
