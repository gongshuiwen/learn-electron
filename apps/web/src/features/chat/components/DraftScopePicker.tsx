import { useMemo } from 'react'
import { ChevronDown, FolderOpen } from 'lucide-react'
import type { Project } from '@/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarMessageIcon,
} from '@/components'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'

const GENERAL_SCOPE_VALUE = '__general__'

export function DraftScopePicker({
  projects,
  projectBadges,
  selectedProject,
  fallbackName,
  fallbackBadge,
  unsentDraftScopes,
  disabled = false,
  onSelect,
}: {
  projects: readonly Project[]
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  selectedProject?: Project | undefined
  fallbackName?: string | undefined
  fallbackBadge?: ResolvedProjectBadge | undefined
  unsentDraftScopes: ReadonlySet<string>
  disabled?: boolean
  onSelect: (project?: Project) => void
}) {
  const badges = useMemo(
    () => projectBadges ?? computeSmartProjectBadges(projects),
    [projectBadges, projects],
  )
  const activeBadge = selectedProject
    ? (badges.get(selectedProject.id) ?? fallbackBadge)
    : fallbackBadge
  const activeName = selectedProject?.name ?? fallbackName

  return (
    <div className="draft-scope-picker">
      <DropdownMenu disabled={disabled}>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <button
              type="button"
              className="draft-scope-trigger"
              disabled={disabled}
              aria-label="切换新对话归属空间"
              title="首条消息发送前，可切换普通对话或所属项目"
            />
          }
        >
          {activeName ? (
            activeBadge ? (
              <span
                className="project-badge project-badge-xs"
                data-hue={activeBadge.hue}
                aria-hidden="true"
              >
                {activeBadge.abbr}
              </span>
            ) : (
              <FolderOpen className="project-agent-start-folder" aria-hidden="true" />
            )
          ) : (
            <SidebarMessageIcon className="draft-scope-icon" />
          )}
          <span className="draft-scope-name">{activeName ?? '普通对话'}</span>
          <ChevronDown className="draft-scope-chevron" aria-hidden="true" />
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="center"
          sideOffset={6}
          aria-label="选择新对话归属"
          className="min-w-[196px] text-start"
        >
          <DropdownMenuRadioGroup
            value={selectedProject?.id ?? GENERAL_SCOPE_VALUE}
            onValueChange={(value) => {
              if (value === GENERAL_SCOPE_VALUE) {
                onSelect(undefined)
                return
              }
              const next = projects.find((project) => project.id === value)
              if (next) onSelect(next)
            }}
          >
            <DropdownMenuRadioItem value={GENERAL_SCOPE_VALUE}>
              <SidebarMessageIcon className="draft-scope-option-icon" />
              <span className="draft-scope-option-label">普通对话</span>
              {selectedProject && unsentDraftScopes.has('new') ? (
                <span className="draft-scope-option-tag">草稿</span>
              ) : null}
            </DropdownMenuRadioItem>
            <DropdownMenuSeparator />
            <div className="draft-scope-projects thin-scroll">
              {projects.map((project) => {
                const badge = badges.get(project.id)
                const selected = selectedProject?.id === project.id
                const hasDraft = unsentDraftScopes.has(`project:${project.id}`)
                return (
                  <DropdownMenuRadioItem key={project.id} value={project.id}>
                    {badge ? (
                      <span
                        className="project-badge project-badge-xs"
                        data-hue={badge.hue}
                        aria-hidden="true"
                      >
                        {badge.abbr}
                      </span>
                    ) : (
                      <FolderOpen className="draft-scope-option-icon" aria-hidden="true" />
                    )}
                    <span className="draft-scope-option-label" title={project.name}>
                      {project.name}
                    </span>
                    {!selected && hasDraft ? (
                      <span className="draft-scope-option-tag">草稿</span>
                    ) : null}
                  </DropdownMenuRadioItem>
                )
              })}
            </div>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
