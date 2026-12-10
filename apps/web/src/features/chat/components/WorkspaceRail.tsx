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
import { cn, newConversationShortcutLabel, shortcutLabel } from '@/lib'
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
import { railButtonBaseClass } from './rail-styles'

const railDividerClass = 'my-0.5 h-px w-5 shrink-0 bg-foreground/12'

const railNavButtonClass = cn(
  railButtonBaseClass,
  'aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm forced-colors:aria-[current=page]:border-[Highlight]',
)

const railDotClass =
  'pointer-events-none absolute -top-0.5 -end-0.5 size-2.5 rounded-full border-2 border-sidebar group-aria-[current=page]:border-card data-[status=running]:bg-primary-text data-[status=waiting_approval]:bg-warning motion-safe:data-[status=running]:animate-[status-dot-pulse_1.8s_ease-in-out_infinite] motion-safe:data-[status=waiting_approval]:animate-[status-dot-pulse_1.5s_ease-in-out_infinite]'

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
      <TooltipContent side="right" sideOffset={10} data-slot="workspace-rail-tooltip">
        <span
          data-slot="workspace-rail-tooltip-label"
          className="truncate leading-4 font-medium text-foreground"
        >
          {label}
        </span>
        {detail ? (
          <span className="truncate text-xs leading-4 text-muted-foreground">{detail}</span>
        ) : null}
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
    <div
      data-slot="workspace-rail"
      className="relative z-(--z-header) flex h-full w-[52px] shrink-0 flex-col items-center gap-1.5 border-e border-foreground/[11.5%] bg-sidebar/80 pb-2.5"
      role="navigation"
      aria-label="空间导航"
    >
      <div className="flex h-(--header-height) w-full shrink-0 items-center justify-center">
        <RailTooltip label="Ashore">
          <span
            data-slot="workspace-rail-brand"
            className="inline-grid size-9 place-items-center rounded-lg select-none"
          >
            <BrandMark small className="size-[23px] text-primary-text" />
            <span className="sr-only">Ashore</span>
          </span>
        </RailTooltip>
      </div>

      <div className="flex w-full shrink-0 flex-col items-center gap-1.5">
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
              className={railButtonBaseClass}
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

      <div className={railDividerClass} aria-hidden="true" />

      <div className="flex w-full shrink-0 flex-col items-center gap-1.5">
        <RailTooltip label="全部对话" detail={hasProjects ? '跨项目时间流' : undefined}>
          <button
            type="button"
            className={railNavButtonClass}
            aria-label="全部对话"
            aria-current={!inSettings && activeScope === 'all' ? 'page' : undefined}
            data-run-status={allStatus}
            onClick={() => onSelectScope('all')}
          >
            <SidebarInboxIcon />
            {allStatus ? (
              <span className={railDotClass} data-status={allStatus} aria-hidden="true" />
            ) : null}
          </button>
        </RailTooltip>

        {hasProjects ? (
          <RailTooltip label="普通对话" detail="不绑定本机目录">
            <button
              type="button"
              className={railNavButtonClass}
              aria-label="普通对话"
              aria-current={!inSettings && activeScope === 'general' ? 'page' : undefined}
              data-run-status={generalStatus}
              onClick={() => onSelectScope('general')}
            >
              <SidebarMessageIcon />
              {generalStatus ? (
                <span className={railDotClass} data-status={generalStatus} aria-hidden="true" />
              ) : null}
            </button>
          </RailTooltip>
        ) : (
          <RailTooltip label="已置顶对话">
            <button
              type="button"
              className={railNavButtonClass}
              aria-label="已置顶"
              aria-current={!inSettings && activeScope === 'pinned' ? 'page' : undefined}
              data-run-status={pinnedStatus}
              onClick={() => onSelectScope('pinned')}
            >
              <SidebarPinIcon />
              {pinnedStatus ? (
                <span className={railDotClass} data-status={pinnedStatus} aria-hidden="true" />
              ) : null}
            </button>
          </RailTooltip>
        )}
      </div>

      {hasProjects ? (
        <>
          <div className={railDividerClass} aria-hidden="true" />
          {onAddProject ? (
            <RailTooltip label="添加项目" detail="从本机文件夹添加项目">
              <button
                type="button"
                className={cn(
                  railButtonBaseClass,
                  'border-dashed border-foreground/14 text-muted-foreground not-disabled:hover:border-solid not-disabled:hover:border-foreground/20',
                )}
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
            data-slot="workspace-rail-projects"
            className="scroll-fade-y no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto py-1"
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
                          className={railNavButtonClass}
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
                          className={railDotClass}
                          data-status={projectStatus}
                          aria-hidden="true"
                        />
                      ) : null}
                    </TooltipTrigger>
                  </ProjectContextMenu>
                  {hasMenu ? (
                    <TooltipContent side="right" sideOffset={10} data-slot="workspace-rail-tooltip">
                      <span
                        data-slot="workspace-rail-tooltip-label"
                        className="truncate leading-4 font-medium text-foreground"
                      >
                        {project.name}
                      </span>
                      <span className="truncate text-xs leading-4 text-muted-foreground">
                        {detail}
                      </span>
                    </TooltipContent>
                  ) : null}
                </Tooltip>
              )
            })}
          </div>
        </>
      ) : null}

      <div className="mt-auto flex w-full shrink-0 flex-col items-center gap-1.5">
        <div className={railDividerClass} aria-hidden="true" />
        <RailTooltip label="搜索对话" detail={shortcutLabel('K')}>
          <span className="inline-flex shrink-0">{searchAction}</span>
        </RailTooltip>
        <RailTooltip
          label="设置"
          detail={settingsAttention ? '模型或授权待处理' : shortcutLabel(',')}
        >
          <a
            href={settingsHref}
            className={railNavButtonClass}
            aria-label="设置"
            aria-current={inSettings ? 'page' : undefined}
            data-attention={settingsAttention || undefined}
            onClick={onOpenSettings}
          >
            <SidebarSettingsIcon />
            {settingsAttention ? (
              <span className={railDotClass} data-status="waiting_approval" aria-hidden="true" />
            ) : null}
          </a>
        </RailTooltip>
      </div>
    </div>
  )
}
