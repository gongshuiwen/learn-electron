import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { SidebarComposeIcon, SidebarMoreIcon, useDismissableLayer } from '@/components'

export function ProjectMenu({
  portalHost,
  name,
  anchorRef,
  placement = 'right',
  newConversationDisabled = false,
  onEdit,
  onNewConversation,
  onDelete,
  onClose,
}: {
  portalHost: HTMLElement
  name: string
  anchorRef: RefObject<HTMLElement | null>
  placement?: 'right' | 'bottom'
  newConversationDisabled?: boolean
  onEdit?: (() => void) | undefined
  onNewConversation?: (() => void) | undefined
  onDelete?: (() => void) | undefined
  onClose: (restoreFocus?: boolean) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const panel = panelRef.current
    const anchor = anchorRef.current
    if (!panel || !anchor) return

    function updatePosition(panel: HTMLDivElement, anchor: HTMLElement) {
      const rect = anchor.getBoundingClientRect()
      const left = placement === 'right' ? rect.right + 6 : rect.right - panel.offsetWidth
      const top = placement === 'right' ? rect.top : rect.bottom + 6
      panel.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, left)))}px`
      panel.style.top = `${Math.round(Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, top)))}px`
    }

    const position = () => updatePosition(panel, anchor)
    position()
    panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [anchorRef, placement])

  const { onBlur } = useDismissableLayer({
    open: true,
    refs: [panelRef, anchorRef],
    onDismiss: (reason) => onClose(reason === 'escape'),
  })

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`项目菜单「${name}」`}
      className="details-menu-panel project-menu"
      onBlur={onBlur}
    >
      {onEdit ? (
        <button
          type="button"
          className="project-menu-action"
          onClick={() => {
            onClose(true)
            onEdit()
          }}
        >
          <Pencil aria-hidden="true" />
          编辑项目
        </button>
      ) : null}
      {onNewConversation ? (
        <button
          type="button"
          className="project-menu-action"
          disabled={newConversationDisabled}
          onClick={() => {
            onClose(false)
            onNewConversation()
          }}
        >
          <SidebarComposeIcon />
          新建项目对话
        </button>
      ) : null}
      {onDelete ? (
        <>
          {onEdit || onNewConversation ? <hr className="menu-separator" /> : null}
          <button
            type="button"
            className="project-menu-action danger-action"
            onClick={() => {
              onClose(true)
              onDelete()
            }}
          >
            <Trash2 aria-hidden="true" />
            移除项目
          </button>
        </>
      ) : null}
    </div>,
    portalHost,
  )
}

export function ProjectMenuButton({
  name,
  newConversationDisabled = false,
  onEdit,
  onNewConversation,
  onDelete,
}: {
  name: string
  newConversationDisabled?: boolean
  onEdit?: (() => void) | undefined
  onNewConversation?: (() => void) | undefined
  onDelete?: (() => void) | undefined
}) {
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  if (!onEdit && !onNewConversation && !onDelete) return null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="icon-button"
        aria-label={`项目菜单「${name}」`}
        title="项目菜单"
        aria-expanded={Boolean(portalHost)}
        aria-haspopup="dialog"
        onClick={(event) =>
          setPortalHost(
            portalHost ? null : (event.currentTarget.closest('dialog') ?? document.body),
          )
        }
      >
        <SidebarMoreIcon />
      </button>
      {portalHost ? (
        <ProjectMenu
          portalHost={portalHost}
          name={name}
          anchorRef={triggerRef}
          placement="bottom"
          newConversationDisabled={newConversationDisabled}
          onEdit={onEdit}
          onNewConversation={onNewConversation}
          onDelete={onDelete}
          onClose={(restoreFocus) => {
            setPortalHost(null)
            if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
          }}
        />
      ) : null}
    </>
  )
}
