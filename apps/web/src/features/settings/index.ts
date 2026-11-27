export { DiscardChangesDialog } from './DiscardChangesDialog'
export { SettingsSearch, type SettingSearchTarget } from './SettingsSearch'
export { SettingsSidebar } from './SettingsSidebar'
export {
  useSettingsNavigation,
  type LeaveStatus,
  type RequestLeave,
  type SettingsLeaveControls,
} from './navigation'
export {
  readSettingsLocation,
  settingsLabels,
  settingsRepairHref,
  settingsRoutes,
  type SettingsSection,
} from './routes'
export { useAppearance, type AppearanceControls } from './use-appearance'

export function loadSettingsPage() {
  return import('./SettingsPage')
}
