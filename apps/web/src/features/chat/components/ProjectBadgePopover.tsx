import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Project } from '@/api'
import {
  SidebarMoreIcon,
  SidebarPlusIcon,
  SidebarResetIcon,
  useDismissableLayer,
} from '@/components'
import {
  projectBadgeHueLabels,
  projectBadgeHues,
  type ProjectBadgeHue,
  type ResolvedProjectBadge,
} from '../state/project-badges'

export function ProjectBadgePopover({
  open,
  portalHost,
  project,
  badge,
  customAbbr,
  anchorRef,
  placement = 'right',
  disabled,
  onChangeAbbr,
  onChangeHue,
  onReset,
  onNewConversation,
  onClose,
}: {
  open: boolean
  portalHost: HTMLElement | null
  project: Project
  badge: ResolvedProjectBadge
  customAbbr: string
  anchorRef: RefObject<HTMLElement | null>
  placement?: 'right' | 'bottom'
  disabled: boolean
  onChangeAbbr: (abbr: string) => void
  onChangeHue: (hue: ProjectBadgeHue) => void
  onReset: () => void
  onNewConversation: () => void
  onClose: (restoreFocus?: boolean) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()

  useLayoutEffect(() => {
    if (!open) return
    const panel = panelRef.current
    const anchor = anchorRef.current
    if (!panel || !anchor) return

    const updatePosition = () => {
      const gap = 6
      const margin = 8
      const rect = anchor.getBoundingClientRect()
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      let left: number
      let top: number
      if (placement === 'right') {
        left = Math.min(window.innerWidth - width - margin, rect.right + gap)
        top = Math.max(margin, Math.min(window.innerHeight - height - margin, rect.top))
      } else {
        left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
        top = Math.max(margin, Math.min(window.innerHeight - height - margin, rect.bottom + gap))
      }
      panel.style.left = `${Math.round(left)}px`
      panel.style.top = `${Math.round(top)}px`
      panel.dataset.side = placement === 'bottom' ? 'bottom' : 'right'
    }

    updatePosition()
    inputRef.current?.focus({ preventScroll: true })
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [open, anchorRef, placement])

  const { onBlur } = useDismissableLayer({
    open,
    refs: [panelRef, anchorRef],
    onDismiss: (reason) => onClose(reason === 'escape'),
  })

  if (!open || !portalHost) return null

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`自定义项目「${project.name}」`}
      className="details-menu-panel project-badge-popover"
      onBlur={onBlur}
    >
      <div className="project-badge-popover-head">
        <span className="project-badge-popover-name" title={project.name}>
          {project.name}
        </span>
        <span className="project-badge" data-hue={badge.hue} aria-hidden="true">
          {badge.abbr}
        </span>
      </div>
      <div className="project-badge-field">
        <label htmlFor={inputId}>项目短名（1–2 字符）</label>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          maxLength={2}
          value={customAbbr}
          placeholder={badge.abbr}
          onChange={(event) => onChangeAbbr(event.currentTarget.value)}
        />
      </div>
      <div className="project-badge-field">
        <span className="project-badge-field-label">项目色标</span>
        <div className="project-badge-hues" role="radiogroup" aria-label="项目色标">
          {projectBadgeHues.map((hue) => (
            <button
              key={hue}
              type="button"
              role="radio"
              aria-checked={badge.hue === hue}
              aria-label={projectBadgeHueLabels[hue]}
              title={projectBadgeHueLabels[hue]}
              className="project-badge-hue-option"
              data-hue={hue}
              onClick={() => onChangeHue(hue)}
            >
              {badge.abbr}
            </button>
          ))}
        </div>
      </div>
      <hr className="menu-separator" />
      <div className="project-badge-actions">
        <button
          type="button"
          className="project-badge-action"
          disabled={disabled}
          onClick={() => {
            onClose(false)
            onNewConversation()
          }}
        >
          <SidebarPlusIcon />
          <span>新建项目对话</span>
        </button>
        {badge.customized ? (
          <button type="button" className="project-badge-action" onClick={onReset}>
            <SidebarResetIcon />
            <span>恢复默认标识</span>
          </button>
        ) : null}
      </div>
    </div>,
    portalHost,
  )
}

export function ProjectBadgeMenuButton({
  project,
  badge,
  customAbbr,
  disabled,
  onChangeAbbr,
  onChangeHue,
  onReset,
  onNewConversation,
}: {
  project: Project
  badge: ResolvedProjectBadge
  customAbbr: string
  disabled: boolean
  onChangeAbbr: (abbr: string) => void
  onChangeHue: (hue: ProjectBadgeHue) => void
  onReset: () => void
  onNewConversation: () => void
}) {
  const [open, setOpen] = useState(false)
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="icon-button"
        aria-label={`自定义项目「${project.name}」`}
        title="自定义短名与色标"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(event) => {
          if (open) {
            setOpen(false)
            setPortalHost(null)
          } else {
            setPortalHost(event.currentTarget.closest('dialog') ?? document.body)
            setOpen(true)
          }
        }}
      >
        <SidebarMoreIcon />
      </button>
      <ProjectBadgePopover
        open={open}
        portalHost={portalHost}
        project={project}
        badge={badge}
        customAbbr={customAbbr}
        anchorRef={triggerRef}
        placement="bottom"
        disabled={disabled}
        onChangeAbbr={onChangeAbbr}
        onChangeHue={onChangeHue}
        onReset={onReset}
        onNewConversation={onNewConversation}
        onClose={(restoreFocus) => {
          setOpen(false)
          setPortalHost(null)
          if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
        }}
      />
    </>
  )
}
