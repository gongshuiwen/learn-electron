import {
  createProvider,
  InMemoryCredentialStore,
  type Model,
  type Api,
  type ThinkingLevelMap,
} from '@earendil-works/pi-ai'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { ModelRuntime } from '@earendil-works/pi-coding-agent'
import {
  ModelError,
  THINKING_LEVELS,
  type CredentialResolver,
  type ModelErrorCode,
  type ModelTarget,
} from '../contracts/index.ts'
import { protocolAdapters } from '../protocols/index.ts'

export function modelFailure(detail: string): ModelErrorCode {
  if (
    /subscription_sharing_usage_limit_exceeded|usage limit|quota|\b429\b|rate.limit/i.test(detail)
  )
    return 'quota_exceeded'
  if (/chatpass_v2_scope_not_authorized|尚未获得/.test(detail)) return 'permission_missing'
  if (/subscription_sharing_invalid_user|授权已失效|invalid.api.key|\b401\b|\b403\b/i.test(detail))
    return 'auth_required'
  if (/model_not_found|model.*not.found|\b404\b/i.test(detail)) return 'model_unavailable'
  return 'provider_failed'
}

/** The only translation from the app's connection vocabulary to Pi model/provider types. */
export async function createModelRuntime(target: ModelTarget, connections: CredentialResolver) {
  const runtime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    allowModelNetwork: false,
  })
  const auth = {
    apiKey: {
      name: 'Application connection',
      check: () => Promise.resolve({ type: 'api_key' as const, source: 'Application connection' }),
      async resolve({ signal }: { signal: AbortSignal }) {
        const credentials = await connections.credentials(target, signal)
        return {
          auth: {
            // The SDK requires a nonempty value even for keyless local servers. Null headers
            // remove its generated Authorization header; no placeholder reaches the endpoint.
            apiKey: credentials.apiKey ?? 'unused',
            headers: {
              ...(target.kind === 'endpoint' && target.authentication === 'none'
                ? { Authorization: null }
                : {}),
              ...credentials.headers,
            },
          },
          source: 'Application connection',
        }
      },
    },
  }
  if (target.kind === 'chatgpt') {
    const provider = openaiProvider()
    runtime.registerNativeProvider({ ...provider, getAllModels: () => provider.getModels(), auth })
    const model = runtime.getPhysicalModel('openai', target.model.id)
    if (!model) throw new ModelError('model_unavailable')
    return { runtime, model }
  }
  const adapter = protocolAdapters[target.protocol]
  const api: Api = adapter.api
  const baseUrl = adapter.baseUrl(target.baseUrl)
  const thinkingLevels = target.model.thinkingLevels
  const reasoning = Boolean(thinkingLevels?.length)
  let thinkingLevelMap: ThinkingLevelMap | undefined
  if (reasoning && thinkingLevels) {
    const map: ThinkingLevelMap = {}
    for (const level of THINKING_LEVELS) {
      if (!thinkingLevels.includes(level)) map[level] = null
      else if (level === 'xhigh' || level === 'max') map[level] = level
    }
    if (Object.keys(map).length) thinkingLevelMap = map
  }
  const compat =
    target.protocol === 'openai-chat' && Object.keys(target.compatibility).length
      ? { ...target.compatibility }
      : undefined
  const model: Model<Api> = {
    id: target.model.id,
    name: target.model.name,
    provider: target.instanceId,
    api,
    baseUrl,
    reasoning,
    ...(thinkingLevelMap ? { thinkingLevelMap } : {}),
    input: target.model.supportsImages ? ['text', 'image'] : ['text'],
    contextWindow: target.model.contextWindow,
    maxTokens: target.model.maxOutputTokens,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...(compat ? { compat } : {}),
  }
  runtime.registerNativeProvider(
    createProvider({
      id: target.instanceId,
      name: target.provider,
      baseUrl,
      models: [model],
      auth,
      api: adapter.create(),
    }),
  )
  return { runtime, model }
}
