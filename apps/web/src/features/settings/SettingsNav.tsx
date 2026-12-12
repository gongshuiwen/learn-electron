import { X } from 'lucide-react'
import {
  Button,
  SidebarInfoIcon,
  SidebarKeyboardIcon,
  SidebarLayersIcon,
  SidebarMcpIcon,
  SidebarSearchIcon,
  SidebarSlidersIcon,
  SplitDialogNav,
  SplitDialogNavItem,
  SplitDialogSidebar,
  StatusDot,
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
    <SplitDialogSidebar>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3 max-[680px]:order-2 max-[680px]:ms-auto max-[680px]:h-auto max-[680px]:p-0">
        <span
          id="settings-dialog-title"
          className="ps-1 text-base font-semibold text-foreground max-[680px]:hidden"
        >
          设置
        </span>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            className="rounded-lg text-muted-foreground"
            aria-label="搜索设置"
            aria-expanded={searchOpen}
            aria-haspopup="dialog"
            title={`搜索设置 (${shortcutLabel('K')})`}
            onClick={onOpenSearch}
          >
            <SidebarSearchIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden rounded-lg text-muted-foreground max-[680px]:inline-flex"
            aria-label="关闭设置"
            title="关闭设置 (Esc)"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      <SplitDialogNav className="max-[680px]:order-1" aria-label="设置分类">
        {settingsLinks.map(([id, Icon]) => {
          const active = section === id
          return (
            <SplitDialogNavItem
              key={id}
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
                <StatusDot kind="warn" className="ms-auto" />
              ) : null}
            </SplitDialogNavItem>
          )
        })}
      </SplitDialogNav>

      <div
        className="mt-auto flex shrink-0 items-center justify-between border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground max-[680px]:hidden"
        aria-hidden="true"
      >
        <span>Ashore</span>
        <span className="text-muted-foreground">{desktopMode ? '桌面端' : 'Web 端'}</span>
      </div>
    </SplitDialogSidebar>
  )
}
