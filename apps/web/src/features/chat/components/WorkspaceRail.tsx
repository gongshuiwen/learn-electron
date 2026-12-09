import { useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react'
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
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
import { ProjectContextMenu } from './ProjectMenu'

function RailTooltip({
  label,
  detail,
  disabled,
  children,
}: {
  label: string
  detail?: string | undefined
  disabled?: boolean | undefined
  children: ReactElement
}) {
  return (
    <Tooltip disabled={disabled}>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" sideOffset={10} className="workspace-rail-tooltip">
        <span className="workspace-rail-tooltip-label">{label}</span>
        {detail ? <span className="workspace-rail-tooltip-detail">{detail}</span> : null}
      </TooltipContent>
    </Tooltip>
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
  const [contextMenuProjectId, setContextMenuProjectId] = useState<string | null>(null)
  const projectsRef = useRef<HTMLDivElement>(null)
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

  return (
    <div className="workspace-rail" role="navigation" aria-label="空间导航">
      <div className="workspace-rail-brand-slot">
        <RailTooltip label="Ashore">
          <span className="workspace-rail-brand">
            <BrandMark small />
            <span className="sr-only">Ashore</span>
          </span>
        </RailTooltip>
      </div>

      <div className="workspace-rail-group">
        <RailTooltip label={composeTooltipLabel} detail={composeShortcut}>
          <NewConversationButton
            variant="rail"
            projectName={compose.project?.name}
            active={composeActive}
            hasDraft={compose.hasDraft}
            disabled={actionsDisabled}
            title={null}
            onClick={() => onOpenNewDraft(compose.project, { reveal: panelVisible })}
          />
        </RailTooltip>
        {!narrow ? (
          <RailTooltip label={panelVisible ? '收起侧栏' : '展开侧栏'} detail={shortcutLabel('B')}>
            <button
              ref={toggleButtonRef}
              type="button"
              className="workspace-rail-btn workspace-rail-toggle"
              aria-label={panelVisible ? '收起侧栏' : '展开侧栏'}
              aria-expanded={panelVisible}
              aria-controls="app-sidebar-panel"
              onClick={onTogglePanel}
            >
              {panelVisible ? <SidebarPanelCloseIcon /> : <SidebarPanelOpenIcon />}
            </button>
          </RailTooltip>
        ) : null}
      </div>

      <div className="workspace-rail-divider" aria-hidden="true" />

      <div className="workspace-rail-group">
        <RailTooltip label="全部对话" detail={hasProjects ? '跨项目时间流' : undefined}>
          <button
            type="button"
            className="workspace-rail-btn"
            aria-label="全部对话"
            aria-current={!inSettings && activeScope === 'all' ? 'page' : undefined}
            data-run-status={allStatus}
            onClick={() => onSelectScope('all')}
          >
            <SidebarInboxIcon />
            {allStatus ? (
              <span className="workspace-rail-dot" data-status={allStatus} aria-hidden="true" />
            ) : null}
          </button>
        </RailTooltip>

        {hasProjects ? (
          <RailTooltip label="普通对话" detail="不绑定本机目录">
            <button
              type="button"
              className="workspace-rail-btn"
              aria-label="普通对话"
              aria-current={!inSettings && activeScope === 'general' ? 'page' : undefined}
              data-run-status={generalStatus}
              onClick={() => onSelectScope('general')}
            >
              <SidebarMessageIcon />
              {generalStatus ? (
                <span
                  className="workspace-rail-dot"
                  data-status={generalStatus}
                  aria-hidden="true"
                />
              ) : null}
            </button>
          </RailTooltip>
        ) : (
          <RailTooltip label="已置顶对话">
            <button
              type="button"
              className="workspace-rail-btn"
              aria-label="已置顶"
              aria-current={!inSettings && activeScope === 'pinned' ? 'page' : undefined}
              data-run-status={pinnedStatus}
              onClick={() => onSelectScope('pinned')}
            >
              <SidebarPinIcon />
              {pinnedStatus ? (
                <span
                  className="workspace-rail-dot"
                  data-status={pinnedStatus}
                  aria-hidden="true"
                />
              ) : null}
            </button>
          </RailTooltip>
        )}
      </div>

      {hasProjects ? (
        <>
          <div className="workspace-rail-divider" aria-hidden="true" />
          {onAddProject ? (
            <RailTooltip label="添加项目" detail="从本机文件夹添加项目">
              <button
                type="button"
                className="workspace-rail-btn workspace-rail-add-project"
                data-add-project
                aria-label="添加项目"
                disabled={actionsDisabled || pickingProject}
                onClick={onAddProject}
              >
                <SidebarFolderPlusIcon />
              </button>
            </RailTooltip>
          ) : null}
          <div
            ref={projectsRef}
            className="workspace-rail-projects scroll-fade-y"
            data-scrolled-top={projectsScrollEdges.top || undefined}
            data-scrolled-bottom={projectsScrollEdges.bottom || undefined}
            onScroll={(event) => syncProjectsScrollEdges(event.currentTarget)}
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
              const hasMenu = Boolean(onEditProject || onDeleteProject || onOpenNewDraft)
              return (
                <Tooltip key={project.id} disabled={contextMenuProjectId === project.id}>
                  <ProjectContextMenu
                    name={project.name}
                    newConversationDisabled={actionsDisabled}
                    onOpenChange={(open) => setContextMenuProjectId(open ? project.id : null)}
                    onEdit={onEditProject ? () => onEditProject(project) : undefined}
                    onNewConversation={() => onOpenNewDraft(project)}
                    onDelete={onDeleteProject ? () => onDeleteProject(project) : undefined}
                  >
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          className="workspace-rail-btn workspace-rail-project"
                          data-project-rail={project.id}
                          data-project-focus={project.id}
                          aria-label={project.name}
                          aria-current={!inSettings && activeScope === scopeId ? 'page' : undefined}
                          data-run-status={projectStatus}
                          onClick={() => onSelectScope(scopeId)}
                        />
                      }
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
                    </TooltipTrigger>
                  </ProjectContextMenu>
                  {hasMenu ? (
                    <TooltipContent side="right" sideOffset={10} className="workspace-rail-tooltip">
                      <span className="workspace-rail-tooltip-label">{project.name}</span>
                      <span className="workspace-rail-tooltip-detail">{detail}</span>
                    </TooltipContent>
                  ) : null}
                </Tooltip>
              )
            })}
          </div>
        </>
      ) : null}

      <div className="workspace-rail-footer">
        <div className="workspace-rail-divider" aria-hidden="true" />
        <RailTooltip label="搜索对话" detail={shortcutLabel('K')}>
          <span className="workspace-rail-action-slot">{searchAction}</span>
        </RailTooltip>
        <RailTooltip
          label="设置"
          detail={settingsAttention ? '模型或授权待处理' : shortcutLabel(',')}
        >
          <a
            href={settingsHref}
            className="workspace-rail-btn"
            aria-label="设置"
            aria-current={inSettings ? 'page' : undefined}
            data-attention={settingsAttention || undefined}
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
        </RailTooltip>
      </div>
    </div>
  )
}
