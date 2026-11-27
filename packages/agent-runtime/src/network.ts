import { EnvHttpProxyAgent, setGlobalDispatcher, type Dispatcher } from 'undici8'

// The SDK imports Undici 8, replacing Node's environment-proxy dispatcher.
// Apply this policy explicitly at service startup and reapply after SDK imports.
// Enforce redirects at the dispatcher, including SDKs that do not accept a
// caller-supplied fetch (Google GenAI).
const rejectRedirects: Dispatcher.DispatchInterceptor = (dispatch) => (options, handler) =>
  dispatch(options, {
    onRequestStart: (...args) => handler.onRequestStart?.(...args),
    onRequestUpgrade: (...args) => handler.onRequestUpgrade?.(...args),
    onResponseStart(controller, status, headers, statusMessage) {
      if ([301, 302, 303, 307, 308].includes(status)) {
        controller.abort(new Error('Model service redirects are disabled'))
        return
      }
      handler.onResponseStart?.(controller, status, headers, statusMessage)
    },
    onResponseData: (...args) => handler.onResponseData?.(...args),
    onResponseEnd: (...args) => handler.onResponseEnd?.(...args),
    onResponseError: (...args) => handler.onResponseError?.(...args),
    onResponseStarted: () => handler.onResponseStarted?.(),
    onBodySent: (...args) => handler.onBodySent?.(...args),
    onRequestSent: () => handler.onRequestSent?.(),
  })

let applied = false

export function applyNetworkPolicy({ force = false } = {}): void {
  if (applied && !force) return
  applied = true
  setGlobalDispatcher(new EnvHttpProxyAgent().compose(rejectRedirects))
}
