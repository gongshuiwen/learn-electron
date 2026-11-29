import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { expect } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type {
  ChatGPTInstanceView,
  EndpointInstanceView,
  ModelDefinition,
  ModelRef,
  ProvidersState,
} from '@/api'
import App from '@/app/App'
import { worker } from './msw'

const activeClients = new Set<QueryClient>()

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

export interface RenderAppOptions {
  handlers?: RequestHandler[]
  selection?: ModelRef | null
  viewport?: { width: number; height: number }
  waitForWelcome?: boolean
}

export async function renderApp(options: RenderAppOptions = {}) {
  if (options.viewport) await page.viewport(options.viewport.width, options.viewport.height)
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
  )
  if (options.handlers?.length) worker.use(...options.handlers)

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
