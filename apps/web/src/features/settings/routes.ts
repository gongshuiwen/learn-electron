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

export type SettingSearchTarget = {
  id: string
  section: SettingsSection
  view?: 'directory' | 'models' | 'connection' | 'form' | 'advanced' | undefined
}

const sections = Object.keys(settingsRoutes) as SettingsSection[]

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
