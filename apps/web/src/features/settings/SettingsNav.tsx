import { X } from 'lucide-react'
import {
  Button,
  Kbd,
  SidebarAcpIcon,
  SidebarInfoIcon,
  SidebarKeyboardIcon,
  SidebarLayersIcon,
  SidebarMcpIcon,
  SidebarSearchIcon,
  SidebarSlidersIcon,
  SplitDialogNav,
  SplitDialogNavItem,
  SplitDialogSidebar,
  SplitDialogSidebarFooter,
  SplitDialogSidebarHeader,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components'
import { shortcutLabel } from '@/lib'
import { settingsLabels, settingsRoutes, type SettingsSection } from './routes'

const settingsLinks = [
  ['models', SidebarLayersIcon],
  ['mcp', SidebarMcpIcon],
  ['acp', SidebarAcpIcon],
  ['general', SidebarSlidersIcon],
  ['shortcuts', SidebarKeyboardIcon],
  ['about', SidebarInfoIcon],
] as const

export function SettingsNav({
  section,
  desktopMode,
  modelsAttention,
  mcpAttention,
  acpAttention,
  searchOpen,
  onOpenSearch,
  onSelectModelsRoot,
  onSelectMcpRoot,
  onSelectAcpRoot,
  onClose,
}: {
  section: SettingsSection
  desktopMode: boolean
  modelsAttention: boolean
  mcpAttention: boolean
  acpAttention: boolean
  searchOpen: boolean
  onOpenSearch: () => void
  onSelectModelsRoot: () => void
  onSelectMcpRoot: () => void
  onSelectAcpRoot: () => void
  onClose: () => void
}) {
  return (
    <SplitDialogSidebar>
      <SplitDialogSidebarHeader>
        <span
          id="settings-dialog-title"
          className="px-1 text-base font-semibold text-foreground max-[680px]:hidden"
        >
          设置
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-full justify-start gap-2 rounded-lg border-border bg-card px-2.5 font-normal text-muted-foreground shadow-2xs hover:border-input hover:bg-card hover:text-foreground max-[680px]:size-7 max-[680px]:w-7 max-[680px]:justify-center max-[680px]:border-transparent max-[680px]:bg-transparent max-[680px]:p-0 max-[680px]:shadow-none [&_svg]:size-3.5"
            aria-label="搜索设置"
            title={`搜索设置 (${shortcutLabel('K')})`}
            aria-expanded={searchOpen}
            aria-haspopup="dialog"
            onClick={onOpenSearch}
          >
            <SidebarSearchIcon aria-hidden="true" />
            <span
              className="min-w-0 flex-1 truncate text-start text-xs max-[680px]:hidden"
              aria-hidden="true"
            >
              搜索设置…
            </span>
            <Kbd aria-hidden="true" className="bg-sidebar px-1 shadow-none max-[680px]:hidden">
              {shortcutLabel('K')}
            </Kbd>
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
      </SplitDialogSidebarHeader>

      <SplitDialogNav className="max-[680px]:order-1" aria-label="设置分类">
        {settingsLinks.map(([id, Icon]) => {
          const active = section === id
          const attentionTip =
            id === 'models' && modelsAttention
              ? '有模型来源需补充凭据或重新授权'
              : id === 'mcp' && mcpAttention
                ? '有已启用的 MCP 服务器连接失败'
                : id === 'acp' && acpAttention
                  ? '有已启用的 ACP 代理连接异常'
                  : undefined
          return (
            <SplitDialogNavItem
              key={id}
              href={settingsRoutes[id]}
              aria-current={active ? 'page' : undefined}
              aria-description={attentionTip}
              onClick={(event) => {
                if (id === 'models' && active) {
                  event.preventDefault()
                  onSelectModelsRoot()
                } else if (id === 'mcp' && active) {
                  event.preventDefault()
                  onSelectMcpRoot()
                } else if (id === 'acp' && active) {
                  event.preventDefault()
                  onSelectAcpRoot()
                }
              }}
            >
              <Icon aria-hidden="true" />
              <span className="truncate">{settingsLabels[id]}</span>
              {attentionTip ? (
                <Tooltip>
                  <TooltipTrigger
                    render={<span className="-m-1 ms-auto inline-flex shrink-0 items-center p-1" />}
                  >
                    <StatusDot kind="warn" />
                  </TooltipTrigger>
                  <TooltipContent side="right">{attentionTip}</TooltipContent>
                </Tooltip>
              ) : null}
            </SplitDialogNavItem>
          )
        })}
      </SplitDialogNav>

      <SplitDialogSidebarFooter data-slot="settings-nav-footer" aria-hidden="true">
        <span>Ashore</span>
        <span className="text-muted-foreground">{desktopMode ? '桌面端' : 'Web 端'}</span>
      </SplitDialogSidebarFooter>
    </SplitDialogSidebar>
  )
}
