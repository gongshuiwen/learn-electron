import { Layers2, Sun, UserRound } from 'lucide-react'
import { settingsLabels, settingsRoutes, type SettingsSection } from './routes'

const settingsLinks = [
  ['models', Layers2],
  ['accounts', UserRound],
  ['appearance', Sun],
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
          <Icon aria-hidden="true" />
          {settingsLabels[id]}
        </a>
      ))}
    </nav>
  )
}
