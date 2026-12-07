import { useId, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { ModalDialog } from '@/components'

/** 复用原生 ModalDialog 的 Markdown 全屏查看弹窗（供宽表格与 Mermaid 图表共用） */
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
  const titleId = useId()
  return (
    <ModalDialog labelledBy={titleId} variant="fullscreen" lightDismiss onClose={onClose}>
      <div className="markdown-fullscreen-surface">
        <header className="markdown-fullscreen-header">
          <h1 id={titleId} className="markdown-fullscreen-title">
            {title}
          </h1>
          <div className="markdown-fullscreen-actions">
            {actions}
            <button
              type="button"
              className="icon-button"
              aria-label="退出全屏"
              title="退出全屏"
              autoFocus
              onClick={onClose}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="markdown-fullscreen-body thin-scroll">{children}</div>
      </div>
    </ModalDialog>
  )
}
