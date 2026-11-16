import type { QueryClient } from '@tanstack/react-query'
import {
  getGetProvidersQueryKey,
  getGetMetaQueryKey,
  getListModelAdaptersQueryKey,
} from '@/api/generated/client'
import type { ProvidersState } from '@/api/generated/schemas'

export async function publishProviders(client: QueryClient, state: ProvidersState): Promise<void> {
  const queryKey = getGetProvidersQueryKey()
  await client.cancelQueries({ queryKey })
  client.setQueryData(queryKey, state)
}

export async function refreshChatModels(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: getGetMetaQueryKey() }, { throwOnError: true }),
    client.invalidateQueries(
      { predicate: (query) => query.meta?.domain === 'conversation' },
      { throwOnError: true },
    ),
  ])
}

export async function refreshProviders(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: getGetProvidersQueryKey() }, { throwOnError: true })
  await refreshChatModels(client)
}

export async function invalidateModels(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: getGetProvidersQueryKey() }),
    client.invalidateQueries({ queryKey: getListModelAdaptersQueryKey() }),
    client.invalidateQueries({ predicate: (query) => query.meta?.domain === 'model-catalog' }),
  ])
}
