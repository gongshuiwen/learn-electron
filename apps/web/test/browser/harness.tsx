import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { expect } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type {
  AcpAgentsState,
  AcpAgentView,
  ChatGPTInstanceView,
  ConversationActivity,
  ConversationActivityEvent,
  ConversationSnapshot,
  EndpointInstanceView,
  McpServersState,
  McpServerView,
  ModelDefinition,
  ModelRef,
  ProvidersState,
} from '@/api'
import App from '@/app/App'
import { worker } from './msw'

const activeClients = new Set<QueryClient>()
let appMounted = false

export function consumeAppMounted(): boolean {
  const mounted = appMounted
  appMounted = false
  return mounted
}

export function createTestQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'always',
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: { networkMode: 'always', retry: false, gcTime: 0 },
    },
  })
  activeClients.add(client)
  return client
}

export async function clearTestClients(): Promise<void> {
  const clients = [...activeClients]
  activeClients.clear()
  for (const client of clients) {
    await client.cancelQueries()
    client.clear()
  }
}

export function makeModel(id: string, overrides: Partial<ModelDefinition> = {}): ModelDefinition {
  return {
    id,
    name: overrides.name ?? id,
    contextWindow: 32_768,
    maxOutputTokens: 4_096,
    ...overrides,
  }
}

export function makeEndpoint(
  id: string,
  overrides: Partial<EndpointInstanceView> = {},
): EndpointInstanceView {
  return {
    id,
    kind: 'endpoint',
    revision: 1,
    vendor: 'custom',
    name: id,
    protocol: 'openai-chat',
    baseUrl: `https://${id}.example/v1`,
    authentication: 'none',
    compatibility: {},
    models: [makeModel(`${id}-model`)],
    hasCredential: false,
    hasHeaders: false,
    ...overrides,
  }
}

export function makeAccount(
  id: string,
  overrides: Partial<ChatGPTInstanceView> = {},
): ChatGPTInstanceView {
  return {
    id,
    kind: 'chatgpt',
    vendor: 'openai',
    name: id,
    status: 'connected',
    planUsage: true,
    ...overrides,
  }
}

export function makeMeta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    apiVersion: 1,
    engine: 'pi',
    model: { provider: 'test', id: 'fixture-model' },
    configured: true,
    selection: null,
    target: null,
    capabilities: { tools: false },
    ...overrides,
  }
}

export function makeProvidersState(overrides: Partial<ProvidersState> = {}): ProvidersState {
  return { instances: [], defaultSelection: null, chatgpt: { enabled: true }, ...overrides }
}

export function makeMcpServer(id: string, overrides: Partial<McpServerView> = {}): McpServerView {
  return {
    id,
    revision: 1,
    name: id,
    enabled: true,
    transport: {
      type: 'http',
      url: `https://${id}.example/mcp`,
      hasHeaders: false,
      headerNames: [],
    },
    timeoutSeconds: 60,
    approvalPolicy: 'always',
    disabledTools: [],
    status: 'idle',
    tools: [],
    ...overrides,
  }
}

export function makeMcpServersState(overrides: Partial<McpServersState> = {}): McpServersState {
  return { enabled: true, stdioEnabled: true, servers: [], ...overrides }
}

export function makeAcpAgent(id: string, overrides: Partial<AcpAgentView> = {}): AcpAgentView {
  return {
    id,
    name: id,
    preset: 'agy',
    enabled: true,
    command: 'agy',
    args: ['acp'],
    hasEnv: false,
    envKeys: [],
    timeoutMs: 30_000,
    status: 'idle',
    ...overrides,
  }
}

export function makeAcpAgentsState(overrides: Partial<AcpAgentsState> = {}): AcpAgentsState {
  return { enabled: true, profiles: [], ...overrides }
}

export interface RenderAppOptions {
  handlers?: RequestHandler[]
  selection?: ModelRef | null
  viewport?: { width: number; height: number }
  waitForWelcome?: boolean
}

export async function renderApp(options: RenderAppOptions = {}) {
  if (
    options.viewport &&
    (window.innerWidth !== options.viewport.width || window.innerHeight !== options.viewport.height)
  ) {
    await page.viewport(options.viewport.width, options.viewport.height)
  }
  const selection = options.selection ?? null
  worker.use(
    http.get('/api/v1/meta', () =>
      HttpResponse.json(
        makeMeta({
          model: { provider: 'test', id: selection?.modelId ?? 'fixture-model' },
          selection,
          target: selection,
        }),
      ),
    ),
    http.get('/api/v1/conversations', () => HttpResponse.json([])),
    http.get('/api/v1/projects', () => HttpResponse.json([])),
    http.get('/api/v1/model-adapters', () =>
      HttpResponse.json([
        {
          id: 'openai-chat',
          name: 'OpenAI Chat Completions',
          authentication: ['api-key', 'none'],
        },
      ]),
    ),
    http.get('/api/v1/model-providers', () =>
      HttpResponse.json(makeProvidersState({ defaultSelection: selection })),
    ),
    http.get('/api/v1/mcp-servers', () => HttpResponse.json(makeMcpServersState())),
    http.get('/api/v1/acp-agents', () => HttpResponse.json(makeAcpAgentsState())),
    http.get('/api/v1/projects/:projectId/workspace/git/status', () =>
      HttpResponse.json({ available: false, entries: [], truncated: false }),
    ),
  )
  if (options.handlers?.length) worker.use(...options.handlers)
  const hasCustomActivityHandler = options.handlers?.some(
    (handler) =>
      'info' in handler &&
      typeof handler.info === 'object' &&
      handler.info !== null &&
      'method' in handler.info &&
      'path' in handler.info &&
      handler.info.method === 'GET' &&
      handler.info.path === '/api/v1/conversations/events',
  )
  if (!hasCustomActivityHandler) {
    worker.use(
      http.get('/api/v1/conversations/events', ({ request }) =>
        sseConversationActivities([], request.signal),
      ),
    )
  }

  appMounted = true
  const queryClient = createTestQueryClient()
  const view = await render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  )
  if (options.waitForWelcome !== false) {
    await expect.element(page.getByRole('heading', { name: '从哪里开始？' })).toBeVisible()
  }
  return { ...view, queryClient }
}

export async function openSettingsApp(options?: {
  extraGateways?: number
  modelsPerGateway?: number
}) {
  const extraGateways = options?.extraGateways ?? 0
  const modelsPerGateway = options?.modelsPerGateway ?? 2
  const makeCatalog = (id: string, name: string, prefix: string, count: number) =>
    makeEndpoint(id, {
      name,
      models: Array.from({ length: count }, (_, index) =>
        makeModel(`${prefix.toLowerCase()}-${index + 1}`, { name: `${prefix} ${index + 1}` }),
      ),
    })
  const a = makeCatalog('gateway-a', 'Gateway A', 'Alpha', modelsPerGateway)
  const b = makeCatalog('gateway-b', 'Gateway B', 'Beta', modelsPerGateway)
  const instances = [
    a,
    b,
    ...Array.from({ length: extraGateways }, (_, i) =>
      makeCatalog(`gateway-${i}`, `Gateway ${i}`, 'Model', 1),
    ),
  ]
  let selection: ModelRef = { instanceId: a.id, modelId: a.models[0]!.id }

  await renderApp({
    viewport: { width: 1280, height: 720 },
    selection,
    handlers: [
      http.get('/api/v1/meta', () =>
        HttpResponse.json(
          makeMeta({
            model: { provider: 'Gateway', id: selection.modelId },
            selection,
            target: selection,
          }),
        ),
      ),
      http.get('/api/v1/model-providers', () =>
        HttpResponse.json(makeProvidersState({ defaultSelection: selection, instances })),
      ),
      http.put('/api/v1/model', async ({ request }) => {
        selection = (await request.json()) as ModelRef
        return HttpResponse.json(makeProvidersState({ defaultSelection: selection, instances }))
      }),
    ],
  })
}

export async function scrollHalfway(element: HTMLElement): Promise<number> {
  const next = Math.floor((element.scrollHeight - element.clientHeight) / 2)
  expect(next).toBeGreaterThan(0)
  if (element.scrollTop === next) return next
  await new Promise<void>((resolve) => {
    element.addEventListener('scroll', () => resolve(), { once: true })
    element.scrollTop = next
  })
  return element.scrollTop
}

export function sseSnapshot(snapshot: ConversationSnapshot, signal?: AbortSignal) {
  const payload = {
    apiVersion: 1,
    conversationId: snapshot.conversation.id,
    runId: snapshot.run?.id ?? 'run-none',
    sequence: snapshot.sequence,
    type: 'snapshot',
    snapshot,
  }
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(`id: ${snapshot.sequence}\ndata: ${JSON.stringify(payload)}\n\n`),
      )
      const close = () => {
        try {
          controller.close()
        } catch {
          // Stream already closed.
        }
      }
      if (signal?.aborted) close()
      else signal?.addEventListener('abort', close, { once: true })
    },
  })
  return new HttpResponse(stream, {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

export function sseConversationActivities(
  items: readonly { conversationId: string; activity: ConversationActivity }[],
  signal?: AbortSignal,
) {
  const payload: ConversationActivityEvent = {
    apiVersion: 1,
    type: 'activity.snapshot',
    items: [...items],
  }
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
      const close = () => {
        try {
          controller.close()
        } catch {
          // Stream already closed.
        }
      }
      if (signal?.aborted) close()
      else signal?.addEventListener('abort', close, { once: true })
    },
  })
  return new HttpResponse(stream, {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

export function createConversationActivityStream(
  initialItems: readonly { conversationId: string; activity: ConversationActivity }[] = [],
) {
  const encoder = new TextEncoder()
  const controllers = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const push = (event: ConversationActivityEvent) => {
    const chunk = encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
    for (const controller of [...controllers]) {
      try {
        controller.enqueue(chunk)
      } catch {
        controllers.delete(controller)
      }
    }
  }
  return {
    handler: http.get('/api/v1/conversations/events', ({ request }) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controllers.add(controller)
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                apiVersion: 1,
                type: 'activity.snapshot',
                items: [...initialItems],
              } satisfies ConversationActivityEvent)}\n\n`,
            ),
          )
          const close = () => {
            controllers.delete(controller)
            try {
              controller.close()
            } catch {
              // Stream already closed.
            }
          }
          if (request.signal.aborted) close()
          else request.signal.addEventListener('abort', close, { once: true })
        },
      })
      return new HttpResponse(stream, {
        headers: { 'Content-Type': 'text/event-stream' },
      })
    }),
    emitUpdate(conversationId: string, activity: ConversationActivity | null) {
      push({ apiVersion: 1, type: 'activity.updated', conversationId, activity })
    },
  }
}
