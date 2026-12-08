import type { QueryClient } from '@tanstack/react-query'
import {
  getGetMcpServersQueryKey,
  getListConversationsQueryKey,
  getListProjectsQueryKey,
  type McpServersState,
  type McpServerView,
} from '@/api'

export async function publishMcpServers(
  client: QueryClient,
  state: McpServersState,
): Promise<void> {
  const queryKey = getGetMcpServersQueryKey()
  await client.cancelQueries({ queryKey })
  client.setQueryData(queryKey, state)
}

export async function patchMcpServer(client: QueryClient, server: McpServerView): Promise<void> {
  const queryKey = getGetMcpServersQueryKey()
  await client.cancelQueries({ queryKey })
  client.setQueryData<McpServersState | undefined>(queryKey, (current) => {
    if (!current) return current
    const exists = current.servers.some((item) => item.id === server.id)
    return {
      ...current,
      servers: exists
        ? current.servers.map((item) => (item.id === server.id ? server : item))
        : [...current.servers, server],
    }
  })
}

export async function refreshMcpServers(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: getGetMcpServersQueryKey() }, { throwOnError: true })
}

export async function refreshMcpReferences(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: getListProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getListConversationsQueryKey() }),
    client.invalidateQueries({ predicate: (query) => query.meta?.domain === 'conversation' }),
  ])
}
