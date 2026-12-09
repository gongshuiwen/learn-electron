import { X } from 'lucide-react'
import {
  SidebarInfoIcon,
  SidebarKeyboardIcon,
  SidebarLayersIcon,
  SidebarMcpIcon,
  SidebarSearchIcon,
  SidebarSlidersIcon,
  SplitDialogSidebar,
} from '@/components'
import { shortcutLabel } from '@/lib'
import { settingsLabels, settingsRoutes, type SettingsSection } from './routes'

const settingsLinks = [
  ['models', SidebarLayersIcon],
  ['mcp', SidebarMcpIcon],
  ['general', SidebarSlidersIcon],
  ['shortcuts', SidebarKeyboardIcon],
  ['about', SidebarInfoIcon],
] as const

export function SettingsNav({
  section,
  desktopMode,
  modelsAttention,
  mcpAttention,
  searchOpen,
  onOpenSearch,
  onSelectModelsRoot,
  onSelectMcpRoot,
  onClose,
}: {
  section: SettingsSection
  desktopMode: boolean
  modelsAttention: boolean
  mcpAttention: boolean
  searchOpen: boolean
  onOpenSearch: () => void
  onSelectModelsRoot: () => void
  onSelectMcpRoot: () => void
  onClose: () => void
}) {
  return (
    <SplitDialogSidebar className="settings-nav-pane">
      <div className="settings-nav-header">
        <span id="settings-dialog-title" className="settings-nav-title">
          设置
        </span>
        <div className="settings-nav-tools">
          <button
            type="button"
            className="icon-button settings-nav-tool"
            aria-label="搜索设置"
            aria-expanded={searchOpen}
            aria-haspopup="dialog"
            title={`搜索设置 (${shortcutLabel('K')})`}
            onClick={onOpenSearch}
          >
            <SidebarSearchIcon />
          </button>
          <button
            type="button"
            className="icon-button settings-nav-tool settings-nav-close"
            aria-label="关闭设置"
            title="关闭设置 (Esc)"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav className="split-dialog-nav settings-nav" aria-label="设置分类">
        {settingsLinks.map(([id, Icon]) => {
          const active = section === id
          return (
            <a
              key={id}
              className="split-dialog-nav-item settings-nav-link"
              href={settingsRoutes[id]}
              aria-current={active ? 'page' : undefined}
              onClick={(event) => {
                if (id === 'models' && active) {
                  event.preventDefault()
                  onSelectModelsRoot()
                } else if (id === 'mcp' && active) {
                  event.preventDefault()
                  onSelectMcpRoot()
                }
              }}
            >
              <Icon aria-hidden="true" />
              <span className="truncate">{settingsLabels[id]}</span>
              {(id === 'models' && modelsAttention) || (id === 'mcp' && mcpAttention) ? (
                <span className="settings-nav-dot" aria-hidden="true" />
              ) : null}
            </a>
          )
        })}
      </nav>

      <div className="settings-nav-footer" aria-hidden="true">
        <span>Ashore</span>
        <span className="settings-nav-badge">{desktopMode ? '桌面端' : 'Web 端'}</span>
      </div>
    </SplitDialogSidebar>
  )
}
