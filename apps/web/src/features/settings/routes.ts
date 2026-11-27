export const settingsRoutes = {
  models: '#/settings',
  accounts: '#/settings/accounts',
  appearance: '#/settings/appearance',
} as const

export type SettingsSection = keyof typeof settingsRoutes

export const settingsLabels: Record<SettingsSection, string> = {
  models: '模型',
  accounts: '账户',
  appearance: '外观',
}

const sections = Object.keys(settingsRoutes) as SettingsSection[]

export function settingsRepairHref(
  section: 'models' | 'accounts',
  { instanceId, modelId }: { instanceId: string; modelId: string },
): string {
  const params = new URLSearchParams({ instance: instanceId, model: modelId })
  return `${settingsRoutes[section]}?${params.toString()}`
}

export function readSettingsLocation(hash: string) {
  const [path, search] = hash.split('?', 2)
  const section = sections.find((section) => settingsRoutes[section] === path)
  if (!section) return null

  const params = new URLSearchParams(search)
  const instanceId = params.get('instance')
  const modelId = params.get('model')
  const repairTarget = instanceId && modelId ? { instanceId, modelId } : undefined
  return { hash, section, repairTarget }
}
