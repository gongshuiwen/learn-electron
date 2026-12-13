import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { CSPProvider } from '@base-ui/react/csp-provider'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, PanelLeft } from 'lucide-react'
import {
  Badge,
  Button,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components'
import {
  aggregateConversationStatuses,
  ChatPanel,
  ChatSearchButton,
  ChatSearchPalette,
  ChatSidebar,
  computeSmartProjectBadges,
  ConversationHeader,
  DeleteProjectDialog,
  deriveComposeState,
  deriveSidebarContext,
  filterConversationsByScope,
  formatScopeStatusDetail,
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
  type SidebarVisualStatus,
} from '@/features/chat'
import { useWorkbench, WorkbenchToggleButton } from '@/features/workbench'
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
import {
  acpProfileIdFromAgentId,
  cn,
  isNewConversationShortcut,
  isPrimaryShortcut,
  isShiftedPrimaryShortcut,
  shortcutLabel,
  type ThemeContrast,
  type ThemeMode,
  type ThemeSource,
} from '@/lib'
import { platform, type DesktopMenuAction } from '@/platform'
import { AppSidebarFrame } from './shell/AppSidebarFrame'
import { AppTopBar } from './shell/AppTopBar'
import { useWorkbenchLayout } from './shell/use-workbench-layout'
import { workspaceRailWidth } from './shell/workbench-layout'

const SettingsDialog = lazy(loadSettingsDialog)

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

export interface AppDevToolbarContext {
  readonly appearance: {
    readonly mode: ThemeSource
    readonly activeMode: ThemeMode
    readonly contrast: ThemeContrast
    changeMode: (next: ThemeSource) => void
    changeContrast: (next: ThemeContrast) => void
  }
  readonly desktop: {
    readonly available: boolean
    readonly zoomPercent: number
    readonly busyAction: DesktopMenuAction | null
    runAction: (action: DesktopMenuAction) => Promise<void>
  }
  readonly engine?: 'pi' | 'mock' | undefined
  readonly selectedConversationId: string | null
  readonly layoutMode?: 'compact' | 'standard' | 'wide' | undefined
}

export default function App({
  renderDevLeading,
  readOnlyProjects = false,
  suppressAutoOpenWorkbenchIds,
}: {
  renderDevLeading?: ((context: AppDevToolbarContext) => ReactNode) | undefined
  readOnlyProjects?: boolean | undefined
  suppressAutoOpenWorkbenchIds?: ReadonlySet<string> | undefined
} = {}) {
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
  const addProjectButton = useRef<HTMLButtonElement>(null)
  const sidebarToggleButton = useRef<HTMLButtonElement>(null)
  const workbench = useWorkbench({
    conversationId: chat.selectedId,
    projectId: chat.agent?.projectId ?? chat.draftProject?.id,
    messages: chat.snapshot?.messages ?? [],
    suppressAutoOpenPending: Boolean(
      chat.selectedId && suppressAutoOpenWorkbenchIds?.has(chat.selectedId),
    ),
  })
  const {
    mode,
    narrow,
    preset: workbenchPreset,
    setPreset: setWorkbenchPreset,
    workbenchFocused,
    sidebarSize,
    sidebarVisible,
    setSidebarVisible,
    drawer,
    closeDrawer,
    workbenchView,
  } = useWorkbenchLayout(workbench)
  const sidebarDocked = !narrow && sidebarVisible
  const [projectDialog, setProjectDialog] = useState<ProjectDialogAction | null>(null)
  const [deletingProject, setDeletingProject] = useState<ChatController['projects'][number] | null>(
    null,
  )
  const [pickingProject, setPickingProject] = useState(false)
  const reopenProjectDrawer = useRef(false)
  const pendingComposerFocusScope = useRef<string | null>(null)
  const projectBridge = readOnlyProjects ? undefined : platform.projects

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
    chat.meta &&
    !chat.loading &&
    !chat.session.ready &&
    (chat.session.recoveryTarget === 'acp' ||
      (chat.meta.engine === 'pi' && chat.session.recoveryTarget === 'models')),
  )
  const convProject = chat.agent
    ? chat.projects.find((project) => project.id === chat.agent?.projectId)
    : undefined
  const convProjectBadge = convProject ? projectBadges.get(convProject.id) : undefined
  const sidebarShowsSameProject = Boolean(
    sidebarDocked && chat.agent && activeProject?.id === chat.agent.projectId,
  )
  const generalContextDiverged = Boolean(
    sidebarDocked &&
    !chat.loading &&
    !chat.agent &&
    (!chat.selectedId || chat.snapshot) &&
    activeProject,
  )
  const showProjectContext = Boolean(chat.agent) || generalContextDiverged

  const windowChrome: 'inset' | 'overlay' | undefined =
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
      closeDrawer()
      setSearchOpen(false)
      setSearchTarget(null)
      setSettings(next)
      void refreshMeta().catch(() => {})
    },
    [closeDrawer, refreshMeta],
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

  function toggleSidebar() {
    setSidebarVisible(!sidebarVisible)
    if (narrow) return
    requestAnimationFrame(() => {
      sidebarToggleButton.current?.focus({ preventScroll: true })
    })
  }

  function revealSidebar(apply: () => void) {
    apply()
    setSidebarVisible(true)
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
      if (!narrow) setSidebarVisible(true)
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
      closeDrawer()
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
    if (reopenProjectDrawer.current && narrow) setSidebarVisible(true, addProjectButton)
    else requestAnimationFrame(() => addProjectButton.current?.focus({ preventScroll: true }))
  }

  const handleAddProject =
    chat.projectsEnabled && projectBridge
      ? () => {
          const startAdd = async () => {
            // Close the drawer before showing the system directory chooser.
            reopenProjectDrawer.current = !!drawer && !settings
            closeDrawer()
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
    if (created) {
      setSidebarVisible(!narrow)
      pendingComposerFocusScope.current = `project:${project.id}`
      chat.openDraft(project)
    } else {
      setSidebarVisible(true)
      chatSidebar.scheduleProjectFocus(project.id)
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
    if (!chat.draftReady || chat.loading || chat.sending || drawer) return
    pendingComposerFocusScope.current = null
    document.getElementById('message')?.focus({ preventScroll: true })
  }, [
    chat.selectedId,
    chat.draftProject,
    chat.draftReady,
    chat.loading,
    chat.sending,
    drawer,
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
      toggleSidebar()
    } else if (isShiftedPrimaryShortcut(event, 'e')) {
      if (!workbench.available) return
      event.preventDefault()
      workbench.toggle()
    } else if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.code === 'Backquote'
    ) {
      if (!workbench.isProjectWorkspace || !workbench.open) return
      event.preventDefault()
      workbench.toggleOutputDrawer()
    } else if (isNewConversationShortcut(event, isDesktop)) {
      if (chat.loading || chat.pending) return
      event.preventDefault()
      handleOpenNewDraft(sidebarVisible ? activeProject : convProject, {
        reveal: sidebarVisible,
      })
    } else if (isPrimaryShortcut(event, ',')) {
      event.preventDefault()
      closeDrawer()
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

  const backgroundSummary = useMemo(
    () =>
      aggregateConversationStatuses(
        chat.conversations.filter((item) => item.id !== chat.selectedId),
        chat.conversationStatuses,
      ),
    [chat.conversations, chat.conversationStatuses, chat.selectedId],
  )
  const sidebarToggleStatus: SidebarVisualStatus | undefined = !sidebarVisible
    ? (backgroundSummary.highest ??
      (narrow && chat.waitingApproval ? 'waiting_approval' : undefined))
    : undefined
  const sidebarToggleDetail =
    !sidebarVisible && backgroundSummary.highest
      ? formatScopeStatusDetail(backgroundSummary)
      : undefined
  const sidebarToggleLabel = sidebarVisible ? '收起侧栏' : '展开侧栏'
  const sidebarToggle = (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            ref={sidebarToggleButton}
            variant="ghost"
            size="icon-sm"
            data-slot="sidebar-toggle"
            data-background-status={sidebarToggleStatus}
            className={cn(
              'relative text-muted-foreground',
              sidebarDocked && 'bg-selected text-foreground enabled:hover:bg-selected',
            )}
            aria-label={sidebarToggleLabel}
            aria-expanded={sidebarVisible}
            aria-controls="app-sidebar-panel"
            disabled={Boolean(settings)}
            onClick={toggleSidebar}
          />
        }
      >
        <PanelLeft strokeWidth={1.7} aria-hidden="true" />
        {sidebarToggleStatus ? (
          <StatusDot
            kind={
              sidebarToggleStatus === 'waiting_approval'
                ? 'warn'
                : sidebarToggleStatus === 'failed'
                  ? 'danger'
                  : sidebarToggleStatus === 'running'
                    ? 'running'
                    : 'ok'
            }
            pulse={sidebarToggleStatus === 'waiting_approval'}
            className="pointer-events-none absolute top-1 end-1"
          />
        ) : null}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <span>{`${sidebarToggleLabel} (${shortcutLabel('B')})`}</span>
        {sidebarToggleDetail ? (
          <span className="text-xs leading-4 opacity-80">{`后台 ${sidebarToggleDetail}`}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )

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
        className="min-w-0 truncate text-sm leading-5 font-medium tracking-[-0.01em] text-foreground"
        title={activeProject?.name}
      >
        {scopeLabel}
      </span>
      {scopedConversationCount > 0 ? (
        <Badge
          data-slot="sidebar-scope-count"
          variant="secondary"
          className="bg-foreground/[5.5%] px-1.5"
          aria-hidden="true"
        >
          {scopedConversationCount}
        </Badge>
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
      width={workspaceRailWidth}
      chat={chat}
      sidebar={chatSidebar}
      projectBadges={projectBadges}
      inSettings={Boolean(settings)}
      panelVisible={sidebarVisible}
      settingsHref={settingsRoutes.models}
      settingsAttention={settingsAttention}
      searchAction={searchAction}
      onSelectScope={handleSelectScope}
      onOpenSettings={closeDrawer}
      onOpenNewDraft={handleOpenNewDraft}
      onAddProject={handleAddProject}
      addProjectButtonRef={addProjectButton}
      pickingProject={pickingProject}
      onEditProject={
        projectBridge ? (project) => setProjectDialog({ kind: 'edit', project }) : undefined
      }
      onDeleteProject={projectBridge ? (project) => setDeletingProject(project) : undefined}
    />
  )

  const topBarCenter = settings ? (
    <span
      data-slot="app-topbar-title"
      className="truncate text-sm leading-5 font-medium text-muted-foreground"
    >
      设置 · Ashore
    </span>
  ) : (
    <ConversationHeader
      key={chat.selectedId ?? 'home'}
      chat={chat}
      narrow={narrow}
      showProjectContext={showProjectContext}
      projectName={convProject?.name}
      projectBadge={convProjectBadge}
      onRevealContext={onRevealContext}
    />
  )

  return (
    <CSPProvider disableStyleElements>
      <TooltipProvider>
        <div
          className={cn(
            'app-shell flex h-dvh min-w-0 flex-col overflow-clip bg-sidebar',
            !narrow && !sidebarVisible && 'sidebar-collapsed',
          )}
          data-slot="app-shell"
          data-compact={narrow ? '' : undefined}
          data-window-chrome={windowChrome}
          data-window-fullscreen={windowChrome && desktopSettings.fullScreen ? 'true' : undefined}
          onClickCapture={guardRouteLink}
        >
          <AppTopBar
            windowChrome={windowChrome}
            desktop={windowChrome ? desktopSettings : undefined}
            leading={
              <>
                {sidebarToggle}
                {workbenchFocused && !settings ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    data-slot="workbench-exit-focus"
                    className="h-7 shrink-0 gap-1.5 rounded-full px-2.5 text-xs"
                    onClick={() => setWorkbenchPreset('split')}
                  >
                    <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>返回对话</span>
                    {chat.waitingApproval ? (
                      <StatusDot kind="warn" pulse />
                    ) : chat.active ? (
                      <StatusDot kind="active" pulse />
                    ) : null}
                  </Button>
                ) : null}
                {renderDevLeading?.({
                  appearance,
                  desktop: desktopSettings,
                  engine: chat.meta?.engine,
                  selectedConversationId: chat.selectedId,
                  layoutMode: mode,
                })}
                {headerLeading}
              </>
            }
            center={topBarCenter}
            trailing={<WorkbenchToggleButton workbench={workbench} disabled={Boolean(settings)} />}
          />
          <div data-slot="app-shell-body" className="flex min-h-0 min-w-0 flex-1 overflow-clip">
            <AppSidebarFrame
              narrow={narrow}
              size={sidebarSize}
              visible={sidebarVisible}
              label="会话侧栏"
              drawerLabel="会话导航"
              panelTitle={panelTitle}
              panelHeaderAction={panelHeaderAction}
              rail={workspaceRail}
              initialFocus={drawer?.initialFocus}
              onClose={closeDrawer}
            >
              <ChatSidebar
                chat={chat}
                sidebar={chatSidebar}
                hidden={false}
                narrow={narrow}
                visible={sidebarVisible}
                onOpenDraft={(project) => handleOpenNewDraft(project, { reveal: false })}
                onNavigate={closeDrawer}
              />
            </AppSidebarFrame>
            <ChatPanel
              chat={chat}
              workbench={workbench}
              workbenchView={workbenchView}
              workbenchPreset={workbenchPreset}
              onChangeWorkbenchPreset={setWorkbenchPreset}
              narrow={narrow}
              projectBadge={convProjectBadge}
              projectBadges={projectBadges}
              onSwitchDraftScope={(project) => handleOpenNewDraft(project, { reveal: false })}
              modelSettingsHref={settingsRoutes.models}
              chatgptSettingsHref={settingsAddChatGPTHref}
              mcpSettingsHref={settingsRoutes.mcp}
              acpSettingsHref={settingsRoutes.acp}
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
                  acpEnabled={chat.acpEnabled}
                  error={chat.error}
                  onRetry={chat.retry}
                  activeInstanceId={chat.active ? run?.target?.instanceId : undefined}
                  activeMcpServerIds={chat.active ? run?.mcpServerIds : undefined}
                  activeAcpProfileId={
                    chat.active ? acpProfileIdFromAgentId(run?.agentId) : undefined
                  }
                  addAcp={settings.addAcp}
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
                acpSettings={chat.acpEnabled}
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
                onNavigate={closeDrawer}
              />
            )
          ) : null}
          {projectDialog && projectBridge ? (
            <ProjectDialog
              action={projectDialog}
              bridge={projectBridge}
              projects={chat.projects}
              mcpEnabled={chat.mcpEnabled}
              acpEnabled={chat.acpEnabled}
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
              onOpenAcpSettings={() => {
                setProjectDialog(null)
                requestRoute(settingsRoutes.acp)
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
