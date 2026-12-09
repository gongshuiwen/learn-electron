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
import { CSPProvider } from '@base-ui/react/csp-provider'
import { useQueryClient } from '@tanstack/react-query'
import { Pin } from 'lucide-react'
import {
  iconButtonVariants,
  SidebarMenuIcon,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components'
import {
  ChatPanel,
  ChatSearchButton,
  ChatSearchPalette,
  ChatSidebar,
  computeSmartProjectBadges,
  DeleteProjectDialog,
  deriveComposeState,
  deriveSidebarContext,
  filterConversationsByScope,
  NewConversationButton,
  ProjectDialog,
  ProjectHueDot,
  projectErrorMessage,
  projectGroupId,
  ProjectMenuButton,
  useChat,
  useChatSidebar,
  WorkspaceRail,
  type ChatController,
  type ProjectDialogAction,
  type SidebarScope,
} from '@/features/chat'
import { newMcpBrowsing, showAddMcp, showMcpServer } from '@/features/mcp'
import {
  invalidateModels,
  isModelRepairError,
  newProviderBrowsing,
  showAddPreset,
  showRepairTarget,
  type ModelRecoveryAction,
} from '@/features/models'
import {
  DiscardChangesDialog,
  loadSettingsDialog,
  readSettingsLocation,
  settingsAddChatGPTHref,
  SettingsSearch,
  settingsRepairHref,
  settingsRoutes,
  useAppearance,
  useDesktopSettings,
  useSettingsNavigation,
  type SettingSearchTarget,
} from '@/features/settings'
import { cn, isNewConversationShortcut, isPrimaryShortcut, shortcutLabel } from '@/lib'
import { platform } from '@/platform'
import { AppSidebarFrame } from './shell/AppSidebarFrame'
import { DesktopAppMenu } from './shell/DesktopAppMenu'
import { readSidebarCollapsed, saveSidebarCollapsed } from './shell/sidebar-preferences'

const sidebarMedia = window.matchMedia('(max-width: 800px)')
const SettingsDialog = lazy(loadSettingsDialog)

function watchSidebar(listener: () => void) {
  sidebarMedia.addEventListener('change', listener)
  return () => sidebarMedia.removeEventListener('change', listener)
}

function getModelRecoveryHref(action: ModelRecoveryAction): string {
  if (action.kind === 'open-settings') return settingsRoutes.models
  return settingsRepairHref(action.target)
}

function hasBlockingModal(): boolean {
  return Boolean(
    document.querySelector(
      '[data-slot="alert-dialog-content"][data-open], [data-slot="dialog-content"][data-open]:not(.command-palette):not([data-settings-dialog]), [data-slot="sheet-content"][data-open]:not(.sidebar-drawer)',
    ),
  )
}

export default function App() {
  const chat = useChat()
  const chatSearchButton = useRef<HTMLButtonElement>(null)
  const chatSidebar = useChatSidebar()
  const appearance = useAppearance()
  const desktopSettings = useDesktopSettings()
  const isDesktop = platform.kind === 'desktop'
  const client = useQueryClient()
  const [settings, setSettings] = useState(() => readSettingsLocation(window.location.hash))
  const [providerBrowsing, setProviderBrowsing] = useState(() =>
    newProviderBrowsing(
      settings?.section === 'models' ? settings.repairTarget : undefined,
      settings?.section === 'models' ? settings.addPreset : undefined,
    ),
  )
  const [mcpBrowsing, setMcpBrowsing] = useState(() =>
    newMcpBrowsing(
      settings?.section === 'mcp' ? settings.mcpServerId : undefined,
      settings?.section === 'mcp' ? settings.addMcp : undefined,
    ),
  )
  const settingsScroll = useRef(new Map<string, number>())
  const [searchTarget, setSearchTarget] = useState<SettingSearchTarget | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const sidebarRail = useRef<HTMLElement>(null)
  const railToggleButton = useRef<HTMLButtonElement>(null)
  const narrow = useSyncExternalStore(watchSidebar, () => sidebarMedia.matches)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [projectDialog, setProjectDialog] = useState<ProjectDialogAction | null>(null)
  const [deletingProject, setDeletingProject] = useState<ChatController['projects'][number] | null>(
    null,
  )
  const [pickingProject, setPickingProject] = useState(false)
  const reopenProjectDrawer = useRef(false)
  const pendingComposerFocusScope = useRef<string | null>(null)
  const projectBridge = platform.projects
  const sidebarVisible = narrow ? drawerOpen : !sidebarCollapsed

  function setDesktopSidebarCollapsed(next: boolean) {
    setSidebarCollapsed(next)
    saveSidebarCollapsed(next)
  }

  const { refreshMeta } = chat
  const run = chat.snapshot?.run
  const title = chat.snapshot?.conversation.title

  const { activeScope, activeProjectId, activeProject } = deriveSidebarContext(
    chat,
    chatSidebar.scope,
  )
  const projectBadges = useMemo(() => computeSmartProjectBadges(chat.projects), [chat.projects])
  const activeProjectBadge = activeProject ? projectBadges.get(activeProject.id) : undefined
  const scopedConversationCount = useMemo(
    () => filterConversationsByScope(chat.conversations, activeScope, activeProjectId).length,
    [chat.conversations, activeScope, activeProjectId],
  )
  const settingsAttention = Boolean(
    chat.meta?.engine === 'pi' && !chat.loading && chat.model && !chat.model.configured,
  )
  const convProject = chat.agent
    ? chat.projects.find((project) => project.id === chat.agent?.projectId)
    : undefined
  const convProjectBadge = convProject ? projectBadges.get(convProject.id) : undefined
  const sidebarShowsSameProject = Boolean(
    !narrow && !sidebarCollapsed && chat.agent && activeProject?.id === chat.agent.projectId,
  )
  const generalContextDiverged = Boolean(
    !narrow &&
    !sidebarCollapsed &&
    !chat.loading &&
    !chat.agent &&
    (!chat.selectedId || chat.snapshot) &&
    activeProject,
  )
  const showProjectContext = Boolean(chat.agent) || generalContextDiverged

  const windowChrome =
    platform.kind === 'desktop'
      ? platform.desktopPlatform === 'darwin'
        ? 'inset'
        : 'overlay'
      : undefined

  const navigate = useCallback(
    (hash: string) => {
      const next = readSettingsLocation(hash)
      if (next?.section === 'models') {
        if (next.repairTarget)
          setProviderBrowsing((view) => showRepairTarget(view, next.repairTarget!))
        else if (next.addPreset) setProviderBrowsing((view) => showAddPreset(view, next.addPreset!))
      } else if (next?.section === 'mcp') {
        if (next.addMcp) setMcpBrowsing((view) => showAddMcp(view))
        else if (next.mcpServerId) setMcpBrowsing((view) => showMcpServer(view, next.mcpServerId!))
      }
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
      setSearchTarget({ ...result })
    })
  }

  function focusDesktopToggle() {
    requestAnimationFrame(() => {
      railToggleButton.current?.focus({ preventScroll: true })
    })
  }

  function closeSidebar() {
    if (narrow) setDrawerOpen(false)
    else {
      setDesktopSidebarCollapsed(true)
      focusDesktopToggle()
    }
  }

  function toggleDesktopPanel() {
    if (narrow) {
      setDrawerOpen((open) => !open)
      return
    }
    if (sidebarCollapsed) {
      setDesktopSidebarCollapsed(false)
      focusDesktopToggle()
    } else {
      closeSidebar()
    }
  }

  function revealSidebar(apply: () => void) {
    apply()
    if (narrow) setDrawerOpen(true)
    else if (sidebarCollapsed) setDesktopSidebarCollapsed(false)
  }

  const onRevealContext =
    chat.agent && convProject && !sidebarShowsSameProject
      ? () => revealSidebar(() => chatSidebar.revealProject(convProject.id))
      : generalContextDiverged
        ? () => revealSidebar(() => chatSidebar.setScope('general'))
        : undefined

  function handleSelectScope(nextScope: SidebarScope) {
    const apply = () => {
      chatSidebar.setScope(nextScope)
      if (!narrow && sidebarCollapsed) setDesktopSidebarCollapsed(false)
    }
    if (settings) requestRoute('#/', apply)
    else apply()
  }

  function handleOpenNewDraft(
    project?: ChatController['projects'][number],
    options?: { reveal?: boolean },
  ) {
    if (chat.loading || chat.pending) return
    const targetScope = project ? `project:${project.id}` : 'new'
    const startDraft = () => {
      setDrawerOpen(false)
      pendingComposerFocusScope.current = targetScope
      chat.openDraft(project)
      if (project && options?.reveal !== false) chatSidebar.revealProject(project.id)
      requestAnimationFrame(() => {
        const input = document.getElementById('message') as HTMLTextAreaElement | null
        if (input && !input.disabled) {
          pendingComposerFocusScope.current = null
          input.focus({ preventScroll: true })
        }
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
      pendingComposerFocusScope.current = `project:${project.id}`
      chat.openDraft(project)
    } else {
      chatSidebar.scheduleProjectFocus(project.id)
      if (narrow) setDrawerOpen(true)
    }
  }

  useEffect(() => {
    const targetScope = pendingComposerFocusScope.current
    if (!targetScope || projectDialog) return
    const currentScope = !chat.selectedId
      ? chat.draftProject
        ? `project:${chat.draftProject.id}`
        : 'new'
      : null
    if (currentScope !== targetScope || settings) {
      pendingComposerFocusScope.current = null
      return
    }
    if (!chat.draftReady || chat.loading || chat.sending || drawerOpen) return
    pendingComposerFocusScope.current = null
    document.getElementById('message')?.focus({ preventScroll: true })
  }, [
    chat.selectedId,
    chat.draftProject,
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
    if (searchOpen || settings) return
    if (isPrimaryShortcut(event, 'b')) {
      event.preventDefault()
      toggleDesktopPanel()
    } else if (isNewConversationShortcut(event, isDesktop)) {
      if (chat.loading || chat.pending) return
      event.preventDefault()
      handleOpenNewDraft(sidebarVisible ? activeProject : convProject, {
        reveal: sidebarVisible,
      })
    } else if (isPrimaryShortcut(event, ',')) {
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

  const sidebarToggle = narrow ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            className={cn(iconButtonVariants({ size: 'md' }), 'relative max-[560px]:size-9')}
            type="button"
            aria-label="展开侧栏"
            aria-expanded={sidebarVisible}
            aria-controls="app-sidebar-panel"
            onClick={() => setDrawerOpen(true)}
          />
        }
      >
        <SidebarMenuIcon />
        {chat.waitingApproval ? (
          <span
            className="pointer-events-none absolute top-1 end-1 size-2 rounded-full bg-warning ring-2 ring-warning-ring motion-safe:animate-status-pulse"
            aria-hidden="true"
          />
        ) : null}
      </TooltipTrigger>
      <TooltipContent side="bottom">{`展开侧栏 (${shortcutLabel('B')})`}</TooltipContent>
    </Tooltip>
  ) : null

  const desktopMenu =
    windowChrome === 'overlay' && platform.desktopMenu ? (
      <DesktopAppMenu
        desktopMenu={platform.desktopMenu}
        onStateChange={desktopSettings.applyState}
      />
    ) : null

  const windowBarTitle = settings ? '设置 · Ashore' : 'Ashore'
  const showWindowBar = Boolean(windowChrome && !desktopSettings.fullScreen)

  const scopeLabel = activeProject
    ? activeProject.name
    : activeScope === 'general'
      ? '普通对话'
      : activeScope === 'pinned'
        ? '已置顶'
        : '全部对话'

  const panelTitle = (
    <>
      {activeProjectBadge ? <ProjectHueDot hue={activeProjectBadge.hue} /> : null}
      <span
        data-slot="sidebar-scope-title"
        className="min-w-0 truncate text-sm leading-5 font-ui-strong tracking-[-0.01em] text-ink"
        title={activeProject?.name}
      >
        {scopeLabel}
      </span>
      {scopedConversationCount > 0 ? (
        <span
          data-slot="sidebar-scope-count"
          className="shrink-0 rounded-full bg-ink/[5.5%] px-1.5 text-xs leading-4 font-medium text-quiet tabular-nums"
          aria-hidden="true"
        >
          {scopedConversationCount}
        </span>
      ) : null}
    </>
  )

  const panelHeaderAction =
    activeProject && projectBridge ? (
      <ProjectMenuButton
        name={activeProject.name}
        onEdit={() => setProjectDialog({ kind: 'edit', project: activeProject })}
        onDelete={() => setDeletingProject(activeProject)}
      />
    ) : undefined

  const headerCompose = deriveComposeState(chat, activeProject, false)
  const headerLeading = narrow ? (
    <NewConversationButton
      variant="header"
      projectName={headerCompose.project?.name}
      active={headerCompose.active}
      hasDraft={headerCompose.hasDraft}
      disabled={chat.loading || chat.pending}
      onClick={() => handleOpenNewDraft(headerCompose.project, { reveal: false })}
    />
  ) : null

  const searchAction = (
    <ChatSearchButton
      buttonRef={chatSearchButton}
      searching={!settings && searchOpen}
      title={null}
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
      toggleButtonRef={railToggleButton}
      settingsHref={settingsRoutes.models}
      settingsAttention={settingsAttention}
      searchAction={searchAction}
      onSelectScope={handleSelectScope}
      onTogglePanel={toggleDesktopPanel}
      onOpenSettings={() => setDrawerOpen(false)}
      onOpenNewDraft={handleOpenNewDraft}
      onAddProject={handleAddProject}
      pickingProject={pickingProject}
      onEditProject={
        projectBridge ? (project) => setProjectDialog({ kind: 'edit', project }) : undefined
      }
      onDeleteProject={projectBridge ? (project) => setDeletingProject(project) : undefined}
    />
  )

  return (
    <CSPProvider disableStyleElements>
      <TooltipProvider>
        <div
          className={
            sidebarCollapsed && !narrow
              ? 'app-shell sidebar-collapsed flex h-dvh min-w-0 flex-col overflow-clip'
              : 'app-shell flex h-dvh min-w-0 flex-col overflow-clip'
          }
          data-slot="app-shell"
          data-window-chrome={windowChrome}
          data-window-fullscreen={windowChrome && desktopSettings.fullScreen ? 'true' : undefined}
          onClickCapture={guardRouteLink}
        >
          {showWindowBar ? (
            <div className="desktop-window-bar">
              <div className="desktop-window-leading" aria-hidden="true" />
              <span
                className="desktop-window-title pointer-events-none max-w-full truncate text-center text-xs leading-4 font-normal text-quiet"
                aria-hidden="true"
              >
                {windowBarTitle}
              </span>
              <div className="desktop-window-actions">
                {desktopSettings.zoomPercent !== 100 ? (
                  <button
                    type="button"
                    className="desktop-bar-zoom-reset inline-flex h-[22px] shrink-0 items-center rounded-sm bg-action-soft px-1.5 font-mono text-xs leading-none font-medium text-action-text tabular-nums transition-colors duration-100 enabled:hover:bg-action-soft-hover enabled:active:bg-action-soft-active disabled:opacity-50"
                    aria-label={`重置缩放，当前 ${desktopSettings.zoomPercent}%`}
                    title={`当前缩放 ${desktopSettings.zoomPercent}%，点击重置 (${shortcutLabel('0')})`}
                    disabled={desktopSettings.busyAction === 'reset-zoom'}
                    onClick={() => void desktopSettings.runAction('reset-zoom')}
                  >
                    {`${desktopSettings.zoomPercent}%`}
                  </button>
                ) : null}
                {platform.desktopMenu ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          className={cn(
                            iconButtonVariants({ size: 'xs' }),
                            'rounded-md data-[active=true]:bg-action-soft data-[active=true]:text-action-text data-[active=true]:enabled:hover:bg-action-soft-hover data-[active=true]:enabled:hover:text-action-text',
                          )}
                          aria-label={desktopSettings.alwaysOnTop ? '取消窗口置顶' : '窗口置顶'}
                          aria-pressed={desktopSettings.alwaysOnTop}
                          data-active={desktopSettings.alwaysOnTop || undefined}
                          disabled={desktopSettings.busyAction === 'toggle-always-on-top'}
                          onClick={() => void desktopSettings.runAction('toggle-always-on-top')}
                        />
                      }
                    >
                      <Pin aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {desktopSettings.alwaysOnTop ? '取消窗口置顶' : '窗口置顶'}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
                {desktopMenu}
              </div>
            </div>
          ) : null}
          <div data-slot="app-shell-body" className="flex min-h-0 min-w-0 flex-1 overflow-clip">
            <AppSidebarFrame
              narrow={narrow}
              visible={sidebarVisible}
              label="会话侧栏"
              drawerLabel="会话导航"
              panelTitle={panelTitle}
              panelHeaderAction={panelHeaderAction}
              rail={workspaceRail}
              railRef={sidebarRail}
              onClose={closeSidebar}
            >
              <ChatSidebar
                chat={chat}
                sidebar={chatSidebar}
                projectBadges={projectBadges}
                hidden={false}
                narrow={narrow}
                visible={sidebarVisible}
                onOpenDraft={(project) => handleOpenNewDraft(project, { reveal: false })}
                onNavigate={() => setDrawerOpen(false)}
              />
            </AppSidebarFrame>
            <ChatPanel
              chat={chat}
              narrow={narrow}
              sidebarToggle={sidebarToggle}
              headerLeading={headerLeading}
              showProjectContext={showProjectContext}
              projectName={convProject?.name}
              projectBadge={convProjectBadge}
              projectBadges={projectBadges}
              onRevealContext={onRevealContext}
              onSwitchDraftScope={(project) => handleOpenNewDraft(project, { reveal: false })}
              modelSettingsHref={settingsRoutes.models}
              chatgptSettingsHref={settingsAddChatGPTHref}
              mcpSettingsHref={settingsRoutes.mcp}
              getModelRecoveryHref={getModelRecoveryHref}
            />
            {settings ? (
              <Suspense fallback={null}>
                <SettingsDialog
                  section={settings.section}
                  appearance={appearance}
                  desktop={desktopSettings}
                  engine={chat.meta?.engine}
                  mcpEnabled={chat.mcpEnabled}
                  error={chat.error}
                  onRetry={chat.retry}
                  activeRun={chat.active}
                  activeInstanceId={chat.active ? run?.target?.instanceId : undefined}
                  activeMcpServerIds={chat.active ? run?.mcpServerIds : undefined}
                  repairTarget={settings.repairTarget}
                  searchTarget={searchTarget}
                  searchOpen={searchOpen}
                  onOpenSearch={() => setSearchOpen(true)}
                  onRequestClose={() => requestRoute('#/')}
                  browsing={providerBrowsing}
                  setBrowsing={setProviderBrowsing}
                  mcpBrowsing={mcpBrowsing}
                  setMcpBrowsing={setMcpBrowsing}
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
                mcpSettings={chat.mcpEnabled}
                desktopAvailable={desktopSettings.available}
                launchAtLoginAvailable={Boolean(desktopSettings.state?.launchAtLogin.available)}
                wakeShortcutAvailable={Boolean(desktopSettings.state?.wakeShortcut.available)}
                onSelect={selectSetting}
                onClose={() => setSearchOpen(false)}
              />
            ) : (
              <ChatSearchPalette
                chat={chat}
                sidebar={chatSidebar}
                projectBadges={projectBadges}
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
              mcpEnabled={chat.mcpEnabled}
              supportedExecutionModes={chat.supportedExecutionModes}
              conversationCount={
                projectDialog.kind === 'edit'
                  ? chat.conversations.filter(
                      (item) => item.agent?.projectId === projectDialog.project.id,
                    ).length
                  : undefined
              }
              onOpenMcpSettings={() => {
                setProjectDialog(null)
                requestRoute(settingsRoutes.mcp)
              }}
              onRequestDelete={
                projectDialog.kind === 'edit'
                  ? () => setDeletingProject(projectDialog.project)
                  : undefined
              }
              onOpenProject={handleProjectOpened}
              onClose={() => {
                setProjectDialog(null)
                if (projectDialog.kind === 'add') restoreAddProjectEntry()
              }}
            />
          ) : null}
          {deletingProject && projectBridge ? (
            <DeleteProjectDialog
              project={deletingProject}
              conversationCount={
                chat.conversations.filter((item) => item.agent?.projectId === deletingProject.id)
                  .length
              }
              onConfirm={async (projectId) => {
                await chat.removeProject(projectId)
                setDeletingProject(null)
                setProjectDialog((current) =>
                  current?.kind === 'edit' && current.project.id === projectId ? null : current,
                )
                if (chatSidebar.scope === projectGroupId(projectId)) {
                  chatSidebar.setScope('all')
                }
              }}
              onClose={() => setDeletingProject(null)}
            />
          ) : null}
          {confirmation ? <DiscardChangesDialog onResolve={resolveConfirmation} /> : null}
        </div>
      </TooltipProvider>
    </CSPProvider>
  )
}
