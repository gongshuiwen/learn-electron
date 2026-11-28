export { DiscardChangesDialog } from './DiscardChangesDialog'
export { SettingsSearch, SettingsSearchButton, type SettingSearchTarget } from './SettingsSearch'
export { SettingsSidebar } from './SettingsSidebar'
export { useSettingsNavigation } from './navigation'
export { readSettingsLocation, settingsRepairHref, settingsRoutes } from './routes'
export { useAppearance } from './use-appearance'

export function loadSettingsPage() {
  return import('./SettingsPage')
}
