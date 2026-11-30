import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Menu, PanelLeftOpen, Settings2 } from 'lucide-react'
import {
  ChatPanel,
  ChatSearchButton,
  ChatSearchPalette,
  ChatSidebar,
  useChat,
  useChatSidebar,
} from '@/features/chat'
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
  SettingsSearchButton,
  SettingsSidebar,
  settingsRepairHref,
  settingsRoutes,
  useAppearance,
  useSettingsNavigation,
  type SettingSearchTarget,
} from '@/features/settings'
import { isPrimaryShortcut, shortcutLabel } from '@/lib'
import { platform } from '@/platform'
import { AppSidebarFrame } from './shell/AppSidebarFrame'
import { DesktopAppMenu } from './shell/DesktopAppMenu'
import { readSidebarCollapsed, saveSidebarCollapsed } from './shell/sidebar-preferences'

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

function hasBlockingModal(): boolean {
  return Boolean(document.querySelector('dialog[open]:not(.sidebar-drawer):not(.command-palette)'))
}

export default function App() {
  const chat = useChat()
  const chatSearchButton = useRef<HTMLButtonElement>(null)
  const settingsSearchButton = useRef<HTMLButtonElement>(null)
  const chatSidebar = useChatSidebar()
  const appearance = useAppearance()
  const client = useQueryClient()
  const [settings, setSettings] = useState(() => readSettingsLocation(window.location.hash))
  const [providerBrowsing, setProviderBrowsing] = useState(() =>
    newProviderBrowsing(settings?.section === 'models' ? settings.repairTarget : undefined),
  )
  const settingsScroll = useRef(new Map<string, number>())
  const [searchTarget, setSearchTarget] = useState<SettingSearchTarget | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const sidebarRail = useRef<HTMLElement>(null)
  const openSidebarButton = useRef<HTMLButtonElement>(null)
  const closeSidebarButton = useRef<HTMLButtonElement>(null)
  const narrow = useSyncExternalStore(watchSidebar, () => sidebarMedia.matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarVisible = narrow ? drawerOpen : !sidebarCollapsed

  function setDesktopSidebarCollapsed(next: boolean) {
    setSidebarCollapsed(next)
    saveSidebarCollapsed(next)
  }
  const { refreshMeta } = chat
  const run = chat.snapshot?.run
  const title = chat.snapshot?.conversation.title

  const navigate = useCallback(
    (hash: string) => {
      const next = readSettingsLocation(hash)
      const target = next?.section === 'models' ? next.repairTarget : undefined
      if (target) setProviderBrowsing((view) => showRepairTarget(view, target))
      setDrawerOpen(false)
      setSearchOpen(false)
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
      setDesktopSidebarCollapsed(true)
      requestAnimationFrame(() => openSidebarButton.current?.focus({ preventScroll: true }))
    }
  }

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (hasBlockingModal()) return
    if (isPrimaryShortcut(event, 'k')) {
      event.preventDefault()
      setSearchOpen((open) => !open)
      return
    }
    if (searchOpen) return
    if (isPrimaryShortcut(event, 'b')) {
      event.preventDefault()
      if (narrow) setDrawerOpen((open) => !open)
      else if (sidebarCollapsed) {
        setDesktopSidebarCollapsed(false)
        requestAnimationFrame(() => closeSidebarButton.current?.focus({ preventScroll: true }))
      } else closeSidebar()
    } else if (isPrimaryShortcut(event, 'n')) {
      if (chat.loading || chat.pending) return
      event.preventDefault()
      const startDraft = () => {
        setDrawerOpen(false)
        chat.openDraft()
        requestAnimationFrame(() => {
          document.getElementById('message')?.focus({ preventScroll: true })
        })
      }
      if (settings) requestRoute('#/', startDraft)
      else startDraft()
    } else if (isPrimaryShortcut(event, ',')) {
      if (settings) return
      event.preventDefault()
      setDrawerOpen(false)
      requestRoute(settingsRoutes.models)
    }
  })

  useEffect(() => {
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  useEffect(() => {
    if (run?.status !== 'failed') return
    void invalidateModels(client)
    if (isModelRepairError(run.errorCode)) void refreshMeta().catch(() => {})
  }, [client, refreshMeta, run?.id, run?.status, run?.errorCode])

  useEffect(() => {
    document.title = settings ? '设置 · Ashore' : title ? title + ' · Ashore' : 'Ashore'
  }, [settings, title])

  const sidebarToggle = (
    <button
      ref={openSidebarButton}
      className={
        narrow ? 'icon-button sidebar-toggle' : 'icon-button sidebar-toggle desktop-sidebar-trigger'
      }
      type="button"
      aria-label="展开侧栏"
      title={`展开侧栏 (${shortcutLabel('B')})`}
      aria-expanded={sidebarVisible}
      aria-controls="app-sidebar"
      inert={!narrow && !sidebarCollapsed}
      onClick={() => {
        if (narrow) setDrawerOpen(true)
        else {
          setDesktopSidebarCollapsed(false)
          requestAnimationFrame(() => closeSidebarButton.current?.focus({ preventScroll: true }))
        }
      }}
    >
      {narrow ? <Menu aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
    </button>
  )

  const windowChrome =
    platform.kind === 'desktop'
      ? platform.desktopPlatform === 'darwin'
        ? 'inset'
        : 'overlay'
      : undefined
  const windowMaterial = platform.windowMaterial === 'mica' ? 'mica' : undefined
  const desktopMenu =
    windowChrome === 'overlay' && platform.desktopMenu ? (
      <DesktopAppMenu desktopMenu={platform.desktopMenu} />
    ) : null

  return (
    <div
      className={sidebarCollapsed && !narrow ? 'app-shell sidebar-collapsed' : 'app-shell'}
      data-window-chrome={windowChrome}
      data-window-material={windowMaterial}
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
            <SettingsSearchButton
              buttonRef={settingsSearchButton}
              open={searchOpen}
              onToggle={() => setSearchOpen((open) => !open)}
            />
          ) : (
            <ChatSearchButton
              buttonRef={chatSearchButton}
              searching={searchOpen}
              onToggle={() => setSearchOpen((open) => !open)}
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
              title={`设置 (${shortcutLabel(',')})`}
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
        desktopMenu={desktopMenu}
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
            desktopMenu={desktopMenu}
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
      {searchOpen ? (
        settings ? (
          <SettingsSearch
            modelSettings={chat.meta?.engine === 'pi'}
            onSelect={selectSetting}
            onClose={() => setSearchOpen(false)}
          />
        ) : (
          <ChatSearchPalette
            chat={chat}
            sidebar={chatSidebar}
            onClose={() => setSearchOpen(false)}
            onNavigate={() => setDrawerOpen(false)}
          />
        )
      ) : null}
      {confirmation ? <DiscardChangesDialog onResolve={resolveConfirmation} /> : null}
    </div>
  )
}
