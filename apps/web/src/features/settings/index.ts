export { DiscardChangesDialog } from './DiscardChangesDialog'
export { SettingsSearch, type SettingSearchTarget } from './SettingsSearch'
export { useSettingsNavigation } from './navigation'
export {
  readSettingsLocation,
  settingsAddChatGPTHref,
  settingsRepairHref,
  settingsRoutes,
} from './routes'
export { useAppearance } from './use-appearance'

export function loadSettingsDialog() {
  return import('./SettingsDialog')
}
