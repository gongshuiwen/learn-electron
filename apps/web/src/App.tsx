import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Menu, PanelLeftOpen } from 'lucide-react'
import { Sidebar } from '@/components/Sidebar'
import { ChatPanel } from '@/features/chat/ChatPanel'
import { useChat } from '@/features/chat/use-chat'
import { invalidateModels } from '@/features/models/cache'
import { isModelRepairError } from '@/features/models/recovery'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { newSettingsBrowsing, showRepairTarget } from '@/features/settings/browsing'
import { DiscardChangesDialog } from '@/features/settings/DiscardChangesDialog'
import { readSettingsLocation } from '@/features/settings/routes'
import { useSettingsNavigation } from '@/features/settings/settings-navigation'
import { useAppearance } from '@/features/settings/use-appearance'

const sidebarMedia = window.matchMedia('(max-width: 800px)')

function watchSidebar(listener: () => void) {
  sidebarMedia.addEventListener('change', listener)
  return () => sidebarMedia.removeEventListener('change', listener)
}

export default function App() {
  const chat = useChat()
  const appearance = useAppearance()
  const client = useQueryClient()
  const [settings, setSettings] = useState(() => readSettingsLocation(window.location.hash))
  const [settingsBrowsing, setSettingsBrowsing] = useState(() =>
    newSettingsBrowsing(settings?.section === 'models' ? settings.repairTarget : undefined),
  )
  const settingsScroll = useRef(new Map<string, number>())
  const narrow = useSyncExternalStore(watchSidebar, () => sidebarMedia.matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarVisible = narrow ? drawerOpen : !sidebarCollapsed
  const { refreshMeta } = chat
  const run = chat.snapshot?.run
  const title = chat.snapshot?.conversation.title

  const navigate = useCallback(
    (hash: string) => {
      const next = readSettingsLocation(hash)
      const target = next?.section === 'models' ? next.repairTarget : undefined
      if (target) setSettingsBrowsing((view) => showRepairTarget(view, target))
      setDrawerOpen(false)
      setSettings(next)
      void refreshMeta().catch(() => {})
    },
    [refreshMeta],
  )
  const { registerLeaveStatus, requestLeave, guardRouteLink, confirmation, resolveConfirmation } =
    useSettingsNavigation(navigate)

  useEffect(() => {
    if (run?.status !== 'failed') return
    void invalidateModels(client)
    if (isModelRepairError(run.errorCode)) void refreshMeta().catch(() => {})
  }, [client, refreshMeta, run?.id, run?.status, run?.errorCode])

  useEffect(() => {
    document.title = settings ? '设置 · Athena' : title ? title + ' · Athena' : 'Athena'
  }, [settings, title])

  const sidebarToggle =
    narrow || !sidebarVisible ? (
      <button
        className="icon-button sidebar-toggle"
        type="button"
        aria-label="打开侧栏"
        title="打开侧栏"
        aria-expanded={sidebarVisible}
        onClick={() => {
          if (narrow) setDrawerOpen(true)
          else setSidebarCollapsed(false)
        }}
      >
        {narrow ? <Menu aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
      </button>
    ) : null

  return (
    <div className="app-shell" onClickCapture={guardRouteLink}>
      <Sidebar
        chat={chat}
        appearance={appearance}
        section={settings?.section ?? null}
        narrow={narrow}
        visible={sidebarVisible}
        onOpen={() => setDrawerOpen(true)}
        onClose={() => (narrow ? setDrawerOpen(false) : setSidebarCollapsed(true))}
        onNavigate={() => setDrawerOpen(false)}
      />
      <ChatPanel chat={chat} hidden={Boolean(settings)} sidebarToggle={sidebarToggle} />
      {settings ? (
        <SettingsPage
          key={settings.hash}
          section={settings.section}
          sidebarToggle={sidebarToggle}
          appearance={appearance}
          engine={chat.meta?.engine}
          error={chat.error}
          onRetry={chat.retry}
          activeRun={chat.active}
          activeInstanceId={chat.active ? run?.target?.instanceId : undefined}
          repairTarget={settings.repairTarget}
          browsing={settingsBrowsing}
          setBrowsing={setSettingsBrowsing}
          scrollPositions={settingsScroll}
          registerLeaveStatus={registerLeaveStatus}
          requestLeave={requestLeave}
        />
      ) : null}
      {confirmation ? <DiscardChangesDialog onResolve={resolveConfirmation} /> : null}
    </div>
  )
}
