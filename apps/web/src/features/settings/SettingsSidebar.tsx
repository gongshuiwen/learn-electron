import { SidebarLayersIcon, SidebarSunIcon, SidebarUserIcon } from '@/components'
import { settingsLabels, settingsRoutes, type SettingsSection } from './routes'

const settingsLinks = [
  ['models', SidebarLayersIcon],
  ['accounts', SidebarUserIcon],
  ['appearance', SidebarSunIcon],
] as const

export function SettingsSidebar({
  section,
  onNavigate,
}: {
  section: SettingsSection
  onNavigate: () => void
}) {
  return (
    <nav className="sidebar-navigation settings-navigation" aria-label="设置分类">
      {settingsLinks.map(([id, Icon]) => (
        <a
          className="sidebar-action"
          key={id}
          href={settingsRoutes[id]}
          aria-current={section === id ? 'page' : undefined}
          onClick={onNavigate}
        >
          <Icon />
          {settingsLabels[id]}
        </a>
      ))}
    </nav>
  )
}
