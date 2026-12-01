import {
  Agent,
  Dispatcher,
  EnvHttpProxyAgent,
  ProxyAgent,
  setGlobalDispatcher,
  type Dispatcher as DispatcherTypes,
} from 'undici8'

export type ProxyResolver = (url: string) => Promise<string>

export interface RuntimeNetworkOptions {
  /** Resolves a Chromium/PAC proxy string (e.g. `PROXY 127.0.0.1:7890; DIRECT`) for an origin URL. */
  resolveProxy?: ProxyResolver | null
}

const CACHE_TTL_MS = 2_000
const MAX_CACHED_ORIGINS = 128
const MAX_PROXY_AGENTS = 16
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const PAC_SCHEMES: Readonly<Record<string, 'http' | 'https' | 'socks5'>> = {
  PROXY: 'http',
  HTTP: 'http',
  HTTPS: 'https',
  SOCKS: 'socks5',
  SOCKS5: 'socks5',
}

function forwardHandler(
  handler: DispatcherTypes.DispatchHandler,
  overrides: Partial<DispatcherTypes.DispatchHandler>,
): DispatcherTypes.DispatchHandler {
  return {
    onRequestStart: (...args) => handler.onRequestStart?.(...args),
    onRequestUpgrade: (...args) => handler.onRequestUpgrade?.(...args),
    onResponseStart: (...args) => handler.onResponseStart?.(...args),
    onResponseData: (...args) => handler.onResponseData?.(...args),
    onResponseEnd: (...args) => handler.onResponseEnd?.(...args),
    onResponseError: (...args) => handler.onResponseError?.(...args),
    onResponseStarted: () => handler.onResponseStarted?.(),
    onBodySent: (...args) => handler.onBodySent?.(...args),
    onRequestSent: () => handler.onRequestSent?.(),
    ...overrides,
  }
}

// Enforce redirects at the dispatcher, including SDKs that do not accept a
// caller-supplied fetch (Google GenAI).
const rejectRedirects: DispatcherTypes.DispatchInterceptor = (dispatch) => (options, handler) =>
  dispatch(
    options,
    forwardHandler(handler, {
      onResponseStart(controller, status, headers, statusMessage) {
        if (REDIRECT_STATUSES.has(status)) {
          controller.abort(new Error('Model service redirects are disabled'))
          return
        }
        handler.onResponseStart?.(controller, status, headers, statusMessage)
      },
    }),
  )

function hasEnvProxy(): boolean {
  return Boolean(
    process.env.http_proxy?.trim() ||
    process.env.HTTP_PROXY?.trim() ||
    process.env.https_proxy?.trim() ||
    process.env.HTTPS_PROXY?.trim(),
  )
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname
    .replace(/^\[(.+)\]$/, '$1')
    .replace(/\.$/, '')
    .toLowerCase()
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    /^127(?:\.\d{1,3}){3}$/.test(host) ||
    /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(host)
  )
}

/** Parses Electron's PAC proxy string and returns the first supported proxy URI, or `null` for direct. */
export function parsePacProxy(value: string): string | null {
  for (const raw of value.split(';')) {
    const parts = raw.trim().split(/\s+/)
    const directive = parts[0]?.toUpperCase()
    if (directive === 'DIRECT') return null
    const scheme = directive && parts.length === 2 ? PAC_SCHEMES[directive] : undefined
    const authority = parts[1]
    if (!scheme || !authority || /[\s/?#@]/.test(authority)) continue
    try {
      const url = new URL(`${scheme}://${authority}`)
      if (url.hostname && (url.pathname === '' || url.pathname === '/') && !url.search && !url.hash)
        return `${url.protocol}//${url.host}`
    } catch {
      // Skip malformed entries and evaluate the next candidate.
    }
  }
  return null
}

function parseOrigin(origin: DispatcherTypes.DispatchOptions['origin']): URL | null {
  try {
    if (origin instanceof URL) return origin
    if (typeof origin === 'string' && origin) return new URL(origin)
  } catch {
    return null
  }
  return null
}

interface DispatcherOptionDefaults {
  webSocketOptions?: unknown
  eventSourceOptions?: unknown
}

class SystemProxyDispatcher extends Dispatcher {
  private readonly directAgent = new Agent()
  private readonly proxyAgents = new Map<string, ProxyAgent>()
  private readonly cache = new Map<string, { uri: string | null; expiresAt: number }>()
  private readonly resolveProxy: ProxyResolver
  private closed = false

  constructor(resolveProxy: ProxyResolver) {
    super()
    this.resolveProxy = resolveProxy
  }

  get webSocketOptions(): unknown {
    return (this.directAgent as DispatcherOptionDefaults).webSocketOptions
  }

  get eventSourceOptions(): unknown {
    return (this.directAgent as DispatcherOptionDefaults).eventSourceOptions
  }

  private agentFor(uri: string | null): Dispatcher {
    if (!uri) return this.directAgent
    const existing = this.proxyAgents.get(uri)
    if (existing) return existing
    if (this.proxyAgents.size >= MAX_PROXY_AGENTS) {
      const oldest = this.proxyAgents.keys().next().value
      if (oldest !== undefined) {
        void this.proxyAgents
          .get(oldest)
          ?.close()
          .catch(() => {})
        this.proxyAgents.delete(oldest)
      }
    }
    const created = new ProxyAgent(uri)
    this.proxyAgents.set(uri, created)
    return created
  }

  private lookup(origin: string): Promise<string | null> {
    // Pass origin-only URL so request paths and query credentials never cross IPC or PAC.
    return this.resolveProxy(`${origin}/`).then(
      (pac) => {
        const uri = typeof pac === 'string' ? parsePacProxy(pac) : null
        if (this.cache.size >= MAX_CACHED_ORIGINS) this.cache.clear()
        this.cache.set(origin, { uri, expiresAt: Date.now() + CACHE_TTL_MS })
        return uri
      },
      () => null,
    )
  }

  override dispatch(
    options: DispatcherTypes.DispatchOptions,
    handler: DispatcherTypes.DispatchHandler,
  ): boolean {
    if (this.closed) {
      const error = new Error('Network dispatcher is closed')
      if (!handler.onResponseError) throw error
      handler.onResponseError(null as unknown as DispatcherTypes.DispatchController, error)
      return false
    }

    const origin = parseOrigin(options.origin)
    if (
      !origin ||
      (origin.protocol !== 'http:' && origin.protocol !== 'https:') ||
      isLoopbackHost(origin.hostname)
    ) {
      return this.directAgent.dispatch(options, handler)
    }

    const cached = this.cache.get(origin.origin)
    if (cached && cached.expiresAt > Date.now()) {
      return this.agentFor(cached.uri).dispatch(options, handler)
    }

    let aborted = false
    let abortReason: Error | null = null
    let paused = false
    let settled = false
    let inner: DispatcherTypes.DispatchController | null = null

    const reportError = (error: Error): void => {
      if (settled) return
      settled = true
      handler.onResponseError?.(inner ?? controller, error)
    }

    const controller: DispatcherTypes.DispatchController = {
      get aborted() {
        return inner ? inner.aborted : aborted
      },
      get paused() {
        return inner ? inner.paused : paused
      },
      get reason() {
        return inner ? inner.reason : abortReason
      },
      get rawHeaders() {
        return inner?.rawHeaders ?? null
      },
      get rawTrailers() {
        return inner?.rawTrailers ?? null
      },
      abort(reason: Error) {
        if (aborted) return
        const error = reason ?? new Error('Request aborted')
        aborted = true
        abortReason = error
        if (inner) inner.abort(error)
        else reportError(error)
      },
      pause() {
        paused = true
        inner?.pause()
      },
      resume() {
        paused = false
        inner?.resume()
      },
    }

    // Bind abort/cancel hooks synchronously before awaiting async proxy lookup.
    handler.onRequestStart?.(controller, {})
    if (aborted) return false

    void this.lookup(origin.origin).then((uri) => {
      if (aborted || settled) return
      if (this.closed) {
        reportError(new Error('Network dispatcher is closed'))
        return
      }
      try {
        this.agentFor(uri).dispatch(
          options,
          forwardHandler(handler, {
            onRequestStart(actual) {
              inner = actual
              if (aborted) actual.abort(abortReason ?? new Error('Request aborted'))
              else if (paused) actual.pause()
            },
            onResponseEnd(actual, trailers) {
              if (settled) return
              settled = true
              handler.onResponseEnd?.(actual, trailers)
            },
            onResponseError(_actual, error) {
              reportError(error)
            },
          }),
        )
      } catch (error) {
        reportError(error instanceof Error ? error : new Error(String(error), { cause: error }))
      }
    })

    return true
  }

  private drain(stop: (agent: Dispatcher) => Promise<void>): Promise<void> {
    this.closed = true
    this.cache.clear()
    const agents: Dispatcher[] = [this.directAgent, ...this.proxyAgents.values()]
    this.proxyAgents.clear()
    return Promise.allSettled(agents.map(stop)).then(() => undefined)
  }

  override close(): Promise<void>
  override close(callback: () => void): void
  override close(callback?: () => void): Promise<void> | void {
    const work = this.drain((agent) => agent.close())
    if (!callback) return work
    void work.then(() => callback())
  }

  override destroy(): Promise<void>
  override destroy(err: Error | null): Promise<void>
  override destroy(callback: () => void): void
  override destroy(err: Error | null, callback: () => void): void
  override destroy(
    errOrCallback?: Error | null | (() => void),
    callback?: () => void,
  ): Promise<void> | void {
    const err = typeof errOrCallback === 'function' ? null : (errOrCallback ?? null)
    const done = typeof errOrCallback === 'function' ? errOrCallback : callback
    const work = this.drain((agent) => agent.destroy(err))
    if (!done) return work
    void work.then(() => done())
  }
}

let applied = false
let currentResolver: ProxyResolver | undefined
let currentDispatcher: Dispatcher | undefined

// The SDK imports Undici 8, replacing Node's environment-proxy dispatcher.
// Apply this policy explicitly at service startup and reapply after SDK imports
// without losing a previously configured desktop system-proxy resolver.
export function applyNetworkPolicy({
  force = false,
  resolveProxy,
}: {
  force?: boolean
  resolveProxy?: ProxyResolver | null
} = {}): void {
  const reconfigured = resolveProxy !== undefined
  if (applied && !force && !reconfigured) return
  if (reconfigured) currentResolver = resolveProxy ?? undefined
  if (!currentDispatcher || reconfigured) {
    const base: Dispatcher =
      currentResolver && !hasEnvProxy()
        ? new SystemProxyDispatcher(currentResolver)
        : new EnvHttpProxyAgent()
    currentDispatcher = base.compose(rejectRedirects)
  }
  applied = true
  setGlobalDispatcher(currentDispatcher)
}
