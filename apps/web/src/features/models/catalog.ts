import { useListProviderModels } from '@/api/generated/client'
import type { ProviderInstanceView } from '@/api/generated/schemas'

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

export function useProviderCatalog(instance: ProviderInstanceView | undefined, enabled = true) {
  const account = instance?.kind === 'chatgpt' ? instance : undefined
  const accountReady = account?.status === 'connected' && account.planUsage
  const query = useListProviderModels(accountReady ? account.id : '', {
    query: { enabled: enabled && accountReady, meta: { domain: 'model-catalog' } },
  })
  const ready =
    instance?.kind === 'endpoint'
      ? instance.authentication === 'none' || instance.hasCredential
      : accountReady
  const models =
    instance?.kind === 'endpoint' ? instance.models : accountReady ? (query.data ?? []) : []
  return { account, ready, models, query }
}
