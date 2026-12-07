import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, FolderOpen } from 'lucide-react'
import type { Project } from '@/api'
import { SidebarMessageIcon, useDismissableLayer } from '@/components'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'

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
  const [open, setOpen] = useState(false)
  const [focusEdge, setFocusEdge] = useState<'first' | 'last'>('first')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const badges = useMemo(
    () => projectBadges ?? computeSmartProjectBadges(projects),
    [projectBadges, projects],
  )
  const activeBadge = selectedProject
    ? (badges.get(selectedProject.id) ?? fallbackBadge)
    : fallbackBadge
  const activeName = selectedProject?.name ?? fallbackName

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const { onBlur } = useDismissableLayer({
    open,
    refs: [menuRef, triggerRef],
    onDismiss: (reason) => closeMenu(reason === 'escape'),
  })

  useLayoutEffect(() => {
    if (!open) return
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      'button[role="menuitemradio"]:not(:disabled)',
    )
    if (!items?.length) return
    const target = focusEdge === 'last' ? items[items.length - 1] : items[0]
    target?.focus({ preventScroll: true })
  }, [open, focusEdge])

  function openMenu(edge: 'first' | 'last' = 'first') {
    if (disabled) return
    setFocusEdge(edge)
    setOpen(true)
  }

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') {
      closeMenu(false)
      return
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitemradio"]:not(:disabled)',
      ) ?? [],
    )
    if (!items.length) return
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(index + 1 + items.length) % items.length]?.focus({ preventScroll: true })
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(index - 1 + items.length) % items.length]?.focus({ preventScroll: true })
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus({ preventScroll: true })
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus({ preventScroll: true })
    }
  }

  return (
    <div className="draft-scope-picker">
      <button
        ref={triggerRef}
        type="button"
        className="draft-scope-trigger"
        disabled={disabled}
        aria-label="切换新对话归属空间"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title="首条消息发送前，可切换普通对话或所属项目"
        onClick={() => {
          if (open) closeMenu(false)
          else openMenu('first')
        }}
        onKeyDown={(event) => {
          if (open) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
          }
        }}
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
      </button>

      {open ? (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label="选择新对话归属"
          className="details-menu-panel draft-scope-menu"
          data-side="bottom"
          onBlur={onBlur}
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!selectedProject}
            className="draft-scope-option"
            onClick={() => {
              closeMenu(false)
              onSelect(undefined)
            }}
          >
            <SidebarMessageIcon className="draft-scope-option-icon" />
            <span className="draft-scope-option-label">普通对话</span>
            {selectedProject && unsentDraftScopes.has('new') ? (
              <span className="draft-scope-option-tag">草稿</span>
            ) : null}
            {!selectedProject ? <Check className="draft-scope-check" aria-hidden="true" /> : null}
          </button>
          <hr className="menu-separator" />
          <div className="draft-scope-projects thin-scroll">
            {projects.map((project) => {
              const badge = badges.get(project.id)
              const selected = selectedProject?.id === project.id
              const hasDraft = unsentDraftScopes.has(`project:${project.id}`)
              return (
                <button
                  key={project.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className="draft-scope-option"
                  onClick={() => {
                    closeMenu(false)
                    onSelect(project)
                  }}
                >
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
                  {selected ? <Check className="draft-scope-check" aria-hidden="true" /> : null}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
