import type { ReactNode, RefObject } from 'react'
import { iconButtonVariants, Sheet, SheetContent, SidebarPanelCloseIcon } from '@/components'
import { ResizableSidebar } from './ResizableSidebar'
import type { SidebarSize } from './use-workbench-layout'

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
    <div className="sidebar-header relative z-(--z-header) flex h-10 shrink-0 items-center justify-between gap-1.5 border-b border-foreground/10 ps-[calc(var(--sidebar-edge-inset)+var(--sidebar-row-inset))] pe-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-[7px]">{title}</div>
      {headerAction || narrow ? (
        <div className="flex shrink-0 items-center gap-0.5">
          {headerAction}
          {narrow ? (
            <button
              className={iconButtonVariants({ variant: 'sidebar', size: 'sidebar' })}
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
  size,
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
  size: SidebarSize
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
      {panelFooter ? (
        <div className="mt-auto shrink-0 border-t border-foreground/[11.5%] px-(--sidebar-edge-inset) pt-2 pb-2.5">
          {panelFooter}
        </div>
      ) : null}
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
      <ResizableSidebar visible={visible} size={size}>
        {panel}
      </ResizableSidebar>
    </aside>
  )
}
