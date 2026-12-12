import { apiBase } from '@/api'
import { getDemoRouter } from './demo-router'
import { consumeDevNextFault, getDevToolsState, syncDevToolsDocumentState } from './state'

type FetchFn = typeof fetch

function waitWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  if (signal?.aborted)
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('The operation was aborted.', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function extractApiPath(
  input: RequestInfo | URL,
  base: string = apiBase,
  origin: string = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1',
): string | null {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (base.startsWith('/')) {
    try {
      const parsed = new URL(rawUrl, origin)
      if (parsed.origin !== origin) return null
      if (parsed.pathname === base) return `/${parsed.search}`
      return parsed.pathname.startsWith(`${base}/`)
        ? `${parsed.pathname.slice(base.length)}${parsed.search}`
        : null
    } catch {
      return null
    }
  }
  if (rawUrl === base) return '/'
  return rawUrl.startsWith(`${base}/`) ? rawUrl.slice(base.length) : null
}

function fault503(message: string): Response {
  return new Response(JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message } }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

export function createDevFetch(
  passthrough: FetchFn,
  options?: { apiBase?: string; origin?: string },
): FetchFn {
  const base = options?.apiBase ?? apiBase
  const origin = options?.origin

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const apiPath = extractApiPath(input, base, origin)
    if (!apiPath) return passthrough(input, init)

    const { latencyMs, demoEnabled } = getDevToolsState()
    if (latencyMs > 0) await waitWithAbort(latencyMs, init?.signal)

    const isSse = /^\/runs\/[^/]+\/events(?:\?|$)/.test(apiPath)
    if (isSse && consumeDevNextFault('sse_disconnect')) {
      return fault503('开发模式故障注入（SSE 断流）：模拟回复流连接中断。')
    }
    if (!isSse && consumeDevNextFault('503')) {
      return fault503('开发模式故障注入（503）：模拟本地服务暂不可用，请重试。')
    }

    return demoEnabled ? getDemoRouter().handle(apiPath, init) : passthrough(input, init)
  }
}

let uninstallHandle: (() => void) | null = null

export function installDevTransport(): () => void {
  syncDevToolsDocumentState()
  if (uninstallHandle) return uninstallHandle
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return () => {}

  const originalFetch = window.fetch.bind(window)
  const wrappedFetch = createDevFetch(originalFetch)
  window.fetch = wrappedFetch
  uninstallHandle = () => {
    if (window.fetch === wrappedFetch) window.fetch = originalFetch
    uninstallHandle = null
  }
  return uninstallHandle
}
