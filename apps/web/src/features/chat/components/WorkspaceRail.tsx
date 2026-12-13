import { useMemo, useState, type ReactElement, type ReactNode, type RefObject } from 'react'
import type { Conversation, Project } from '@/api'
import {
  BrandMark,
  Separator,
  SidebarFolderPlusIcon,
  SidebarInboxIcon,
  SidebarMessageIcon,
  SidebarPinIcon,
  SidebarSettingsIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components'
import { cn, newConversationShortcutLabel, shortcutLabel } from '@/lib'
import { platform } from '@/platform'
import {
  aggregateConversationStatuses,
  formatScopeStatusDetail,
  type ConversationStatusSummary,
  type ResolvedConversationStatus,
} from '../state/conversation-activity'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import {
  deriveComposeState,
  deriveSidebarContext,
  projectGroupId,
  type ChatSidebarState,
  type SidebarScope,
} from '../state/use-chat-sidebar'
import { NewConversationButton } from './NewConversationButton'
import { ProjectContextMenu } from './ProjectMenu'
import { railButtonBaseClass } from './rail-styles'

const railNavButtonClass = cn(
  railButtonBaseClass,
  'aria-[current=page]:bg-selected aria-[current=page]:text-foreground aria-[current=page]:not-disabled:hover:bg-selected forced-colors:aria-[current=page]:border-[Highlight]',
)

const emptyStatuses: ReadonlyMap<string, ResolvedConversationStatus> = new Map()

const railDotClass =
  'pointer-events-none absolute -top-0.5 -end-0.5 size-2.5 rounded-full border-2 border-sidebar data-[status=running]:bg-primary-text data-[status=waiting_approval]:bg-warning data-[status=failed]:bg-destructive-text data-[status=unread_done]:bg-success motion-safe:data-[status=running]:animate-status-pulse motion-safe:data-[status=waiting_approval]:animate-status-pulse forced-colors:border-[CanvasText]'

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
  width,
  chat,
  sidebar,
  projectBadges,
  inSettings,
  panelVisible,
  settingsHref,
  settingsAttention = false,
  searchAction,
  onSelectScope,
  onOpenSettings,
  onOpenNewDraft,
  onAddProject,
  addProjectButtonRef,
  onEditProject,
  onDeleteProject,
  pickingProject = false,
}: {
  width: number
  chat: ChatController
  sidebar: ChatSidebarState
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  inSettings: boolean
  panelVisible: boolean
  settingsHref: string
  settingsAttention?: boolean
  searchAction: ReactNode
  onSelectScope: (scope: SidebarScope) => void
  onOpenSettings: () => void
  onOpenNewDraft: (project?: Project, options?: { reveal?: boolean }) => void
  onAddProject?: (() => void) | undefined
  addProjectButtonRef?: RefObject<HTMLButtonElement | null>
  onEditProject?: ((project: Project) => void) | undefined
  onDeleteProject?: ((project: Project) => void) | undefined
  pickingProject?: boolean
}) {
  const [contextMenuProjectId, setContextMenuProjectId] = useState<string | null>(null)
  const { hasProjects, activeScope, activeProject } = deriveSidebarContext(chat, sidebar.scope)
  const statuses = chat.conversationStatuses ?? emptyStatuses
  const badges = useMemo(
    () => projectBadges ?? computeSmartProjectBadges(chat.projects),
    [projectBadges, chat.projects],
  )
  const { projectCounts, projectSummaries, allSummary, generalSummary, pinnedSummary } =
    useMemo(() => {
      const counts = new Map<string, number>()
      const byProject = new Map<string, Conversation[]>()
      const generalList: Conversation[] = []
      const pinnedList: Conversation[] = []
      for (const item of chat.conversations) {
        if (item.pinned) pinnedList.push(item)
        const id = item.agent?.projectId
        if (id) {
          counts.set(id, (counts.get(id) ?? 0) + 1)
          const bucket = byProject.get(id)
          if (bucket) bucket.push(item)
          else byProject.set(id, [item])
        } else {
          generalList.push(item)
        }
      }
      const summaries = new Map<string, ConversationStatusSummary>()
      for (const [projectId, list] of byProject) {
        summaries.set(projectId, aggregateConversationStatuses(list, statuses))
      }
      return {
        projectCounts: counts,
        projectSummaries: summaries,
        allSummary: aggregateConversationStatuses(chat.conversations, statuses),
        generalSummary: aggregateConversationStatuses(generalList, statuses),
        pinnedSummary: aggregateConversationStatuses(pinnedList, statuses),
      }
    }, [chat.conversations, statuses])

  const actionsDisabled = chat.loading || chat.pending
  const compose = deriveComposeState(chat, activeProject, panelVisible)
  const composeActive = !inSettings && compose.active
  const composeShortcut = newConversationShortcutLabel(platform.kind === 'desktop')
  const composeLabel = compose.project ? `在「${compose.project.name}」中新建对话` : '新建对话'
  const composeTooltipLabel =
    compose.hasDraft && !composeActive ? `继续草稿 · ${composeLabel}` : composeLabel
  const allStatus = allSummary.highest
  const generalStatus = generalSummary.highest
  const pinnedStatus = pinnedSummary.highest
  const allDetail =
    formatScopeStatusDetail(allSummary) ?? (hasProjects ? '跨项目时间流' : undefined)
  const generalDetail = formatScopeStatusDetail(generalSummary) ?? '不绑定本机目录'
  const pinnedDetail = formatScopeStatusDetail(pinnedSummary)

  return (
    <div
      data-slot="workspace-rail"
      style={{ width }}
      className="relative z-(--z-header) flex h-full shrink-0 flex-col items-center gap-1.5 pb-2.5"
      role="navigation"
      aria-label="空间导航"
    >
      <div className="flex h-10 w-full shrink-0 items-center justify-center">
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
      </div>

      <div className="mt-1 flex w-full shrink-0 flex-col items-center gap-1.5">
        <RailTooltip label="全部对话" detail={allDetail}>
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
          <RailTooltip label="普通对话" detail={generalDetail}>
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
          <RailTooltip label="已置顶对话" detail={pinnedDetail}>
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
        <div className="mt-1 flex min-h-0 w-full flex-1 flex-col items-center gap-1.5">
          {onAddProject ? (
            <RailTooltip label="添加项目" detail="从本机文件夹添加项目">
              <button
                type="button"
                className={cn(railButtonBaseClass, 'text-muted-foreground')}
                ref={addProjectButtonRef}
                aria-label="添加项目"
                disabled={actionsDisabled || pickingProject}
                onClick={onAddProject}
              >
                <SidebarFolderPlusIcon />
              </button>
            </RailTooltip>
          ) : null}
          <div
            data-slot="workspace-rail-projects"
            className="scroll-fade-y no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto py-1"
          >
            {chat.projects.map((project) => {
              const scopeId = projectGroupId(project.id)
              const badge = badges.get(project.id)!
              const projectSummary = projectSummaries.get(project.id)
              const projectStatus = projectSummary?.highest
              const count = projectCounts.get(project.id) ?? 0
              const statusNote = projectSummary
                ? formatScopeStatusDetail(projectSummary)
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
        </div>
      ) : null}

      <div className="mt-auto flex w-full shrink-0 flex-col items-center gap-1.5">
        <Separator className="my-0.5 w-5 bg-border/80" aria-hidden="true" />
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
