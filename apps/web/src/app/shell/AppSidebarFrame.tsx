import type { ReactNode, RefObject } from 'react'
import { Sheet, SheetContent, SidebarPanelCloseIcon } from '@/components'
import { ResizableSidebar } from './ResizableSidebar'

function SidebarPanelHeader({
  narrow,
  title,
  headerAction,
  onClose,
}: {
  narrow: boolean
  title: ReactNode
  headerAction?: ReactNode
  onClose: () => void
}) {
  return (
    <div className="sidebar-header">
      <div className="sidebar-header-title">{title}</div>
      {headerAction || narrow ? (
        <div className="sidebar-header-actions">
          {headerAction}
          {narrow ? (
            <button
              className="icon-button"
              type="button"
              onClick={onClose}
              aria-label="收起侧栏"
              title="收起侧栏"
            >
              <SidebarPanelCloseIcon />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function AppSidebarFrame({
  narrow,
  visible,
  label,
  drawerLabel,
  panelTitle,
  panelHeaderAction,
  rail,
  railRef,
  panelFooter,
  onClose,
  children,
}: {
  narrow: boolean
  visible: boolean
  label: string
  drawerLabel: string
  panelTitle: ReactNode
  panelHeaderAction?: ReactNode
  rail: ReactNode
  railRef: RefObject<HTMLElement | null>
  panelFooter?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const panel = (
    <div id="app-sidebar-panel" className="sidebar">
      <SidebarPanelHeader
        narrow={narrow}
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
      <Sheet
        open={visible}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
      >
        <SheetContent side="left" className="sidebar-drawer" aria-label={drawerLabel}>
          <aside ref={railRef} id="app-sidebar" className="sidebar-shell" aria-label={label}>
            {rail}
            {panel}
          </aside>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <aside ref={railRef} id="app-sidebar" className="sidebar-shell" aria-label={label}>
      {rail}
      <ResizableSidebar visible={visible}>{panel}</ResizableSidebar>
    </aside>
  )
}
