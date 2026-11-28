import { useListProviderModels, type ModelRef, type ProviderInstanceView } from '@/api'

export const recentModelLimit = 5

export function modelKey({ instanceId, modelId }: ModelRef): string {
  return `${instanceId}:${modelId}`
}

export function providerHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

export function matchesCatalog(query: string, ...fields: string[]): boolean {
  const term = query.trim().toLocaleLowerCase()
  return fields.some((field) => field.toLocaleLowerCase().includes(term))
}

export function matchesProvider(query: string, instance: ProviderInstanceView): boolean {
  return matchesCatalog(
    query,
    instance.name,
    instance.kind === 'endpoint' ? instance.baseUrl : 'ChatGPT',
  )
}

export function resolveModelId(models: readonly { id: string }[], wanted?: string): string {
  if (!wanted) return models[0]?.id ?? ''
  return models.some(({ id }) => id === wanted) ? wanted : ''
}

export function isProviderReady(instance: ProviderInstanceView | undefined): boolean {
  return instance?.kind === 'endpoint'
    ? instance.authentication === 'none' || instance.hasCredential
    : instance?.status === 'connected' && instance.planUsage
}

export function useProviderCatalog(instance: ProviderInstanceView | undefined, enabled = true) {
  const account = instance?.kind === 'chatgpt' ? instance : undefined
  const ready = isProviderReady(instance)
  const accountId = ready ? account?.id : undefined
  const query = useListProviderModels(accountId ?? '', {
    query: { enabled: enabled && Boolean(accountId), meta: { domain: 'model-catalog' } },
  })
  const models =
    instance?.kind === 'endpoint' ? instance.models : accountId ? (query.data ?? []) : []
  return { account, ready, models, query }
}
