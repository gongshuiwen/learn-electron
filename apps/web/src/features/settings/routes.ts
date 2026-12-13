import type { ModelRef } from '@/api'

export const settingsRoutes = {
  models: '#/settings',
  mcp: '#/settings/mcp',
  acp: '#/settings/acp',
  general: '#/settings/general',
  shortcuts: '#/settings/shortcuts',
  about: '#/settings/about',
} as const

export type SettingsSection = keyof typeof settingsRoutes

export const settingsLabels: Record<SettingsSection, string> = {
  models: '模型',
  mcp: 'MCP',
  acp: 'ACP',
  general: '通用',
  shortcuts: '快捷键',
  about: '关于',
}

export const settingsAddChatGPTHref = '#/settings?add=chatgpt'

export type SettingsLocation = {
  hash: string
  section: SettingsSection
  repairTarget?: ModelRef | undefined
  addPreset?: string | undefined
  mcpServerId?: string | undefined
  addMcp?: boolean | undefined
  addAcp?: boolean | undefined
}

const routeAliases: Record<string, SettingsSection> = {
  '#/settings': 'models',
  '#/settings/models': 'models',
  '#/settings/accounts': 'models',
  '#/settings/mcp': 'mcp',
  '#/settings/acp': 'acp',
  '#/settings/general': 'general',
  '#/settings/appearance': 'general',
  '#/settings/shortcuts': 'shortcuts',
  '#/settings/about': 'about',
}

export function settingsRepairHref({
  instanceId,
  modelId,
}: {
  instanceId: string
  modelId: string
}): string {
  const params = new URLSearchParams({ instance: instanceId, model: modelId })
  return `${settingsRoutes.models}?${params.toString()}`
}

export function readSettingsLocation(hash: string): SettingsLocation | null {
  const [path = '', search] = hash.split('?', 2)
  const section = routeAliases[path]
  if (!section) return null

  const params = new URLSearchParams(search)
  const instanceId = params.get('instance')
  const modelId = params.get('model')
  const addPreset = section === 'models' ? params.get('add') || undefined : undefined
  const repairTarget =
    section === 'models' && instanceId && modelId ? { instanceId, modelId } : undefined
  const mcpServerId = section === 'mcp' ? params.get('server') || undefined : undefined
  const addMcp = section === 'mcp' && params.get('add') === '1' ? true : undefined
  const addAcp = section === 'acp' && params.get('add') === '1' ? true : undefined
  return {
    hash,
    section,
    repairTarget,
    addPreset,
    ...(mcpServerId ? { mcpServerId } : {}),
    ...(addMcp ? { addMcp } : {}),
    ...(addAcp ? { addAcp } : {}),
  }
}
