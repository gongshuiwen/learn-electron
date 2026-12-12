import type { ReactNode, RefObject } from 'react'
import { Button, Sheet, SheetContent, SidebarPanelCloseIcon } from '@/components'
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
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-(--sidebar-tool-size) rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground active:bg-foreground/13"
              onClick={onClose}
              aria-label="收起侧栏"
              title="收起侧栏"
            >
              <SidebarPanelCloseIcon />
            </Button>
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
  initialFocus,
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
  initialFocus: RefObject<HTMLElement | null> | undefined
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
    </div>
  )

  const sidebar = (
    <aside id="app-sidebar" className="sidebar-shell" aria-label={label}>
      {rail}
      {narrow ? (
        panel
      ) : (
        <ResizableSidebar visible={visible} size={size}>
          {panel}
        </ResizableSidebar>
      )}
    </aside>
  )

  if (!narrow) return sidebar
  return (
    <Sheet
      open={visible}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent
        side="left"
        className="sidebar-drawer"
        aria-label={drawerLabel}
        initialFocus={initialFocus}
      >
        {sidebar}
      </SheetContent>
    </Sheet>
  )
}
