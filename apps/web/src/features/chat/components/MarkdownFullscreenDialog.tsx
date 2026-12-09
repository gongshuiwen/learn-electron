import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components'

/** Markdown 全屏查看弹窗（供宽表格与 Mermaid 图表共用，自动避让桌面窗口栏） */
export function MarkdownFullscreenDialog({
  title,
  actions,
  onClose,
  children,
}: {
  title: string
  actions?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const closeRef = useRef<HTMLButtonElement>(null)

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent variant="fullscreen" initialFocus={closeRef}>
        <div className="markdown-fullscreen-surface">
          <header className="markdown-fullscreen-header">
            <DialogTitle render={<h1 />} className="markdown-fullscreen-title">
              {title}
            </DialogTitle>
            <div className="markdown-fullscreen-actions">
              {actions}
              <button
                ref={closeRef}
                type="button"
                className="icon-button"
                aria-label="退出全屏"
                title="退出全屏"
                onClick={onClose}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          </header>
          <div className="markdown-fullscreen-body thin-scroll">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
