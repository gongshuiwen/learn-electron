import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  BrandMark,
  BrandWordmark,
  SidebarArrowLeftIcon,
  SidebarMenuIcon,
  SidebarPanelCloseIcon,
  SidebarPanelOpenIcon,
} from '@/components'
import {
  ChatPanel,
  ChatSearchButton,
  ChatSearchPalette,
  ChatSidebar,
  computeSmartProjectBadges,
  deriveSidebarContext,
  ProjectDialog,
  projectErrorMessage,
  ProjectMenuButton,
  useChat,
  useChatSidebar,
  WorkspaceRail,
  type ChatController,
  type ProjectDialogAction,
  type SidebarScope,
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
  const insetToggleButton = useRef<HTMLButtonElement>(null)
  const narrow = useSyncExternalStore(watchSidebar, () => sidebarMedia.matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [projectDialog, setProjectDialog] = useState<ProjectDialogAction | null>(null)
  const [pickingProject, setPickingProject] = useState(false)
  const reopenProjectDrawer = useRef(false)
  const projectDraftToFocus = useRef<string | null>(null)
  const projectBridge = platform.projects
  const sidebarVisible = narrow ? drawerOpen : !sidebarCollapsed

  function setDesktopSidebarCollapsed(next: boolean) {
    setSidebarCollapsed(next)
    saveSidebarCollapsed(next)
  }

  const { refreshMeta } = chat
  const run = chat.snapshot?.run
  const title = chat.snapshot?.conversation.title

  const { activeScope, activeProject } = deriveSidebarContext(chat, chatSidebar.scope)
  const projectBadges = useMemo(() => computeSmartProjectBadges(chat.projects), [chat.projects])
  const activeProjectBadge = activeProject ? projectBadges.get(activeProject.id) : undefined
  const settingsAttention = Boolean(
    chat.meta?.engine === 'pi' && !chat.loading && chat.model && !chat.model.configured,
  )

  const windowChrome =
    platform.kind === 'desktop'
      ? platform.desktopPlatform === 'darwin'
        ? 'inset'
        : 'overlay'
      : undefined
  const windowMaterial = platform.windowMaterial === 'mica' ? 'mica' : undefined
  const insetTopBar = windowChrome === 'inset' && !narrow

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
      requestAnimationFrame(() => {
        if (insetTopBar) insetToggleButton.current?.focus({ preventScroll: true })
        else openSidebarButton.current?.focus({ preventScroll: true })
      })
    }
  }

  function toggleDesktopPanel() {
    if (narrow) {
      setDrawerOpen((open) => !open)
      return
    }
    if (sidebarCollapsed) {
      setDesktopSidebarCollapsed(false)
      requestAnimationFrame(() => {
        if (insetTopBar) insetToggleButton.current?.focus({ preventScroll: true })
        else closeSidebarButton.current?.focus({ preventScroll: true })
      })
    } else {
      closeSidebar()
    }
  }

  function handleSelectScope(nextScope: SidebarScope) {
    const apply = () => {
      chatSidebar.setScope(nextScope)
      if (!narrow && sidebarCollapsed) setDesktopSidebarCollapsed(false)
    }
    if (settings) requestRoute('#/', apply)
    else apply()
  }

  function handleOpenNewDraft(project?: ChatController['projects'][number]) {
    if (chat.loading || chat.pending) return
    const startDraft = () => {
      setDrawerOpen(false)
      chat.openDraft(project)
      if (project) chatSidebar.revealProject(project.id)
      requestAnimationFrame(() => {
        document.getElementById('message')?.focus({ preventScroll: true })
      })
    }
    if (settings) requestRoute('#/', startDraft)
    else startDraft()
  }

  function restoreAddProjectEntry() {
    if (reopenProjectDrawer.current) setDrawerOpen(true)
    requestAnimationFrame(() => {
      sidebarRail.current
        ?.querySelector<HTMLButtonElement>('[data-add-project]')
        ?.focus({ preventScroll: true })
    })
  }

  const handleAddProject =
    chat.projectsEnabled && projectBridge
      ? () => {
          const startAdd = async () => {
            // Close the drawer before showing the system directory chooser.
            reopenProjectDrawer.current = narrow && drawerOpen && !settings
            setDrawerOpen(false)
            setPickingProject(true)
            try {
              const selection = await projectBridge.pickProjectDirectory()
              if (selection) setProjectDialog({ kind: 'add', selection, error: null })
              else restoreAddProjectEntry()
            } catch (error) {
              setProjectDialog({ kind: 'add', selection: null, error: projectErrorMessage(error) })
            } finally {
              setPickingProject(false)
            }
          }
          if (settings)
            requestRoute('#/', () => {
              void startAdd()
            })
          else void startAdd()
        }
      : undefined

  function handleProjectOpened(project: ChatController['projects'][number], created: boolean) {
    setProjectDialog(null)
    chatSidebar.revealProject(project.id)
    if (!narrow && sidebarCollapsed) setDesktopSidebarCollapsed(false)
    if (created) {
      setDrawerOpen(false)
      projectDraftToFocus.current = project.id
      chat.openDraft(project)
    } else {
      chatSidebar.scheduleProjectFocus(project.id)
      if (narrow) setDrawerOpen(true)
    }
  }

  useEffect(() => {
    const projectId = projectDraftToFocus.current
    if (!projectId || projectDialog) return
    if (chat.draftProject?.id !== projectId || settings) {
      projectDraftToFocus.current = null
      return
    }
    if (!chat.draftReady || chat.loading || chat.sending || drawerOpen) return
    projectDraftToFocus.current = null
    document.getElementById('message')?.focus({ preventScroll: true })
  }, [
    chat.draftProject?.id,
    chat.draftReady,
    chat.loading,
    chat.sending,
    drawerOpen,
    projectDialog,
    settings,
  ])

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
      toggleDesktopPanel()
    } else if (isPrimaryShortcut(event, 'n')) {
      if (chat.loading || chat.pending) return
      event.preventDefault()
      handleOpenNewDraft(activeProject)
    } else if (isPrimaryShortcut(event, ',')) {
      if (settings) return
      event.preventDefault()
      if (!narrow && sidebarCollapsed) setDesktopSidebarCollapsed(false)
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

  const sidebarToggle = insetTopBar ? null : (
    <button
      ref={openSidebarButton}
      className={
        narrow ? 'icon-button sidebar-toggle' : 'icon-button sidebar-toggle desktop-sidebar-trigger'
      }
      type="button"
      aria-label="展开侧栏"
      title={`展开侧栏 (${shortcutLabel('B')})`}
      aria-expanded={sidebarVisible}
      aria-controls="app-sidebar-panel"
      inert={!narrow && !sidebarCollapsed}
      onClick={() => {
        if (narrow) setDrawerOpen(true)
        else {
          setDesktopSidebarCollapsed(false)
          requestAnimationFrame(() => closeSidebarButton.current?.focus({ preventScroll: true }))
        }
      }}
    >
      {narrow ? <SidebarMenuIcon /> : <SidebarPanelOpenIcon />}
      {narrow && chat.waitingApproval ? (
        <span className="sidebar-toggle-dot" aria-hidden="true" />
      ) : null}
    </button>
  )

  const desktopMenu =
    windowChrome === 'overlay' && platform.desktopMenu ? (
      <DesktopAppMenu desktopMenu={platform.desktopMenu} />
    ) : null

  const panelTitle = settings ? (
    <span className="sidebar-scope-title">设置</span>
  ) : activeProject && activeProjectBadge ? (
    <span className="sidebar-scope-title sidebar-scope-project" title={activeProject.name}>
      <span
        className="project-badge project-badge-sm"
        data-hue={activeProjectBadge.hue}
        aria-hidden="true"
      >
        {activeProjectBadge.abbr}
      </span>
      <span>{activeProject.name}</span>
    </span>
  ) : (
    <span className="sidebar-scope-title">
      {activeScope === 'general' ? '普通对话' : activeScope === 'pinned' ? '已置顶' : '全部对话'}
    </span>
  )

  const panelHeaderAction =
    !settings && activeProject && activeProjectBadge ? (
      <ProjectMenuButton
        name={activeProject.name}
        newConversationDisabled={chat.loading || chat.pending}
        onEdit={
          projectBridge
            ? () => setProjectDialog({ kind: 'edit', project: activeProject })
            : undefined
        }
        onNewConversation={() => handleOpenNewDraft(activeProject)}
      />
    ) : undefined

  const searchAction = settings ? (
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

  const workspaceRail = (
    <WorkspaceRail
      chat={chat}
      sidebar={chatSidebar}
      projectBadges={projectBadges}
      inSettings={Boolean(settings)}
      narrow={narrow}
      panelVisible={sidebarVisible}
      hideTopBrand={insetTopBar}
      settingsHref={settingsRoutes.models}
      settingsAttention={settingsAttention}
      searchAction={searchAction}
      onSelectScope={handleSelectScope}
      onTogglePanel={toggleDesktopPanel}
      onOpenSettings={() => {
        if (!narrow && sidebarCollapsed) setDesktopSidebarCollapsed(false)
      }}
      onOpenNewDraft={handleOpenNewDraft}
      onAddProject={handleAddProject}
      pickingProject={pickingProject}
      onEditProject={
        projectBridge ? (project) => setProjectDialog({ kind: 'edit', project }) : undefined
      }
    />
  )

  const windowTitle = settings ? '设置 · Ashore' : title ? `${title} · Ashore` : 'Ashore'

  return (
    <div
      className={sidebarCollapsed && !narrow ? 'app-shell sidebar-collapsed' : 'app-shell'}
      data-window-chrome={windowChrome}
      data-window-material={windowMaterial}
      onClickCapture={guardRouteLink}
    >
      {insetTopBar ? (
        <header className="desktop-inset-topbar">
          <div className="desktop-inset-topbar-leading">
            <button
              ref={insetToggleButton}
              type="button"
              className="icon-button"
              aria-label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
              title={`${sidebarCollapsed ? '展开侧栏' : '收起侧栏'} (${shortcutLabel('B')})`}
              aria-expanded={!sidebarCollapsed}
              aria-controls="app-sidebar-panel"
              onClick={toggleDesktopPanel}
            >
              {sidebarCollapsed ? <SidebarPanelOpenIcon /> : <SidebarPanelCloseIcon />}
            </button>
            <span className="desktop-inset-brand">
              <BrandMark small />
              <BrandWordmark />
            </span>
          </div>
          <span className="desktop-inset-topbar-title">{windowTitle}</span>
        </header>
      ) : null}
      <div className="app-shell-body">
        <AppSidebarFrame
          narrow={narrow}
          visible={sidebarVisible}
          insetTopBar={insetTopBar}
          label={settings ? '设置侧栏' : '会话侧栏'}
          drawerLabel={settings ? '设置导航' : '会话导航'}
          panelTitle={panelTitle}
          panelHeaderAction={panelHeaderAction}
          rail={workspaceRail}
          railRef={sidebarRail}
          closeButtonRef={closeSidebarButton}
          onClose={closeSidebar}
          panelFooter={
            settings ? (
              <a href="#/" className="sidebar-action" onClick={() => setDrawerOpen(false)}>
                <SidebarArrowLeftIcon />
                返回对话
              </a>
            ) : undefined
          }
        >
          <ChatSidebar
            chat={chat}
            sidebar={chatSidebar}
            hidden={Boolean(settings)}
            narrow={narrow}
            visible={sidebarVisible}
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
      </div>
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
      {projectDialog && projectBridge ? (
        <ProjectDialog
          action={projectDialog}
          bridge={projectBridge}
          projects={chat.projects}
          onOpenProject={handleProjectOpened}
          onClose={() => {
            setProjectDialog(null)
            if (projectDialog.kind === 'add') restoreAddProjectEntry()
          }}
        />
      ) : null}
      {confirmation ? <DiscardChangesDialog onResolve={resolveConfirmation} /> : null}
    </div>
  )
}
