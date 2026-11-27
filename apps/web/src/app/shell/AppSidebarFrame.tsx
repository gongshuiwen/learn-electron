import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { PanelLeftClose, X } from 'lucide-react'
import { BrandWordmark } from '@/components'
import { ResizableSidebar } from './ResizableSidebar'

function SidebarHeader({
  narrow,
  visible,
  closeButtonRef,
  headerAction,
  onClose,
}: {
  narrow: boolean
  visible: boolean
  closeButtonRef: RefObject<HTMLButtonElement | null>
  headerAction: ReactNode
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
      <BrandWordmark />
      <div className="sidebar-header-actions">
        {headerAction}
        <button
          ref={closeButtonRef}
          className="icon-button"
          type="button"
          onClick={onClose}
          aria-label={narrow ? '关闭侧栏' : '收起侧栏'}
          title={narrow ? '关闭侧栏' : '收起侧栏'}
        >
          {narrow ? <X aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </button>
      </div>
    </div>
  )
}

export function AppSidebarFrame({
  narrow,
  visible,
  label,
  drawerLabel,
  railRef,
  closeButtonRef,
  headerAction,
  footer,
  onClose,
  children,
}: {
  narrow: boolean
  visible: boolean
  label: string
  drawerLabel: string
  railRef: RefObject<HTMLElement | null>
  closeButtonRef: RefObject<HTMLButtonElement | null>
  headerAction: ReactNode
  footer: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const content = (
    <aside ref={railRef} id="app-sidebar" className="sidebar" aria-label={label}>
      <SidebarHeader
        narrow={narrow}
        visible={visible}
        closeButtonRef={closeButtonRef}
        headerAction={headerAction}
        onClose={onClose}
      />
      {children}
      <div className="sidebar-footer">{footer}</div>
    </aside>
  )

  return narrow ? (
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
      {content}
    </dialog>
  ) : (
    <ResizableSidebar visible={visible}>{content}</ResizableSidebar>
  )
}
