import type { Dispatch, SetStateAction } from 'react'
import type { ScrollPositions } from '@/lib'

export type McpLeaveStatus = 'clean' | 'dirty' | 'busy'
export type McpDetailTab = 'tools' | 'config'

export type McpRoute =
  | { view: 'list' }
  | { view: 'detail'; serverId: string; tab?: McpDetailTab | undefined }
  | { view: 'add' }

export type McpRevealTarget = {
  id: string
  view?: 'list' | 'detail' | 'add' | undefined
  serverId?: string | undefined
  toolName?: string | undefined
}

export type McpLeaveControls = {
  registerLeaveStatus: (status: McpLeaveStatus) => (() => void) | undefined
  requestLeave: (status: McpLeaveStatus, proceed: () => void, stay?: () => void) => void
}

export type McpBrowsing = {
  route: McpRoute
  toolSearches: Map<string, string>
}

export type McpBrowsingControls = {
  mcpBrowsing: McpBrowsing
  setMcpBrowsing: Dispatch<SetStateAction<McpBrowsing>>
  scrollPositions: ScrollPositions
}

export function newMcpBrowsing(serverId?: string, add?: boolean): McpBrowsing {
  const view: McpBrowsing = {
    route: { view: 'list' },
    toolSearches: new Map(),
  }
  if (add) return showAddMcp(view)
  if (serverId) return showMcpServer(view, serverId)
  return view
}

export function showMcpServer(view: McpBrowsing, serverId: string): McpBrowsing {
  return { ...view, route: { view: 'detail', serverId } }
}

export function showAddMcp(view: McpBrowsing): McpBrowsing {
  return { ...view, route: { view: 'add' } }
}
