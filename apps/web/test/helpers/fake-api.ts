import type { Request, Route } from '@playwright/test'
import type {
  Conversation,
  ConversationSnapshot,
  ExecutionMode,
  Message,
  Project,
  Run,
  ThinkingLevel,
} from '@/api'

type FulfillOptions = NonNullable<Parameters<Route['fulfill']>[0]>

function base64ByteLength(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
  return Math.floor((data.length * 3) / 4) - padding
}

export interface DeferredRead<TRequest = Request> {
  started: Promise<TRequest>
  resume: (replacement?: FulfillOptions) => void
}

export interface DeferredRun {
  started: Promise<void>
  resume: () => void
}

export interface RunRequestBody {
  message?: string
  requestId: string
  draftId?: string
  projectId?: string
  executionMode?: ExecutionMode
  expectedExecutionMode?: ExecutionMode
  mcpServerIds?: string[]
  expectedMcpServerIds?: string[]
  supersedeRunId?: string
  expectedTarget?: { instanceId: string; modelId: string }
  thinkingLevel?: ThinkingLevel
  attachments?: Array<{
    name: string
    mimeType: 'text/plain' | 'image/png' | 'image/jpeg'
    data: string
  }>
}

// Script HTTP/SSE responses for browser E2E scenarios; server tests own run execution
// and persistence guarantees.
export function fakeApi() {
  const conversations = new Map<string, Conversation>()
  const projects = new Map<string, Project>()
  const snapshots = new Map<string, ConversationSnapshot>()
  const runs = new Map<string, Run>()
  const draftRuns = new Map<string, { run: Run; requestId: string }>()
  let pins: string[] = []
  let configured = true
  let apiVersion = 1
  let projectTools = false
  let thinkingLevels: ThinkingLevel[] | undefined
  let snapshotFailures = 0
  let nextId = 0
  let behavior = 'complete'
  let eventReads = 0
  let recoveryReads = 0
  let lastRequest: RunRequestBody | undefined
  let delayedRun: { begin: () => void; wait: Promise<void>; afterAcceptance: boolean } | undefined
  let nextDelta: string | undefined
  let nextThinking: string | undefined
  let holdAfterThinking = false
  const delayedReads = new Map<
    string,
    {
      started: PromiseWithResolvers<unknown>
      gate: PromiseWithResolvers<FulfillOptions | undefined>
    }
  >()
  let clock = Date.now()
  const stamp = () => new Date(++clock).toISOString()
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
  const event = (snapshot: ConversationSnapshot, payload: Record<string, unknown>) => ({
    apiVersion: 1,
    conversationId: snapshot.conversation.id,
    runId: snapshot.run!.id,
    sequence: snapshot.sequence,
    ...payload,
  })
  const sse = (events: Array<Record<string, unknown>>) =>
    events
      .map((value) => `event: ${String(value.type)}\ndata: ${JSON.stringify(value)}\n\n`)
      .join('')
  const list = () => [
    ...pins
      .map((id) => conversations.get(id))
      .filter((item): item is Conversation => Boolean(item)),
    ...[...conversations.values()]
      .filter((item) => !item.pinned)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
  ]
  function createConversation(projectId?: string, executionMode?: ExecutionMode): Conversation {
    const project = projectId ? projects.get(projectId) : undefined
    const conversation: Conversation = {
      id: `conversation-${++nextId}`,
      title: project?.workspaceName ?? '新对话',
      createdAt: stamp(),
      updatedAt: stamp(),
      pinned: false,
      ...(project
        ? {
            agent: {
              projectId: project.id,
              workspaceName: project.workspaceName,
              executionMode: executionMode ?? project.executionMode ?? 'auto_edit',
            },
          }
        : {}),
    }
    conversations.set(conversation.id, conversation)
    snapshots.set(conversation.id, { conversation, messages: [], run: null, sequence: 0 })
    return conversation
  }

  return {
    enableProjects() {
      projectTools = true
    },
    setThinkingLevels(levels?: readonly ThinkingLevel[]) {
      thinkingLevels = levels ? [...levels] : undefined
    },
    registerProject(id: string, name: string, workspaceName = name) {
      const project = { id, name, workspaceName }
      projects.set(id, project)
      return project
    },
    setBehavior(value: string) {
      behavior = value
      if (value === 'complete') holdAfterThinking = false
    },
    appendNextDelta(value: string) {
      nextDelta = value
      holdAfterThinking = false
    },
    appendNextThinking(value: string, { hold = false } = {}) {
      nextThinking = value
      holdAfterThinking = hold
    },
    setConfigured(value: boolean) {
      configured = value
    },
    setApiVersion(value: number) {
      apiVersion = value
    },
    deferNextRun({ afterAcceptance = false } = {}): DeferredRun {
      const started = Promise.withResolvers<void>()
      const gate = Promise.withResolvers<void>()
      delayedRun = { begin: started.resolve, wait: gate.promise, afterAcceptance }
      return { started: started.promise, resume: gate.resolve }
    },
    deferNextRead<TRequest = Request>(path: string): DeferredRead<TRequest> {
      const started = Promise.withResolvers<unknown>()
      const gate = Promise.withResolvers<FulfillOptions | undefined>()
      delayedReads.set(path, { started, gate })
      return { started: started.promise as Promise<TRequest>, resume: gate.resolve }
    },
    get runCount() {
      return runs.size
    },
    get eventReads() {
      return eventReads
    },
    get recoveryReads() {
      return recoveryReads
    },
    get lastRequest() {
      return lastRequest
    },
    async handle(route: Route) {
      const request = route.request()
      const response = await dispatch({
        url: request.url(),
        method: request.method(),
        request,
        readJson: () => Promise.resolve(request.postDataJSON() as unknown),
      })
      if (response === 'abort') return route.abort('failed')
      return route.fulfill(response)
    },
    async handleFetch(request: globalThis.Request): Promise<Response> {
      const response = await dispatch({
        url: request.url,
        method: request.method,
        request,
        readJson: async () => {
          const text = await request.text()
          return text ? (JSON.parse(text) as unknown) : null
        },
      })
      if (response === 'abort') return Response.error()
      const status = response.status ?? 200
      if (status === 204) return new Response(null, { status })
      const headers = new Headers(response.headers)
      if (response.json !== undefined) {
        headers.set('content-type', response.contentType ?? 'application/json')
        return new Response(JSON.stringify(response.json), { status, headers })
      }
      if (response.contentType) headers.set('content-type', response.contentType)
      const body = typeof response.body === 'string' ? response.body : null
      return new Response(body, { status, headers })
    },
  }

  async function dispatch(input: {
    url: string
    method: string
    request: unknown
    readJson: () => Promise<unknown>
  }): Promise<FulfillOptions | 'abort'> {
    const url = new URL(input.url)
    const path = url.pathname.replace('/api/v1', '')
    const { method } = input
    const fulfill = async (response: FulfillOptions): Promise<FulfillOptions> => {
      const delayed = method === 'GET' ? delayedReads.get(path) : undefined
      if (delayed) {
        delayedReads.delete(path)
        delayed.started.resolve(input.request)
        const replacement = await delayed.gate.promise
        if (replacement) response = replacement
      }
      return response
    }
    const json = (body: unknown, status = 200) =>
      fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

    if (path === '/model-adapters')
      return json([
        {
          id: 'openai-chat',
          name: 'OpenAI Chat Completions',
          authentication: ['api-key', 'none'],
        },
      ])
    if (path === '/meta')
      return json({
        apiVersion,
        engine: projectTools || thinkingLevels ? 'pi' : 'mock',
        model: { provider: 'test', id: 'fixture-model' },
        configured,
        ...(thinkingLevels?.length ? { thinkingLevels } : {}),
        selection: null,
        target:
          projectTools || thinkingLevels
            ? { instanceId: 'test-provider', modelId: 'fixture-model' }
            : null,
        capabilities: {
          tools: projectTools,
          ...(projectTools ? { editFiles: true, runCommands: true } : {}),
        },
      })
    if (path === '/mcp-servers' && method === 'GET')
      return json({ enabled: false, stdioEnabled: false, servers: [] })
    if (path === '/projects' && method === 'GET') return json([...projects.values()])
    if (path.startsWith('/projects/') && method === 'PATCH') {
      const id = path.slice('/projects/'.length)
      const current = projects.get(id)
      if (!current)
        return json({ error: { code: 'project_not_found', message: '项目不存在' } }, 404)
      const patch = (await input.readJson()) as {
        name?: string
        shortName?: string | null
        color?: Project['color'] | null
        executionMode?: ExecutionMode | null
        mcpServerIds?: string[]
      }
      const project = { ...current }
      if (patch.name !== undefined) project.name = patch.name
      if (patch.shortName === null) delete project.shortName
      else if (patch.shortName !== undefined) project.shortName = patch.shortName
      if (patch.color === null) delete project.color
      else if (patch.color !== undefined) project.color = patch.color
      if (patch.executionMode === null) delete project.executionMode
      else if (patch.executionMode !== undefined) project.executionMode = patch.executionMode
      if (patch.mcpServerIds !== undefined) {
        if (patch.mcpServerIds.length) project.mcpServerIds = [...patch.mcpServerIds]
        else delete project.mcpServerIds
      }
      projects.set(id, project)
      return json(project)
    }
    if (path === '/model' && method === 'GET') {
      const selection = Object.fromEntries(url.searchParams)
      return json({
        model: { provider: 'test', id: selection.modelId },
        configured,
        selection,
        target: selection,
      })
    }
    if (path === '/conversations/events' && method === 'GET') {
      const items = [...snapshots.values()]
        .filter(
          (item) => item.run && (item.run.status === 'running' || item.run.status === 'cancelling'),
        )
        .map((item) => ({
          conversationId: item.conversation.id,
          activity: {
            status: item.run!.status,
            runId: item.run!.id,
            updatedAt: item.run!.updatedAt,
          },
        }))
      return fulfill({
        contentType: 'text/event-stream',
        body: sse([{ apiVersion: 1, type: 'activity.snapshot', items }]),
      })
    }
    if (path === '/conversations' && method === 'GET') return json(list())
    if (path === '/conversations' && method === 'POST') {
      const payload = (await input.readJson()) as {
        projectId?: string
        executionMode?: ExecutionMode
      } | null
      return json(createConversation(payload?.projectId, payload?.executionMode), 201)
    }

    const id = path.split('/')[2] ?? ''
    const missingSubmission = () =>
      json({ error: { code: 'submission_not_found', message: '发送结果待确认' } }, 404)
    const deletedConversation = () =>
      json({ error: { code: 'conversation_deleted', message: '会话已删除' } }, 410)

    if (path.startsWith('/runs/drafts/') && method === 'GET') {
      recoveryReads++
      const draftId = path.split('/').at(-1) ?? ''
      const found = draftRuns.get(draftId)
      if (!found) return missingSubmission()
      return snapshots.has(found.run.conversationId)
        ? json({ ...found.run, requestId: found.requestId })
        : deletedConversation()
    }
    if (path.includes('/runs/requests/') && method === 'GET') {
      recoveryReads++
      if (!snapshots.has(id)) return deletedConversation()
      const requestId = path.split('/').at(-1) ?? ''
      const run = runs.get(`${id}:${requestId}`)
      return run ? json({ ...run, requestId }) : missingSubmission()
    }
    if (path.endsWith('/pin-order') && method === 'PUT') {
      const { targetId, position } = (await input.readJson()) as {
        targetId: string
        position: 'before' | 'after'
      }
      if (!pins.includes(id) || !pins.includes(targetId))
        return json(
          { error: { code: 'pin_order_conflict', message: '置顶列表已变化，请重新调整顺序。' } },
          409,
        )
      if (id !== targetId) {
        pins = pins.filter((pin) => pin !== id)
        pins.splice(pins.indexOf(targetId) + Number(position === 'after'), 0, id)
      }
      return json(list())
    }
    if (path.startsWith('/conversations/') && !path.endsWith('/runs')) {
      const snapshot = snapshots.get(id)
      if (!snapshot) return json({ error: { code: 'NOT_FOUND', message: '对话不存在' } }, 404)
      if (method === 'PATCH') {
        const { title, pinned, executionMode, mcpServerIds } = (await input.readJson()) as {
          title?: string
          pinned?: boolean
          executionMode?: ExecutionMode
          mcpServerIds?: string[]
        }
        if (title !== undefined) {
          snapshot.conversation.title = title
          snapshot.conversation.updatedAt = stamp()
        }
        if (pinned !== undefined && pinned !== snapshot.conversation.pinned) {
          pins = pinned ? [id, ...pins] : pins.filter((pin) => pin !== id)
          snapshot.conversation.pinned = pinned
        }
        if (executionMode !== undefined && snapshot.conversation.agent) {
          snapshot.conversation.agent = { ...snapshot.conversation.agent, executionMode }
        }
        if (mcpServerIds !== undefined) {
          if (mcpServerIds.length) snapshot.conversation.mcpServerIds = [...mcpServerIds]
          else delete snapshot.conversation.mcpServerIds
        }
        return json(snapshot.conversation)
      }
      if (method === 'DELETE') {
        pins = pins.filter((pin) => pin !== id)
        conversations.delete(id)
        snapshots.delete(id)
        return fulfill({ status: 204 })
      }
      if (snapshotFailures) {
        snapshotFailures--
        return 'abort'
      }
      return json({
        ...snapshot,
        ...(thinkingLevels?.length
          ? {
              model: {
                model: { provider: 'test', id: 'fixture-model' },
                configured,
                thinkingLevels,
                selection: { instanceId: 'test-provider', modelId: 'fixture-model' },
                target: { instanceId: 'test-provider', modelId: 'fixture-model' },
              },
            }
          : {}),
      })
    }

    const regenerate = path.startsWith('/runs/') && path.endsWith('/regenerate')
    const first = path === '/runs'
    if ((path.endsWith('/runs') || regenerate) && method === 'POST') {
      const body = (await input.readJson()) as RunRequestBody
      lastRequest = body
      const source = regenerate ? [...runs.values()].find((run) => run.id === id) : undefined
      if (regenerate && !source)
        return json({ error: { code: 'run_not_found', message: '任务不存在' } }, 404)
      const delay = delayedRun
      delayedRun = undefined
      if (delay && !delay.afterAcceptance) {
        delay.begin()
        await delay.wait
      }
      if (behavior === 'request-error')
        return json(
          { error: { code: 'engine_not_configured', message: '模型服务暂时不可用' } },
          503,
        )
      if (behavior === 'lost-before-acceptance') return 'abort'
      const firstRun = first && body.draftId ? draftRuns.get(body.draftId) : undefined
      if (firstRun)
        return snapshots.has(firstRun.run.conversationId)
          ? json({ ...firstRun.run, requestId: firstRun.requestId }, 202)
          : deletedConversation()
      const requestKey = `${first ? 'first' : (source?.conversationId ?? id)}:${body.requestId}`
      const existing = runs.get(requestKey)
      if (existing) return json(existing, 202)
      const conversationId = first
        ? createConversation(body.projectId, body.executionMode).id
        : (source?.conversationId ?? id)
      const snapshot = snapshots.get(conversationId)
      if (!snapshot) return json({ error: { code: 'NOT_FOUND', message: '对话不存在' } }, 404)
      if (source && snapshot.run?.id !== source.id)
        return json(
          { error: { code: 'reply_not_regenerable', message: '只能重新生成最新回复' } },
          409,
        )
      if (!first && !source && body.supersedeRunId) {
        const currentRun = snapshot.run
        const activeRun =
          currentRun && (currentRun.status === 'running' || currentRun.status === 'cancelling')
        const previousAssistant = snapshot.messages.at(-1)
        const stepApplying = previousAssistant?.toolSteps?.some(
          (step) => step.status === 'applying',
        )
        if (!activeRun || currentRun.id !== body.supersedeRunId || stepApplying)
          return json(
            { error: { code: 'conversation_busy', message: '当前任务无法被直接追问取代' } },
            409,
          )
        currentRun.status = 'cancelled'
        currentRun.updatedAt = stamp()
        if (previousAssistant?.role === 'assistant') {
          previousAssistant.status = 'interrupted'
          previousAssistant.finishReason = 'cancelled'
          if (previousAssistant.toolSteps) {
            previousAssistant.toolSteps = previousAssistant.toolSteps.map((step) => {
              if (step.status !== 'waiting_approval') return step
              const { approval: _approval, ...rest } = step
              return { ...rest, status: 'superseded' as const }
            })
          }
        }
        snapshot.sequence++
      }
      const run: Run = {
        id: `run-${++nextId}`,
        conversationId,
        status: 'running',
        createdAt: stamp(),
        updatedAt: stamp(),
        ...(body.thinkingLevel ? { thinkingLevel: body.thinkingLevel } : {}),
      }
      snapshot.run = run
      runs.set(requestKey, run)
      if (first && body.draftId) draftRuns.set(body.draftId, { run, requestId: body.requestId })
      if (behavior === 'snapshot-error-once') snapshotFailures++
      if (source) {
        const assistant = snapshot.messages.at(-1)!
        assistant.content = ''
        delete assistant.thinking
        assistant.status = 'streaming'
        delete assistant.finishReason
      } else {
        const userMessage: Message = {
          id: `user-${nextId}`,
          role: 'user',
          content: body.message ?? '',
          createdAt: stamp(),
          status: 'complete',
          ...(body.attachments
            ? {
                attachments: body.attachments.map(({ name, mimeType, data }) => ({
                  name,
                  mimeType,
                  size: base64ByteLength(data),
                })),
              }
            : {}),
        }
        const assistantMessage: Message = {
          id: `assistant-${nextId}`,
          role: 'assistant',
          content: '',
          createdAt: stamp(),
          status: 'streaming',
        }
        snapshot.messages.push(userMessage, assistantMessage)
      }
      snapshot.sequence++
      snapshot.conversation.updatedAt = stamp()
      if (delay?.afterAcceptance) {
        delay.begin()
        await delay.wait
      }
      if (behavior === 'lost-run-response') return 'abort'
      return json(first && body.draftId ? { ...run, requestId: body.requestId } : run, 202)
    }

    if (path.startsWith('/runs/')) {
      const snapshot = [...snapshots.values()].find((item) => item.run?.id === id)
      if (!snapshot || !snapshot.run)
        return json({ error: { code: 'NOT_FOUND', message: '任务不存在' } }, 404)
      const assistant = snapshot.messages.at(-1)!
      if (path.endsWith('/cancel')) {
        snapshot.run.status = 'cancelled'
        assistant.status = 'interrupted'
        assistant.finishReason = 'cancelled'
        snapshot.sequence++
        return json(snapshot.run)
      }
      eventReads++
      if (behavior === 'event-errors') {
        return eventReads === 1
          ? json({ error: { code: 'shutting_down', message: '服务正在停止' } }, 503)
          : json({ error: { code: 'run_not_found', message: '任务不存在' } }, 404)
      }
      if (behavior === 'interrupted' && snapshot.run.status === 'running') {
        snapshot.run.status = 'interrupted'
        assistant.status = 'interrupted'
        assistant.finishReason = 'interrupted'
        snapshot.sequence += 2
      }
      const initial = event(snapshot, { type: 'snapshot', snapshot: clone(snapshot) })
      if (behavior === 'incompatible-events') {
        return fulfill({
          contentType: 'text/event-stream',
          body: sse([{ ...initial, apiVersion: 2 }]),
        })
      }
      if (behavior === 'invalid-payload') {
        return fulfill({
          contentType: 'text/event-stream',
          body: sse([initial, event(snapshot, { type: 'message.delta', messageId: assistant.id })]),
        })
      }
      const events: Array<Record<string, unknown>> = [initial]
      if (snapshot.run.status !== 'running')
        return fulfill({ contentType: 'text/event-stream', body: sse(events) })
      if (nextThinking) {
        const thinkingDelta = nextThinking
        nextThinking = undefined
        assistant.thinking = (assistant.thinking ?? '') + thinkingDelta
        snapshot.sequence++
        events.push(
          event(snapshot, {
            type: 'message.thinking_delta',
            messageId: assistant.id,
            delta: thinkingDelta,
          }),
        )
        if (holdAfterThinking)
          return fulfill({ contentType: 'text/event-stream', body: sse(events) })
      }
      if (holdAfterThinking) return fulfill({ contentType: 'text/event-stream', body: sse(events) })
      if (!assistant.content || nextDelta) {
        const delta =
          nextDelta ?? '**你好**，这是一段回复。<img src="x" onerror="window.__unsafe = true">'
        nextDelta = undefined
        assistant.content += delta
        snapshot.sequence++
        events.push(
          event(snapshot, {
            type: 'message.delta',
            messageId: assistant.id,
            delta,
          }),
        )
      }
      if (behavior === 'complete' || behavior === 'run-error') {
        snapshot.sequence++
        assistant.status = behavior === 'run-error' ? 'interrupted' : 'complete'
        if (behavior === 'run-error') assistant.finishReason = 'failed'
        events.push(event(snapshot, { type: 'message.completed', message: clone(assistant) }))
        snapshot.run.status = behavior === 'run-error' ? 'failed' : 'completed'
        if (behavior === 'run-error') snapshot.run.error = '生成过程中发生错误'
        snapshot.sequence++
        events.push(event(snapshot, { type: 'run.updated', run: clone(snapshot.run) }))
      }
      return fulfill({ contentType: 'text/event-stream', body: sse(events) })
    }

    return json({ error: { code: 'NOT_FOUND', message: '未知接口' } }, 404)
  }
}

export type FakeApi = ReturnType<typeof fakeApi>
