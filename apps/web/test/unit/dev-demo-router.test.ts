import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))
import {
  AcpAgentsState,
  ApiError,
  Conversation,
  ConversationActivityEvent,
  ConversationSnapshot,
  Conversations,
  CreateRunSteerResponse,
  McpServersState,
  ModelAdapters,
  ModelDefinitions,
  Projects,
  ProvidersState,
  Run,
  RunEvent,
  ServiceMeta,
  WorkspaceFileResponse,
  WorkspaceGitDiffResponse,
  WorkspaceGitStatusResponse,
  WorkspaceSearchResponse,
  WorkspaceTreeResponse,
} from '@/api'
import {
  DEMO_APPROVAL_CONVERSATION_ID,
  DEMO_APPROVAL_ID,
  DEMO_APPROVAL_RUN_ID,
  DEMO_CMD_APPROVAL_CONVERSATION_ID,
  DEMO_CMD_APPROVAL_ID,
  DEMO_CMD_APPROVAL_RUN_ID,
  DEMO_MCP_APPROVAL_CONVERSATION_ID,
  DEMO_MCP_APPROVAL_ID,
  DEMO_MCP_APPROVAL_RUN_ID,
  DEMO_RUNNING_CHAT_CONVERSATION_ID,
  DEMO_RUNNING_CHAT_RUN_ID,
  DEMO_RUNNING_CMD_CONVERSATION_ID,
  DEMO_RUNNING_CMD_RUN_ID,
  DEMO_RUNNING_CONVERSATION_ID,
  DEMO_SUPPRESS_AUTO_OPEN_CONVERSATION_IDS,
  DEMO_UNREAD_DONE_CONVERSATION_ID,
  DEMO_UNREAD_FAILED_CONVERSATION_ID,
  createDemoDataset,
} from '@/features/dev/demo-fixtures'
import { DemoRouter, closeDemoRouterStreams, resetDemoRouter } from '@/features/dev/demo-router'
import {
  getDevToolsState,
  resetDevToolsState,
  setDevDemoEnabled,
  setDevDemoScenario,
  setDevLatencyMs,
  setDevNextFault,
  type DemoScenarioId,
} from '@/features/dev/state'
import { createDevFetch, extractApiPath } from '@/features/dev/transport'

async function collectSseEvents(response: Response): Promise<RunEvent[]> {
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toContain('text/event-stream')
  const text = await response.text()
  const events: RunEvent[] = []
  for (const frame of text.split('\n\n')) {
    const dataLine = frame
      .split('\n')
      .find((line) => line.startsWith('data:'))
      ?.slice(5)
      .trim()
    if (!dataLine) continue
    events.push(RunEvent.parse(JSON.parse(dataLine)))
  }
  return events
}

async function approveAndCollect(
  router: DemoRouter,
  conversationId: string,
  runId: string,
  approvalId: string,
): Promise<RunEvent[]> {
  const sse = router.handle(`/runs/${runId}/events`)
  const res = router.handle(`/conversations/${conversationId}/runs/${runId}/approval`, {
    method: 'POST',
    body: JSON.stringify({ approvalId, decision: 'approve' }),
  })
  expect(res.status).toBe(204)
  return collectSseEvents(sse)
}

afterEach(() => {
  closeDemoRouterStreams()
  resetDevToolsState()
  resetDemoRouter('workbench')
})

describe('demo fixtures and router contract compliance', () => {
  const scenarios: readonly DemoScenarioId[] = ['workbench', 'empty', 'unconfigured']

  test.each(scenarios)('preset "%s" satisfies generated Zod schemas', (scenario) => {
    const dataset = createDemoDataset(scenario)
    expect(() => ServiceMeta.parse(dataset.meta)).not.toThrow()
    expect(() => Projects.parse(dataset.projects)).not.toThrow()
    expect(() => Conversations.parse(dataset.conversations)).not.toThrow()
    for (const snapshot of dataset.snapshots.values()) {
      expect(() => ConversationSnapshot.parse(snapshot)).not.toThrow()
    }
    expect(() => ModelAdapters.parse(dataset.adapters)).not.toThrow()
    expect(() => ProvidersState.parse(dataset.providers)).not.toThrow()
    for (const models of dataset.providerModels.values()) {
      expect(() => ModelDefinitions.parse(models)).not.toThrow()
    }
    expect(() => McpServersState.parse(dataset.mcpServers)).not.toThrow()
    expect(() => AcpAgentsState.parse(dataset.acpAgents)).not.toThrow()
  })

  test('handles conversation CRUD, streaming run SSE, cancellation and read-only settings guard', async () => {
    const router = new DemoRouter('workbench')

    const createdRes = router.handle('/conversations', {
      method: 'POST',
      body: JSON.stringify({}),
    })
    expect(createdRes.status).toBe(201)
    const created = Conversation.parse(await createdRes.json())

    const patchedRes = router.handle(`/conversations/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: '已重命名演示会话', pinned: true }),
    })
    expect(patchedRes.status).toBe(200)
    const patched = Conversation.parse(await patchedRes.json())
    expect(patched.title).toBe('已重命名演示会话')
    expect(patched.pinned).toBe(true)

    const runRes = router.handle(`/conversations/${created.id}/runs`, {
      method: 'POST',
      body: JSON.stringify({ message: '测试流式输出', requestId: 'req-demo-12345678' }),
    })
    expect(runRes.status).toBe(202)
    const run = Run.parse(await runRes.json())
    expect(run.status).toBe('running')

    vi.useFakeTimers()
    let sseEvents: RunEvent[]
    try {
      const ssePromise = collectSseEvents(router.handle(`/runs/${run.id}/events`))
      await vi.runAllTimersAsync()
      sseEvents = await ssePromise
    } finally {
      vi.useRealTimers()
    }
    expect(sseEvents[0]?.type).toBe('snapshot')
    expect(sseEvents.some((event) => event.type === 'message.thinking_delta')).toBe(true)
    expect(sseEvents.some((event) => event.type === 'message.delta')).toBe(true)
    expect(sseEvents.some((event) => event.type === 'message.completed')).toBe(true)
    const finalEvent = sseEvents.at(-1)
    expect(finalEvent?.type).toBe('run.updated')
    if (finalEvent?.type === 'run.updated') {
      expect(finalEvent.run.status).toBe('completed')
    }

    const deleteRes = router.handle(`/conversations/${created.id}`, { method: 'DELETE' })
    expect(deleteRes.status).toBe(204)

    const writeSettingsRes = router.handle('/model-providers', {
      method: 'POST',
      body: JSON.stringify({ kind: 'chatgpt' }),
    })
    expect(writeSettingsRes.status).toBe(400)
    const err = ApiError.parse(await writeSettingsRes.json())
    expect(err.error.code).toBe('demo_read_only')
  })

  test('workbench gallery resolves file diff, command and MCP approvals over SSE', async () => {
    const router = new DemoRouter('workbench')

    const fileEvents = await approveAndCollect(
      router,
      DEMO_APPROVAL_CONVERSATION_ID,
      DEMO_APPROVAL_RUN_ID,
      DEMO_APPROVAL_ID,
    )
    expect(fileEvents.map((event) => event.type)).toEqual([
      'snapshot',
      'message.tools_updated',
      'message.delta',
      'message.completed',
      'run.updated',
    ])
    if (fileEvents[1]?.type === 'message.tools_updated') {
      expect(fileEvents[1].toolSteps[1]?.status).toBe('completed')
      expect(fileEvents[1].toolSteps[1]?.appliedDiff).toBeTruthy()
    }

    const cmdEvents = await approveAndCollect(
      router,
      DEMO_CMD_APPROVAL_CONVERSATION_ID,
      DEMO_CMD_APPROVAL_RUN_ID,
      DEMO_CMD_APPROVAL_ID,
    )
    expect(cmdEvents[1]?.type).toBe('message.tools_updated')
    if (cmdEvents[1]?.type === 'message.tools_updated') {
      expect(cmdEvents[1].toolSteps[0]?.status).toBe('completed')
      expect(cmdEvents[1].toolSteps[0]?.command?.program).toBe('node.exe')
      expect(cmdEvents[1].toolSteps[0]?.output).toContain('5 tests passed')
    }

    const mcpEvents = await approveAndCollect(
      router,
      DEMO_MCP_APPROVAL_CONVERSATION_ID,
      DEMO_MCP_APPROVAL_RUN_ID,
      DEMO_MCP_APPROVAL_ID,
    )
    expect(mcpEvents[1]?.type).toBe('message.tools_updated')
    if (mcpEvents[1]?.type === 'message.tools_updated') {
      expect(mcpEvents[1].toolSteps[0]?.status).toBe('completed')
      expect(mcpEvents[1].toolSteps[0]?.mcp?.toolName).toBe('inspect_bundle')
      expect(mcpEvents[1].toolSteps[0]?.output).toContain('devLeakMatches')
    }

    // Activity stream returns valid ConversationActivityEvent snapshot and overlays active conversations.
    const freshRouter = new DemoRouter('workbench')
    const listWithActivity = Conversations.parse(await freshRouter.handle('/conversations').json())
    expect(
      listWithActivity.find((item) => item.id === DEMO_APPROVAL_CONVERSATION_ID)?.activity?.status,
    ).toBe('waiting_approval')
    expect(
      listWithActivity.find((item) => item.id === DEMO_RUNNING_CONVERSATION_ID)?.activity,
    ).toMatchObject({ status: 'running', tool: 'edit_file', summary: 'stream-backoff.ts' })
    expect(
      listWithActivity.find((item) => item.id === DEMO_RUNNING_CMD_CONVERSATION_ID)?.activity,
    ).toMatchObject({ status: 'running', tool: 'run_command' })
    expect(
      listWithActivity.find((item) => item.id === DEMO_UNREAD_DONE_CONVERSATION_ID)?.activity
        ?.status,
    ).toBe('completed')
    expect(
      listWithActivity.find((item) => item.id === DEMO_UNREAD_FAILED_CONVERSATION_ID)?.activity
        ?.status,
    ).toBe('failed')

    const activityController = new AbortController()
    const activityRes = freshRouter.handle('/conversations/events', {
      signal: activityController.signal,
    })
    expect(activityRes.status).toBe(200)
    const reader = activityRes.body!.getReader()
    const firstChunk = await reader.read()
    const pulseCount = freshRouter.triggerBackgroundStatusPulse('demo-conv-agent')
    expect(pulseCount).toBeGreaterThanOrEqual(2)
    const secondChunk = await reader.read()
    activityController.abort()
    await reader.cancel().catch(() => {})
    const text = new TextDecoder().decode(firstChunk.value)
    const dataLine = text
      .split('\n')
      .find((line) => line.startsWith('data:'))
      ?.slice(5)
      .trim()
    expect(dataLine).toBeTruthy()
    const parsedActivityEvent = ConversationActivityEvent.parse(JSON.parse(dataLine!))
    expect(parsedActivityEvent.type).toBe('activity.snapshot')
    if (parsedActivityEvent.type === 'activity.snapshot') {
      expect(
        parsedActivityEvent.items.some(
          (item) =>
            item.conversationId === DEMO_APPROVAL_CONVERSATION_ID &&
            item.activity.status === 'waiting_approval',
        ),
      ).toBe(true)
      expect(
        parsedActivityEvent.items.some(
          (item) =>
            item.conversationId === DEMO_RUNNING_CONVERSATION_ID &&
            item.activity.status === 'running',
        ),
      ).toBe(true)
    }
    const updateLine = new TextDecoder()
      .decode(secondChunk.value)
      .split('\n')
      .find((line) => line.startsWith('data:'))
      ?.slice(5)
      .trim()
    expect(updateLine).toBeTruthy()
    const parsedUpdateEvent = ConversationActivityEvent.parse(JSON.parse(updateLine!))
    expect(parsedUpdateEvent.type).toBe('activity.updated')
  })

  test('workbench supports regenerate without duplicating user messages, covers UI gallery branches and unconfigured cold-start preset', async () => {
    const router = new DemoRouter('workbench')
    const regenRes = router.handle(
      '/conversations/demo-conv-cancelled/runs/demo-run-cancelled-1/regenerate',
      {
        method: 'POST',
        body: JSON.stringify({ requestId: 'req-regen-12345678' }),
      },
    )
    expect(regenRes.status).toBe(202)
    const regenRun = Run.parse(await regenRes.json())
    const regenSnap = ConversationSnapshot.parse(
      await router.handle('/conversations/demo-conv-cancelled').json(),
    )
    expect(regenSnap.messages.filter((m) => m.role === 'user')).toHaveLength(1)
    expect(regenSnap.run?.id).toBe(regenRun.id)

    const workbench = createDemoDataset('workbench')
    expect(workbench.conversations).toHaveLength(18)
    expect([...DEMO_SUPPRESS_AUTO_OPEN_CONVERSATION_IDS]).toEqual([
      DEMO_APPROVAL_CONVERSATION_ID,
      DEMO_CMD_APPROVAL_CONVERSATION_ID,
      DEMO_MCP_APPROVAL_CONVERSATION_ID,
    ])
    expect(workbench.snapshots.has(DEMO_RUNNING_CMD_CONVERSATION_ID)).toBe(true)
    const runningCmdMsg = workbench.snapshots.get(DEMO_RUNNING_CMD_CONVERSATION_ID)?.messages.at(-1)
    expect(runningCmdMsg?.process?.some((entry) => entry.kind === 'steer')).toBe(true)
    expect(runningCmdMsg?.toolSteps?.some((step) => step.tool === 'mcp_tool')).toBe(true)
    expect(workbench.snapshots.has(DEMO_RUNNING_CONVERSATION_ID)).toBe(true)
    expect(workbench.snapshots.has(DEMO_RUNNING_CHAT_CONVERSATION_ID)).toBe(true)
    expect(workbench.snapshots.has(DEMO_UNREAD_DONE_CONVERSATION_ID)).toBe(true)
    expect(workbench.snapshots.has(DEMO_UNREAD_FAILED_CONVERSATION_ID)).toBe(true)
    const agentMessages = workbench.snapshots.get('demo-conv-agent')?.messages ?? []
    expect(
      agentMessages.some(
        (m) => m.role === 'assistant' && m.process?.some((entry) => entry.kind === 'steer'),
      ),
    ).toBe(true)
    expect(
      agentMessages.some(
        (m) => m.role === 'assistant' && m.toolSteps?.some((s) => s.tool === 'mcp_tool'),
      ),
    ).toBe(true)
    const agentTurnsWithEdits =
      agentMessages.filter(
        (m) =>
          m.role === 'assistant' &&
          m.toolSteps?.some(
            (s) => s.tool === 'create_file' || s.tool === 'edit_file' || s.tool === 'delete_file',
          ),
      ) ?? []
    expect(agentTurnsWithEdits).toHaveLength(3)
    expect(
      agentTurnsWithEdits[0]?.toolSteps?.filter((s) => s.path === 'apps/web/src/main.tsx'),
    ).toHaveLength(2)
    expect(
      agentTurnsWithEdits.map(
        (m) =>
          new Set(
            (m.toolSteps ?? [])
              .filter(
                (s) =>
                  s.tool === 'create_file' || s.tool === 'edit_file' || s.tool === 'delete_file',
              )
              .map((s) => s.path),
          ).size,
      ),
    ).toEqual([3, 2, 2])
    expect(workbench.snapshots.has('demo-conv-long-narrative')).toBe(true)
    const longSnap = workbench.snapshots.get('demo-conv-attachments')
    expect(longSnap?.messages.filter((m) => m.role === 'user').length).toBeGreaterThanOrEqual(4)
    expect(longSnap?.messages[0]?.content.split('\n').length).toBeGreaterThanOrEqual(8)
    expect(longSnap?.messages[1]?.thinking).toBeTruthy()
    expect(longSnap?.messages[1]?.toolSteps).toBeUndefined()
    expect(
      longSnap?.messages.some(
        (m) => m.role === 'user' && !m.content && Boolean(m.attachments?.length),
      ),
    ).toBe(true)

    const boundarySteps =
      workbench.snapshots.get('demo-conv-boundary')?.messages[1]?.toolSteps ?? []
    expect(
      boundarySteps.filter((s) => s.path === 'apps/web/src/features/dev/demo-router.ts'),
    ).toHaveLength(2)
    expect(boundarySteps.some((s) => s.diffTruncated)).toBe(true)
    expect(boundarySteps.some((s) => s.tool === 'read_file' && s.status === 'failed')).toBe(true)
    expect(boundarySteps.some((s) => s.status === 'superseded')).toBe(true)
    expect(
      boundarySteps.some((s) => s.command?.via === 'cmd_script' && s.status === 'rejected'),
    ).toBe(true)

    const interrupted = workbench.snapshots.get('demo-conv-interrupted')
    expect(interrupted?.run?.status).toBe('interrupted')
    expect(interrupted?.messages[1]?.finishReason).toBe('interrupted')

    const broken = workbench.snapshots.get('demo-conv-recovery')
    expect(broken?.model?.configured).toBe(false)
    expect(broken?.model?.reason).toBe('auth_required')

    const brokenDraftModel = (await router
      .handle('/model?instanceId=demo-broken-gateway&modelId=claude-sonnet-4')
      .json()) as { configured?: boolean; reason?: string }
    expect(brokenDraftModel.configured).toBe(false)
    expect(brokenDraftModel.reason).toBe('auth_required')

    const unconfigured = createDemoDataset('unconfigured')
    expect(unconfigured.meta.configured).toBe(false)
    expect(unconfigured.projects).toHaveLength(0)
    expect(unconfigured.conversations).toHaveLength(0)
    expect(unconfigured.providers.instances).toHaveLength(0)
    expect(unconfigured.mcpServers.servers).toHaveLength(0)
    expect(unconfigured.acpAgents.profiles).toHaveLength(0)
  })

  test('seedBatchConversations generates 30 schema-valid multi-day conversations across scopes', async () => {
    const router = new DemoRouter('workbench')
    const before = Conversations.parse(await router.handle('/conversations').json())
    expect(router.seedBatchConversations(30)).toBe(30)

    const after = Conversations.parse(await router.handle('/conversations').json())
    expect(after).toHaveLength(before.length + 30)

    const now = Date.now()
    const batchItems = after.filter((item) => item.id.startsWith('demo-batch-1-'))
    expect(batchItems).toHaveLength(30)
    expect(batchItems.some((item) => now - Date.parse(item.updatedAt) < 12 * 3_600_000)).toBe(true)
    expect(batchItems.some((item) => now - Date.parse(item.updatedAt) > 20 * 86_400_000)).toBe(true)
    expect(batchItems.some((item) => Boolean(item.agent))).toBe(true)
    expect(batchItems.some((item) => !item.agent)).toBe(true)

    for (const item of batchItems.slice(0, 5)) {
      const snapRes = router.handle(`/conversations/${item.id}`)
      expect(snapRes.status).toBe(200)
      ConversationSnapshot.parse(await snapRes.json())
    }
  })

  test('supports ACP conversation session options, MCP passthrough, and PUT /conversations/:id/options in demo mode', async () => {
    const router = new DemoRouter('workbench')
    const createdRes = router.handle('/conversations', {
      method: 'POST',
      body: JSON.stringify({
        projectId: 'demo-proj-ashore',
        agentId: 'acp:demo-acp-agy',
        sessionOptions: { model: 'claude-sonnet-5-5' },
        mcpServerIds: ['demo-mcp-local'],
      }),
    })
    expect(createdRes.status).toBe(201)
    const conv = Conversation.parse(await createdRes.json())
    expect(conv.agentId).toBe('acp:demo-acp-agy')
    expect(conv.sessionOptions).toEqual({ model: 'claude-sonnet-5-5' })
    expect(conv.mcpServerIds).toEqual(['demo-mcp-local'])

    const updatedRes = router.handle(`/conversations/${conv.id}/options`, {
      method: 'PUT',
      body: JSON.stringify({ optionId: 'mode', value: 'plan' }),
    })
    expect(updatedRes.status).toBe(200)
    const snap = ConversationSnapshot.parse(await updatedRes.json())
    expect(snap.model).toBeUndefined()
    expect(snap.conversation.sessionOptions).toEqual({ model: 'claude-sonnet-5-5', mode: 'plan' })
    expect(snap.session?.capabilities.supportsMcp).toBe(true)
    expect(snap.session?.capabilities.supportsMcpHttp).toBe(false)
    expect(snap.session?.options?.find((o) => o.id === 'mode')?.currentValue).toBe('plan')
  })

  test('streams live command output deltas and handles direct in-turn steers on the running command demo', async () => {
    const router = new DemoRouter('workbench')
    vi.useFakeTimers()
    const controller = new AbortController()
    try {
      const sseRes = router.handle(`/runs/${DEMO_RUNNING_CMD_RUN_ID}/events`, {
        signal: controller.signal,
      })
      expect(sseRes.status).toBe(200)
      const reader = sseRes.body!.getReader()
      const decoder = new TextDecoder()

      const parseFrame = (chunk: Uint8Array | undefined): RunEvent => {
        const text = decoder.decode(chunk)
        const dataLine = text
          .split('\n')
          .find((line) => line.startsWith('data:'))
          ?.slice(5)
          .trim()
        expect(dataLine).toBeTruthy()
        return RunEvent.parse(JSON.parse(dataLine!))
      }

      const first = parseFrame((await reader.read()).value)
      expect(first.type).toBe('snapshot')

      await vi.advanceTimersByTimeAsync(1500)
      const deltaEvent = parseFrame((await reader.read()).value)
      expect(deltaEvent.type).toBe('message.tool_output_delta')
      if (deltaEvent.type === 'message.tool_output_delta') {
        expect(deltaEvent.outputTail).toContain('SQLite v19 upgrades to v20 cleanly')
      }

      const steerRes = router.handle(`/runs/${DEMO_RUNNING_CMD_RUN_ID}/steers`, {
        method: 'POST',
        body: JSON.stringify({
          text: '把最大重试次数改成可配置，默认 3 次',
          requestId: 'req-demo-steer-1234',
        }),
      })
      expect(steerRes.status).toBe(200)
      const steerPayload = CreateRunSteerResponse.parse(await steerRes.json())
      expect(steerPayload.delivery).toBe('immediate')
      expect(steerPayload.entry.text).toBe('把最大重试次数改成可配置，默认 3 次')

      const updatedSnap = ConversationSnapshot.parse(
        await router.handle(`/conversations/${DEMO_RUNNING_CMD_CONVERSATION_ID}`).json(),
      )
      const assistant = updatedSnap.messages.at(-1)
      expect(assistant?.toolSteps?.at(-1)?.status).toBe('interrupted')
      expect(assistant?.process?.some((entry) => entry.kind === 'steer')).toBe(true)

      controller.abort()
      await reader.cancel().catch(() => {})
    } finally {
      vi.useRealTimers()
    }

    // Prose-already-streaming run rejects in-turn steer with 409 prose_already_streaming and accepts supersedeRunId fallback cleanly.
    const proseSteerRes = router.handle(`/runs/${DEMO_RUNNING_CHAT_RUN_ID}/steers`, {
      method: 'POST',
      body: JSON.stringify({ text: '补充一段迁移注意事项', requestId: 'req-demo-prose-steer' }),
    })
    expect(proseSteerRes.status).toBe(409)
    expect(ApiError.parse(await proseSteerRes.json()).error.code).toBe('prose_already_streaming')

    const supersedeRes = router.handle(`/conversations/${DEMO_RUNNING_CHAT_CONVERSATION_ID}/runs`, {
      method: 'POST',
      body: JSON.stringify({
        message: '补充一段迁移注意事项',
        requestId: 'req-demo-supersede-1',
        supersedeRunId: DEMO_RUNNING_CHAT_RUN_ID,
      }),
    })
    expect(supersedeRes.status).toBe(202)
    const supersededSnap = ConversationSnapshot.parse(
      await router.handle(`/conversations/${DEMO_RUNNING_CHAT_CONVERSATION_ID}`).json(),
    )
    const steeredPrev = supersededSnap.messages.find((m) => m.finishReason === 'steered')
    expect(steeredPrev?.status).toBe('interrupted')
  })

  test('serves schema-valid read-only workspace browse, search and Git endpoints in demo mode', async () => {
    const router = new DemoRouter('workbench')

    const treeRes = router.handle('/projects/demo-proj-ashore/workspace/tree')
    expect(treeRes.status).toBe(200)
    const tree = WorkspaceTreeResponse.parse(await treeRes.json())
    expect(tree.entries.some((entry) => entry.path === '.env.local' && entry.locked)).toBe(true)

    const blockedRes = router.handle('/projects/demo-proj-ashore/workspace/file?path=.env.local')
    expect(blockedRes.status).toBe(400)

    const fileRes = router.handle(
      '/projects/demo-proj-ashore/workspace/file?path=src%2Fworkbench.ts',
    )
    expect(fileRes.status).toBe(200)
    const file = WorkspaceFileResponse.parse(await fileRes.json())
    expect(file.language).toBe('typescript')
    expect(file.content).toContain('formatQuoteRef')

    const searchRes = router.handle('/projects/demo-proj-ashore/workspace/search?q=formatQuoteRef')
    expect(searchRes.status).toBe(200)
    const search = WorkspaceSearchResponse.parse(await searchRes.json())
    expect(search.matches).toHaveLength(1)
    expect(search.matches[0]?.path).toBe('src/workbench.ts')

    const gitStatusRes = router.handle('/projects/demo-proj-ashore/workspace/git/status')
    expect(gitStatusRes.status).toBe(200)
    const gitStatus = WorkspaceGitStatusResponse.parse(await gitStatusRes.json())
    expect(gitStatus.available).toBe(true)
    expect(gitStatus.entries.length).toBeGreaterThan(0)

    const gitDiffRes = router.handle(
      '/projects/demo-proj-ashore/workspace/git/diff?path=src%2Fworkbench.ts&scope=unstaged',
    )
    expect(gitDiffRes.status).toBe(200)
    const gitDiff = WorkspaceGitDiffResponse.parse(await gitDiffRes.json())
    expect(gitDiff.diff).toContain('+  if (!startLine)')

    const stagedDiffRes = router.handle(
      '/projects/demo-proj-ashore/workspace/git/diff?path=src%2Fworkbench.ts&scope=staged',
    )
    expect(stagedDiffRes.status).toBe(200)
    const stagedDiff = WorkspaceGitDiffResponse.parse(await stagedDiffRes.json())
    expect(stagedDiff.diff).toContain(
      '+export type WorkbenchTab = "review" | "files" | "git" | "preview" | "runs"',
    )
  })
})

describe('dev fetch transport matching, latency and single-shot fault injection', () => {
  test('extractApiPath matches Web relative base and Electron app:// base while skipping unrelated URLs', () => {
    expect(extractApiPath('/api/v1/meta', '/api/v1', 'http://127.0.0.1:5173')).toBe('/meta')
    expect(
      extractApiPath('/api/v1/model?instanceId=a&modelId=b', '/api/v1', 'http://127.0.0.1:5173'),
    ).toBe('/model?instanceId=a&modelId=b')
    expect(extractApiPath('/assets/inter.woff2', '/api/v1', 'http://127.0.0.1:5173')).toBeNull()
    expect(extractApiPath('app://desktop/api/v1/conversations', 'app://desktop/api/v1')).toBe(
      '/conversations',
    )
    expect(extractApiPath('http://127.0.0.1:5173/@vite/client', 'app://desktop/api/v1')).toBeNull()
  })

  test('supports abortable artificial latency and self-resetting 503 / SSE fault injection', async () => {
    const passthrough = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })),
    )
    const devFetch = createDevFetch(passthrough, {
      apiBase: '/api/v1',
      origin: 'http://127.0.0.1:5173',
    })

    // Non-API URL bypasses latency and fault injection completely.
    setDevLatencyMs(1500)
    setDevNextFault('503')
    await devFetch('/assets/font.woff2')
    expect(passthrough).toHaveBeenCalledTimes(1)
    expect(getDevToolsState().nextFault).toBe('503')

    // Abortable latency rejects immediately when aborted.
    const abortController = new AbortController()
    const pending = devFetch('/api/v1/meta', { signal: abortController.signal })
    abortController.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })

    // Single-shot 503 fires once and auto-clears.
    setDevLatencyMs(0)
    const faulted = await devFetch('/api/v1/meta')
    expect(faulted.status).toBe(503)
    expect(getDevToolsState().nextFault).toBeNull()

    // Demo mode intercepts subsequent API calls without touching passthrough.
    setDevDemoEnabled(true)
    setDevDemoScenario('workbench')
    const demoMetaRes = await devFetch('/api/v1/meta')
    expect(demoMetaRes.status).toBe(200)
    const demoMetaBody = (await demoMetaRes.json()) as unknown
    expect(() => ServiceMeta.parse(demoMetaBody)).not.toThrow()
    expect(passthrough).toHaveBeenCalledTimes(1)

    // SSE disconnect fault only fires on /runs/:id/events and auto-clears.
    setDevNextFault('sse_disconnect')
    const listRes = await devFetch('/api/v1/conversations')
    expect(listRes.status).toBe(200)
    expect(getDevToolsState().nextFault).toBe('sse_disconnect')

    const sseFault = await devFetch('/api/v1/runs/demo-run-1/events')
    expect(sseFault.status).toBe(503)
    expect(getDevToolsState().nextFault).toBeNull()
  })

  test('locks demo data source in UI-only mode while allowing scenario switches', async () => {
    const passthrough = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })),
    )
    const devFetch = createDevFetch(passthrough, {
      apiBase: '/api/v1',
      origin: 'http://127.0.0.1:5174',
    })

    resetDevToolsState({ demoLocked: true, demoEnabled: false })
    expect(getDevToolsState().demoLocked).toBe(true)
    expect(getDevToolsState().demoEnabled).toBe(true)

    // Attempting to turn off demo data in UI-only mode is ignored.
    setDevDemoEnabled(false)
    expect(getDevToolsState().demoEnabled).toBe(true)

    // Scenario switching still works while staying intercepted in memory.
    setDevDemoScenario('unconfigured')
    expect(getDevToolsState().scenario).toBe('unconfigured')
    expect(getDevToolsState().demoEnabled).toBe(true)

    const metaRes = await devFetch('/api/v1/meta')
    expect(metaRes.status).toBe(200)
    const meta = ServiceMeta.parse(await metaRes.json())
    expect(meta.configured).toBe(false)
    expect(passthrough).not.toHaveBeenCalled()
  })
})
