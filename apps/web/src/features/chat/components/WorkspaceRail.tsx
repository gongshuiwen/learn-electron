import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import type { Project } from '@/api'
import {
  BrandMark,
  SidebarFolderPlusIcon,
  SidebarInboxIcon,
  SidebarMessageIcon,
  SidebarPanelCloseIcon,
  SidebarPanelOpenIcon,
  SidebarPinIcon,
  SidebarSettingsIcon,
} from '@/components'
import { newConversationShortcutLabel, shortcutLabel } from '@/lib'
import { platform } from '@/platform'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import {
  deriveComposeState,
  deriveSidebarContext,
  projectGroupId,
  useScrollEdges,
  type ChatSidebarState,
  type SidebarScope,
} from '../state/use-chat-sidebar'
import { NewConversationButton } from './NewConversationButton'
import { ProjectMenu } from './ProjectMenu'

interface RailTooltipState {
  label: string
  detail?: string | undefined
  left: number
  top: number
  host: HTMLElement
}

const TOOLTIP_OPEN_DELAY_MS = 320
const TOOLTIP_WARM_WINDOW_MS = 850
const TOOLTIP_EDGE_MARGIN = 24

function resolveTooltipTarget(container: HTMLElement): HTMLElement {
  return (
    (container.matches('button, a')
      ? container
      : container.querySelector<HTMLElement>('button, a')) ?? container
  )
}

export function WorkspaceRail({
  chat,
  sidebar,
  projectBadges,
  inSettings,
  narrow,
  panelVisible,
  toggleButtonRef,
  settingsHref,
  settingsAttention = false,
  searchAction,
  onSelectScope,
  onTogglePanel,
  onOpenSettings,
  onOpenNewDraft,
  onAddProject,
  onEditProject,
  onDeleteProject,
  pickingProject = false,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  inSettings: boolean
  narrow: boolean
  panelVisible: boolean
  toggleButtonRef?: RefObject<HTMLButtonElement | null>
  settingsHref: string
  settingsAttention?: boolean
  searchAction: ReactNode
  onSelectScope: (scope: SidebarScope) => void
  onTogglePanel: () => void
  onOpenSettings: () => void
  onOpenNewDraft: (project?: Project, options?: { reveal?: boolean }) => void
  onAddProject?: (() => void) | undefined
  onEditProject?: ((project: Project) => void) | undefined
  onDeleteProject?: ((project: Project) => void) | undefined
  pickingProject?: boolean
}) {
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [editingPortalHost, setEditingPortalHost] = useState<HTMLElement | null>(null)
  const [tooltip, setTooltip] = useState<RailTooltipState | null>(null)
  const editingAnchorRef = useRef<HTMLButtonElement | null>(null)
  const projectsRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef({ open: 0, warm: 0, isWarm: false, visible: false })
  const {
    hasProjects,
    activeScope,
    activeProject,
    runStatus: currentRunStatus,
  } = deriveSidebarContext(chat, sidebar.scope)
  const { edges: projectsScrollEdges, sync: syncProjectsScrollEdges } = useScrollEdges(
    projectsRef,
    hasProjects,
    chat.projects.length,
  )
  const badges = useMemo(
    () => projectBadges ?? computeSmartProjectBadges(chat.projects),
    [projectBadges, chat.projects],
  )
  const projectCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of chat.conversations) {
      const id = item.agent?.projectId
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }, [chat.conversations])

  const actionsDisabled = chat.loading || chat.pending
  const activeConversation = chat.selectedId
    ? chat.conversations.find((item) => item.id === chat.selectedId)
    : undefined
  const activeConversationProjectId = activeConversation?.agent?.projectId
  const compose = deriveComposeState(chat, activeProject, panelVisible)
  const composeActive = !inSettings && compose.active
  const composeShortcut = newConversationShortcutLabel(platform.kind === 'desktop')
  const composeLabel = compose.project ? `在「${compose.project.name}」中新建对话` : '新建对话'
  const composeTooltipLabel =
    compose.hasDraft && !composeActive ? `继续草稿 · ${composeLabel}` : composeLabel
  const allStatus = currentRunStatus
  const generalStatus =
    activeConversation && !activeConversationProjectId ? currentRunStatus : undefined
  const pinnedStatus = activeConversation?.pinned ? currentRunStatus : undefined
  const editingProject = editingProjectId
    ? chat.projects.find((project) => project.id === editingProjectId)
    : undefined

  const hideTooltip = useCallback((coolDown = false) => {
    const state = tipRef.current
    window.clearTimeout(state.open)
    state.open = 0
    if (coolDown) {
      window.clearTimeout(state.warm)
      state.warm = 0
      state.isWarm = false
    } else if (state.visible) {
      window.clearTimeout(state.warm)
      state.isWarm = true
      state.warm = window.setTimeout(() => {
        state.warm = 0
        state.isWarm = false
      }, TOOLTIP_WARM_WINDOW_MS)
    }
    state.visible = false
    setTooltip(null)
  }, [])

  useEffect(() => {
    const state = tipRef.current
    return () => {
      window.clearTimeout(state.open)
      window.clearTimeout(state.warm)
    }
  }, [])

  useEffect(() => {
    if (!tooltip) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideTooltip(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tooltip, hideTooltip])

  const showTooltip = useCallback(
    (target: HTMLElement, label: string, detail?: string, immediate = false) => {
      if (editingProjectId) return
      if (
        target.getAttribute('aria-haspopup') === 'dialog' &&
        target.getAttribute('aria-expanded') === 'true'
      ) {
        return
      }
      const state = tipRef.current
      window.clearTimeout(state.open)
      const reveal = () => {
        state.open = 0
        const rect = target.getBoundingClientRect()
        if (!rect.width && !rect.height) return
        const host = target.closest('dialog') ?? document.body
        const top = Math.max(
          TOOLTIP_EDGE_MARGIN,
          Math.min(
            window.innerHeight - TOOLTIP_EDGE_MARGIN,
            Math.round(rect.top + rect.height / 2),
          ),
        )
        state.visible = true
        window.clearTimeout(state.warm)
        state.isWarm = true
        state.warm = window.setTimeout(() => {
          state.warm = 0
          state.isWarm = false
        }, TOOLTIP_WARM_WINDOW_MS)
        setTooltip({ label, detail, left: Math.round(rect.right + 10), top, host })
      }
      if (immediate || state.isWarm) reveal()
      else state.open = window.setTimeout(reveal, TOOLTIP_OPEN_DELAY_MS)
    },
    [editingProjectId],
  )

  function tooltipHandlers(label: string, detail?: string) {
    return {
      onMouseEnter: (event: MouseEvent<HTMLElement>) =>
        showTooltip(resolveTooltipTarget(event.currentTarget), label, detail, false),
      onMouseLeave: () => hideTooltip(false),
      onFocus: (event: FocusEvent<HTMLElement>) => {
        const target =
          event.target instanceof HTMLElement
            ? event.target
            : resolveTooltipTarget(event.currentTarget)
        if (target.matches(':focus-visible')) showTooltip(target, label, detail, true)
      },
      onBlur: () => hideTooltip(true),
    }
  }

  return (
    <div
      className="workspace-rail"
      role="navigation"
      aria-label="空间导航"
      onClickCapture={() => hideTooltip(true)}
      onMouseLeave={() => hideTooltip(true)}
    >
      <div className="workspace-rail-brand-slot">
        <span className="workspace-rail-brand" {...tooltipHandlers('Ashore')}>
          <BrandMark small />
          <span className="sr-only">Ashore</span>
        </span>
      </div>

      <div className="workspace-rail-group">
        <NewConversationButton
          variant="rail"
          projectName={compose.project?.name}
          active={composeActive}
          hasDraft={compose.hasDraft}
          disabled={actionsDisabled}
          title={null}
          {...tooltipHandlers(composeTooltipLabel, composeShortcut)}
          onClick={() => onOpenNewDraft(compose.project, { reveal: panelVisible })}
        />
        {!narrow ? (
          <button
            ref={toggleButtonRef}
            type="button"
            className="workspace-rail-btn workspace-rail-toggle"
            aria-label={panelVisible ? '收起侧栏' : '展开侧栏'}
            aria-expanded={panelVisible}
            aria-controls="app-sidebar-panel"
            {...tooltipHandlers(panelVisible ? '收起侧栏' : '展开侧栏', shortcutLabel('B'))}
            onClick={onTogglePanel}
          >
            {panelVisible ? <SidebarPanelCloseIcon /> : <SidebarPanelOpenIcon />}
          </button>
        ) : null}
      </div>

      <div className="workspace-rail-divider" aria-hidden="true" />

      <div className="workspace-rail-group">
        <button
          type="button"
          className="workspace-rail-btn"
          aria-label="全部对话"
          aria-current={!inSettings && activeScope === 'all' ? 'page' : undefined}
          data-run-status={allStatus}
          {...tooltipHandlers('全部对话', hasProjects ? '跨项目时间流' : undefined)}
          onClick={() => onSelectScope('all')}
        >
          <SidebarInboxIcon />
          {allStatus ? (
            <span className="workspace-rail-dot" data-status={allStatus} aria-hidden="true" />
          ) : null}
        </button>

        {hasProjects ? (
          <button
            type="button"
            className="workspace-rail-btn"
            aria-label="普通对话"
            aria-current={!inSettings && activeScope === 'general' ? 'page' : undefined}
            data-run-status={generalStatus}
            {...tooltipHandlers('普通对话', '不绑定本机目录')}
            onClick={() => onSelectScope('general')}
          >
            <SidebarMessageIcon />
            {generalStatus ? (
              <span className="workspace-rail-dot" data-status={generalStatus} aria-hidden="true" />
            ) : null}
          </button>
        ) : (
          <button
            type="button"
            className="workspace-rail-btn"
            aria-label="已置顶"
            aria-current={!inSettings && activeScope === 'pinned' ? 'page' : undefined}
            data-run-status={pinnedStatus}
            {...tooltipHandlers('已置顶对话')}
            onClick={() => onSelectScope('pinned')}
          >
            <SidebarPinIcon />
            {pinnedStatus ? (
              <span className="workspace-rail-dot" data-status={pinnedStatus} aria-hidden="true" />
            ) : null}
          </button>
        )}
      </div>

      {hasProjects ? (
        <>
          <div className="workspace-rail-divider" aria-hidden="true" />
          {onAddProject ? (
            <button
              type="button"
              className="workspace-rail-btn workspace-rail-add-project"
              data-add-project
              aria-label="添加项目"
              disabled={actionsDisabled || pickingProject}
              {...tooltipHandlers('添加项目', '从本机文件夹添加项目')}
              onClick={onAddProject}
            >
              <SidebarFolderPlusIcon />
            </button>
          ) : null}
          <div
            ref={projectsRef}
            className="workspace-rail-projects scroll-fade-y"
            data-scrolled-top={projectsScrollEdges.top || undefined}
            data-scrolled-bottom={projectsScrollEdges.bottom || undefined}
            onScroll={(event) => {
              hideTooltip(true)
              syncProjectsScrollEdges(event.currentTarget)
            }}
          >
            {chat.projects.map((project) => {
              const scopeId = projectGroupId(project.id)
              const badge = badges.get(project.id)!
              const projectStatus =
                activeConversationProjectId === project.id ? currentRunStatus : undefined
              const count = projectCounts.get(project.id) ?? 0
              const statusNote =
                projectStatus === 'waiting_approval'
                  ? '等待审批'
                  : projectStatus === 'running'
                    ? '生成中'
                    : undefined
              const detail = statusNote
                ? `${count} 条会话 · ${statusNote}`
                : `${count} 条会话 · 右键自定义`
              return (
                <button
                  key={project.id}
                  type="button"
                  className="workspace-rail-btn workspace-rail-project"
                  data-project-rail={project.id}
                  data-project-focus={project.id}
                  aria-label={project.name}
                  aria-current={!inSettings && activeScope === scopeId ? 'page' : undefined}
                  data-run-status={projectStatus}
                  {...tooltipHandlers(project.name, detail)}
                  onClick={() => onSelectScope(scopeId)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    hideTooltip(true)
                    editingAnchorRef.current = event.currentTarget
                    setEditingPortalHost(event.currentTarget.closest('dialog') ?? document.body)
                    setEditingProjectId(project.id)
                  }}
                >
                  <span className="project-badge" data-hue={badge.hue} aria-hidden="true">
                    {badge.abbr}
                  </span>
                  {projectStatus ? (
                    <span
                      className="workspace-rail-dot"
                      data-status={projectStatus}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              )
            })}
          </div>
        </>
      ) : null}

      <div className="workspace-rail-footer">
        <div className="workspace-rail-divider" aria-hidden="true" />
        <span
          className="workspace-rail-action-slot"
          {...tooltipHandlers('搜索对话', shortcutLabel('K'))}
        >
          {searchAction}
        </span>
        <a
          href={settingsHref}
          className="workspace-rail-btn"
          aria-label="设置"
          aria-current={inSettings ? 'page' : undefined}
          data-attention={settingsAttention || undefined}
          {...tooltipHandlers('设置', settingsAttention ? '模型或授权待处理' : shortcutLabel(','))}
          onClick={onOpenSettings}
        >
          <SidebarSettingsIcon />
          {settingsAttention ? (
            <span
              className="workspace-rail-dot"
              data-status="waiting_approval"
              aria-hidden="true"
            />
          ) : null}
        </a>
      </div>

      {tooltip
        ? createPortal(
            <div
              role="tooltip"
              className="workspace-rail-tooltip"
              style={{ left: `${tooltip.left}px`, top: `${tooltip.top}px` }}
            >
              <span className="workspace-rail-tooltip-label">{tooltip.label}</span>
              {tooltip.detail ? (
                <span className="workspace-rail-tooltip-detail">{tooltip.detail}</span>
              ) : null}
            </div>,
            tooltip.host,
          )
        : null}

      {editingProject && editingPortalHost ? (
        <ProjectMenu
          portalHost={editingPortalHost}
          name={editingProject.name}
          anchorRef={editingAnchorRef}
          placement="right"
          newConversationDisabled={actionsDisabled}
          onEdit={onEditProject ? () => onEditProject(editingProject) : undefined}
          onNewConversation={() => onOpenNewDraft(editingProject)}
          onDelete={onDeleteProject ? () => onDeleteProject(editingProject) : undefined}
          onClose={(restoreFocus) => {
            setEditingProjectId(null)
            setEditingPortalHost(null)
            if (restoreFocus) editingAnchorRef.current?.focus({ preventScroll: true })
          }}
        />
      ) : null}
    </div>
  )
}
