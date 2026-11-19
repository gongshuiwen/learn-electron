import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Menu, PanelLeftOpen } from 'lucide-react'
import { Sidebar } from '@/components/Sidebar'
import { ChatPanel } from '@/features/chat/ChatPanel'
import { useChat } from '@/features/chat/use-chat'
import { invalidateModels } from '@/features/models/cache'
import { isModelRepairError } from '@/features/models/recovery'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { readSettingsLocation } from '@/features/settings/routes'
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
  const narrow = useSyncExternalStore(watchSidebar, () => sidebarMedia.matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarVisible = narrow ? drawerOpen : !sidebarCollapsed
  const { refreshMeta } = chat
  const run = chat.snapshot?.run
  const title = chat.snapshot?.conversation.title

  useEffect(() => {
    const navigate = () => {
      setDrawerOpen(false)
      setSettings(readSettingsLocation(window.location.hash))
      void refreshMeta().catch(() => {})
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [refreshMeta])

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
    <div className="app-shell">
      <Sidebar
        chat={chat}
        appearance={appearance}
        section={settings?.section ?? null}
        narrow={narrow}
        visible={sidebarVisible}
        onClose={() => (narrow ? setDrawerOpen(false) : setSidebarCollapsed(true))}
        onNavigate={() => setDrawerOpen(false)}
      />
      <ChatPanel chat={chat} hidden={Boolean(settings)} sidebarToggle={sidebarToggle} />
      {settings ? (
        <SettingsPage
          section={settings.section}
          sidebarToggle={sidebarToggle}
          appearance={appearance}
          engine={chat.meta?.engine}
          error={chat.error}
          onRetry={chat.retry}
          activeRun={chat.active}
          activeInstanceId={chat.active ? run?.target?.instanceId : undefined}
          repairTarget={settings.repairTarget}
        />
      ) : null}
    </div>
  )
}
