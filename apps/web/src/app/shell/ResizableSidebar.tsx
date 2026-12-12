import type { CSSProperties, ReactNode } from 'react'
import type { SidebarSize } from './use-workbench-layout'

export function ResizableSidebar({
  visible,
  size,
  children,
}: {
  visible: boolean
  size: SidebarSize
  children: ReactNode
}) {
  return (
    <div
      className="desktop-sidebar-frame"
      data-collapsed={!visible || undefined}
      data-resizing={size.resizing}
      aria-hidden={!visible || undefined}
      inert={!visible}
      style={{ '--panel-width': `${size.value}px` } as CSSProperties}
    >
      <div className="desktop-sidebar-clip">{children}</div>
      <div
        className="sidebar-resize"
        role="separator"
        aria-label="侧栏宽度"
        aria-controls="app-sidebar-panel"
        aria-orientation="vertical"
        aria-valuetext={`${size.value} 像素`}
        title="拖动调节宽度，双击恢复默认"
        {...size.handleProps}
      />
    </div>
  )
}
