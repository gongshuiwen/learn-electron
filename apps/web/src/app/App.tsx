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
import { ArrowLeft, Menu, Settings2 } from 'lucide-react'
import { ChatPanel, ChatSearchButton, ChatSidebar, useChat, useChatSidebar } from '@/features/chat'
import {
  invalidateModels,
  isModelRepairError,
  newProviderBrowsing,
  showRepairTarget,
  type ModelRecoveryAction,
} from '@/features/models'
import {
  DiscardChangesDialog,
  loadSettingsPage,
  readSettingsLocation,
  SettingsSearch,
  SettingsSidebar,
  settingsRepairHref,
  settingsRoutes,
  useAppearance,
  useSettingsNavigation,
  type SettingSearchTarget,
} from '@/features/settings'
import { AppSidebarFrame } from './shell/AppSidebarFrame'

const sidebarMedia = window.matchMedia('(max-width: 800px)')
const SettingsPage = lazy(loadSettingsPage)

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
  const chatSearchButton = useRef<HTMLButtonElement>(null)
  const chatSidebar = useChatSidebar(chatSearchButton)
  const appearance = useAppearance()
  const client = useQueryClient()
  const [settings, setSettings] = useState(() => readSettingsLocation(window.location.hash))
  const [providerBrowsing, setProviderBrowsing] = useState(() =>
    newProviderBrowsing(settings?.section === 'models' ? settings.repairTarget : undefined),
  )
  const settingsScroll = useRef(new Map<string, number>())
  const [searchTarget, setSearchTarget] = useState<SettingSearchTarget | null>(null)
  const sidebarRail = useRef<HTMLElement>(null)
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
      if (target) setProviderBrowsing((view) => showRepairTarget(view, target))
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
        setProviderBrowsing((view) => ({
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

  const sidebarToggle = (
    <button
      ref={openSidebarButton}
      className={
        narrow ? 'icon-button sidebar-toggle' : 'icon-button sidebar-toggle desktop-sidebar-trigger'
      }
      type="button"
      aria-label="展开侧栏"
      title="展开侧栏"
      aria-expanded={sidebarVisible}
      aria-controls="app-sidebar"
      inert={!narrow && !sidebarCollapsed}
      onClick={() => {
        if (narrow) setDrawerOpen(true)
        else {
          setSidebarCollapsed(false)
          requestAnimationFrame(() => closeSidebarButton.current?.focus({ preventScroll: true }))
        }
      }}
    >
      <Menu aria-hidden="true" />
    </button>
  )

  return (
    <div
      className={sidebarCollapsed && !narrow ? 'app-shell sidebar-collapsed' : 'app-shell'}
      onClickCapture={guardRouteLink}
    >
      <AppSidebarFrame
        narrow={narrow}
        visible={sidebarVisible}
        label={settings ? '设置侧栏' : '会话侧栏'}
        drawerLabel={settings ? '设置导航' : '会话导航'}
        railRef={sidebarRail}
        closeButtonRef={closeSidebarButton}
        onClose={closeSidebar}
        headerAction={
          settings ? (
            <SettingsSearch modelSettings={chat.meta?.engine === 'pi'} onSelect={selectSetting} />
          ) : (
            <ChatSearchButton
              buttonRef={chatSearchButton}
              searching={chatSidebar.searching}
              onToggle={chatSidebar.toggleSearch}
            />
          )
        }
        footer={
          settings ? (
            <a href="#/" className="sidebar-action" onClick={() => setDrawerOpen(false)}>
              <ArrowLeft aria-hidden="true" />
              返回对话
            </a>
          ) : (
            <a
              href={settingsRoutes.models}
              className="sidebar-action"
              onClick={() => setDrawerOpen(false)}
            >
              <Settings2 aria-hidden="true" />
              设置
            </a>
          )
        }
      >
        <ChatSidebar
          chat={chat}
          sidebar={chatSidebar}
          hidden={Boolean(settings)}
          narrow={narrow}
          visible={sidebarVisible}
          onOpen={() => setDrawerOpen(true)}
          onNavigate={() => setDrawerOpen(false)}
        />
        {settings ? (
          <SettingsSidebar section={settings.section} onNavigate={() => setDrawerOpen(false)} />
        ) : null}
      </AppSidebarFrame>
      <ChatPanel
        chat={chat}
        hidden={Boolean(settings)}
        narrow={narrow}
        sidebarToggle={sidebarToggle}
        modelSettingsHref={settingsRoutes.models}
        accountsSettingsHref={settingsRoutes.accounts}
        getModelRecoveryHref={getModelRecoveryHref}
      />
      {settings ? (
        <Suspense
          fallback={
            <main className="main-panel">
              <p className="panel-status" role="status">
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
            browsing={providerBrowsing}
            setBrowsing={setProviderBrowsing}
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
