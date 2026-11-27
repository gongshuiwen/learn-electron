import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Menu, PanelLeftOpen } from 'lucide-react'
import { ChatPanel } from '@/features/chat/ChatPanel'
import { useChat } from '@/features/chat/use-chat'
import { invalidateModels } from '@/features/models/cache'
import { isModelRepairError, type ModelRecoveryAction } from '@/features/models/recovery'
import { DiscardChangesDialog } from './settings/DiscardChangesDialog'
import { SettingsSearch, type SettingSearchTarget } from './settings/SettingsSearch'
import { newSettingsBrowsing, showRepairTarget } from './settings/browsing'
import { readSettingsLocation, settingsRepairHref, settingsRoutes } from './settings/routes'
import { useSettingsNavigation } from './settings/settings-navigation'
import { useAppearance } from './settings/use-appearance'
import { Sidebar } from './shell/Sidebar'

const sidebarMedia = window.matchMedia('(max-width: 800px)')
const SettingsPage = lazy(() => import('./settings/SettingsPage'))

function watchSidebar(listener: () => void) {
  sidebarMedia.addEventListener('change', listener)
  return () => sidebarMedia.removeEventListener('change', listener)
}

function getModelRecoveryHref(action: ModelRecoveryAction): string {
  if (action.kind === 'open-settings') return settingsRoutes.models
  return settingsRepairHref(
    action.kind === 'check-authorization' ? 'accounts' : 'models',
    action.target,
  )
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
  const [searchTarget, setSearchTarget] = useState<SettingSearchTarget | null>(null)
  const openSidebarButton = useRef<HTMLButtonElement>(null)
  const closeSidebarButton = useRef<HTMLButtonElement>(null)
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
      setSearchTarget(null)
      setSettings(next)
      void refreshMeta().catch(() => {})
    },
    [refreshMeta],
  )
  const {
    registerLeaveStatus,
    requestLeave,
    requestRoute,
    guardRouteLink,
    confirmation,
    resolveConfirmation,
  } = useSettingsNavigation(navigate)

  function selectSetting(result: SettingSearchTarget) {
    const hash =
      settings?.section === result.section ? settings.hash : settingsRoutes[result.section]
    requestRoute(hash, () => {
      const tab = result.view
      if (tab)
        setSettingsBrowsing((view) => ({
          ...view,
          modelDetails: tab !== 'directory',
          modelTab:
            tab === 'directory' ? view.modelTab : tab === 'models' ? 'models' : 'connection',
        }))
      setDrawerOpen(false)
      setSearchTarget(result)
    })
  }

  function closeSidebar() {
    if (narrow) setDrawerOpen(false)
    else {
      setSidebarCollapsed(true)
      requestAnimationFrame(() => openSidebarButton.current?.focus({ preventScroll: true }))
    }
  }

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
        ref={openSidebarButton}
        className="icon-button sidebar-toggle"
        type="button"
        aria-label="打开侧栏"
        title="打开侧栏"
        aria-expanded={sidebarVisible}
        aria-controls="app-sidebar"
        onClick={() => {
          if (narrow) setDrawerOpen(true)
          else {
            setSidebarCollapsed(false)
            requestAnimationFrame(() => closeSidebarButton.current?.focus({ preventScroll: true }))
          }
        }}
      >
        {narrow ? <Menu aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
      </button>
    ) : null

  return (
    <div className="app-shell" onClickCapture={guardRouteLink}>
      <Sidebar
        chat={chat}
        section={settings?.section ?? null}
        narrow={narrow}
        visible={sidebarVisible}
        closeButtonRef={closeSidebarButton}
        settingsSearch={
          <SettingsSearch modelSettings={chat.meta?.engine === 'pi'} onSelect={selectSetting} />
        }
        onOpen={() => setDrawerOpen(true)}
        onClose={closeSidebar}
        onNavigate={() => setDrawerOpen(false)}
      />
      <ChatPanel
        chat={chat}
        hidden={Boolean(settings)}
        sidebarToggle={sidebarToggle}
        modelSettingsHref={settingsRoutes.models}
        getModelRecoveryHref={getModelRecoveryHref}
      />
      {settings ? (
        <Suspense
          fallback={
            <main className="main-panel">
              <p className="chat-empty" role="status">
                正在载入设置…
              </p>
            </main>
          }
        >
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
            searchTarget={searchTarget}
            browsing={settingsBrowsing}
            setBrowsing={setSettingsBrowsing}
            scrollPositions={settingsScroll}
            registerLeaveStatus={registerLeaveStatus}
            requestLeave={requestLeave}
          />
        </Suspense>
      ) : null}
      {confirmation ? <DiscardChangesDialog onResolve={resolveConfirmation} /> : null}
    </div>
  )
}
