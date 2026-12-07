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
export { useDesktopSettings, type DesktopSettingsControls } from './use-desktop-settings'

export function loadSettingsDialog() {
  return import('./SettingsDialog')
}
