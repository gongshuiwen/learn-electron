import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '../../ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../../ui/dialog'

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
      <DialogContent
        className="flex w-[min(1080px,calc(100vw-32px))] flex-col overflow-hidden p-0"
        initialFocus={closeRef}
      >
        <div className="flex max-h-[inherit] min-h-0 flex-1 flex-col">
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar px-4 py-2.5">
            <DialogTitle
              render={<h1 />}
              className="min-w-0 flex-1 truncate text-base font-semibold text-foreground"
            >
              {title}
            </DialogTitle>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              <DialogClose
                ref={closeRef}
                render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" />}
                aria-label="退出全屏"
                title="退出全屏"
              >
                <X aria-hidden="true" />
              </DialogClose>
            </div>
          </header>
          <div className="markdown-fullscreen-body thin-scroll min-h-0 flex-1 overflow-auto p-4">
            {children}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
