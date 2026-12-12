import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/platform', () => ({
  platform: { apiBaseUrl: '' },
}))
import {
  ApiError,
  Conversation,
  ConversationSnapshot,
  Conversations,
  McpServersState,
  ModelAdapters,
  ModelDefinitions,
  Projects,
  ProvidersState,
  Run,
  RunEvent,
  ServiceMeta,
} from '@/api'
import {
  DEMO_APPROVAL_CONVERSATION_ID,
  DEMO_APPROVAL_ID,
  DEMO_APPROVAL_RUN_ID,
  DEMO_CMD_APPROVAL_CONVERSATION_ID,
  DEMO_CMD_APPROVAL_ID,
  DEMO_CMD_APPROVAL_RUN_ID,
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

afterEach(() => {
  closeDemoRouterStreams()
  resetDevToolsState()
  resetDemoRouter('workbench')
})

describe('demo fixtures and router contract compliance', () => {
  const scenarios: readonly DemoScenarioId[] = ['workbench', 'approval', 'recovery', 'empty']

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

    const sseEvents = await collectSseEvents(router.handle(`/runs/${run.id}/events`))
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

  test('approval scenario holds SSE stream open and pushes completion events after approval decision', async () => {
    const router = new DemoRouter('approval')
    const sseResponse = router.handle(`/runs/${DEMO_APPROVAL_RUN_ID}/events`)
    expect(sseResponse.status).toBe(200)

    const approvalRes = router.handle(
      `/conversations/${DEMO_APPROVAL_CONVERSATION_ID}/runs/${DEMO_APPROVAL_RUN_ID}/approval`,
      {
        method: 'POST',
        body: JSON.stringify({ approvalId: DEMO_APPROVAL_ID, decision: 'approve' }),
      },
    )
    expect(approvalRes.status).toBe(204)

    const events = await collectSseEvents(sseResponse)
    expect(events.map((event) => event.type)).toEqual([
      'snapshot',
      'message.tools_updated',
      'message.delta',
      'message.completed',
      'run.updated',
    ])
    const toolUpdate = events[1]
    expect(toolUpdate?.type).toBe('message.tools_updated')
    if (toolUpdate?.type === 'message.tools_updated') {
      expect(toolUpdate.toolSteps[1]?.status).toBe('completed')
      expect(toolUpdate.toolSteps[1]?.appliedDiff).toBeTruthy()
    }
  })

  test('approval scenario resolves command approval with command output and recovery supports regenerate', async () => {
    const approvalRouter = new DemoRouter('approval')
    const cmdSse = approvalRouter.handle(`/runs/${DEMO_CMD_APPROVAL_RUN_ID}/events`)
    const cmdApproval = approvalRouter.handle(
      `/conversations/${DEMO_CMD_APPROVAL_CONVERSATION_ID}/runs/${DEMO_CMD_APPROVAL_RUN_ID}/approval`,
      {
        method: 'POST',
        body: JSON.stringify({ approvalId: DEMO_CMD_APPROVAL_ID, decision: 'approve' }),
      },
    )
    expect(cmdApproval.status).toBe(204)
    const cmdEvents = await collectSseEvents(cmdSse)
    const cmdToolUpdate = cmdEvents[1]
    expect(cmdToolUpdate?.type).toBe('message.tools_updated')
    if (cmdToolUpdate?.type === 'message.tools_updated') {
      expect(cmdToolUpdate.toolSteps[0]?.status).toBe('completed')
      expect(cmdToolUpdate.toolSteps[0]?.command?.program).toBe('node.exe')
      expect(cmdToolUpdate.toolSteps[0]?.output).toContain('5 tests passed')
    }

    const recoveryRouter = new DemoRouter('recovery')
    const regenRes = recoveryRouter.handle(
      '/conversations/demo-conv-cancelled/runs/demo-run-cancelled-1/regenerate',
      {
        method: 'POST',
        body: JSON.stringify({ requestId: 'req-regen-12345678' }),
      },
    )
    expect(regenRes.status).toBe(202)
    const regenRun = Run.parse(await regenRes.json())
    const regenSnap = ConversationSnapshot.parse(
      await recoveryRouter.handle('/conversations/demo-conv-cancelled').json(),
    )
    expect(regenSnap.messages.filter((m) => m.role === 'user')).toHaveLength(1)
    expect(regenSnap.run?.id).toBe(regenRun.id)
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
})
