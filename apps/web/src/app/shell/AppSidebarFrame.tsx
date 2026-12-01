import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { SidebarPanelCloseIcon } from '@/components'
import { shortcutLabel } from '@/lib'
import { ResizableSidebar } from './ResizableSidebar'

function SidebarPanelHeader({
  narrow,
  visible,
  hideCloseButton,
  closeButtonRef,
  title,
  headerAction,
  onClose,
}: {
  narrow: boolean
  visible: boolean
  hideCloseButton: boolean
  closeButtonRef: RefObject<HTMLButtonElement | null>
  title: ReactNode
  headerAction?: ReactNode
  onClose: () => void
}) {
  const headerRef = useRef<HTMLDivElement>(null)

  // Open the modal dialog before sibling sidebar content effects restore scroll or focus.
  useLayoutEffect(() => {
    const modal = headerRef.current?.closest('dialog')
    if (narrow && visible && modal && !modal.open) modal.showModal()
    if (!visible && modal?.open) modal.close()
  }, [narrow, visible])

  return (
    <div ref={headerRef} className="sidebar-header">
      <div className="sidebar-header-title">{title}</div>
      <div className="sidebar-header-actions">
        {headerAction}
        {!hideCloseButton ? (
          <button
            ref={closeButtonRef}
            className="icon-button"
            type="button"
            onClick={onClose}
            aria-label="收起侧栏"
            title={`收起侧栏 (${shortcutLabel('B')})`}
          >
            <SidebarPanelCloseIcon />
          </button>
        ) : null}
      </div>
    </div>
  )
}

export function AppSidebarFrame({
  narrow,
  visible,
  insetTopBar = false,
  label,
  drawerLabel,
  panelTitle,
  panelHeaderAction,
  rail,
  railRef,
  closeButtonRef,
  panelFooter,
  onClose,
  children,
}: {
  narrow: boolean
  visible: boolean
  insetTopBar?: boolean
  label: string
  drawerLabel: string
  panelTitle: ReactNode
  panelHeaderAction?: ReactNode
  rail: ReactNode
  railRef: RefObject<HTMLElement | null>
  closeButtonRef: RefObject<HTMLButtonElement | null>
  panelFooter?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const panel = (
    <div id="app-sidebar-panel" className="sidebar">
      <SidebarPanelHeader
        narrow={narrow}
        visible={visible}
        hideCloseButton={!narrow && insetTopBar}
        closeButtonRef={closeButtonRef}
        title={panelTitle}
        headerAction={panelHeaderAction}
        onClose={onClose}
      />
      {children}
      {panelFooter ? <div className="sidebar-footer">{panelFooter}</div> : null}
    </div>
  )

  if (narrow) {
    return (
      <dialog
        className="sidebar-drawer"
        aria-label={drawerLabel}
        inert={!visible}
        onCancel={(event) => {
          event.preventDefault()
          onClose()
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        <aside ref={railRef} id="app-sidebar" className="sidebar-shell" aria-label={label}>
          {rail}
          {panel}
        </aside>
      </dialog>
    )
  }

  return (
    <aside ref={railRef} id="app-sidebar" className="sidebar-shell" aria-label={label}>
      {rail}
      <ResizableSidebar visible={visible}>{panel}</ResizableSidebar>
    </aside>
  )
}
