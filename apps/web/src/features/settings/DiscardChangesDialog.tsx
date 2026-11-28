import { Button, ModalDialog } from '@/components'

export function DiscardChangesDialog({ onResolve }: { onResolve: (discard: boolean) => void }) {
  return (
    <ModalDialog labelledBy="discard-settings-title" onClose={() => onResolve(false)}>
      <h2 id="discard-settings-title" className="dialog-title">
        放弃未保存的更改？
      </h2>
      <p className="dialog-description">当前配置还没有保存，离开后将恢复为上次保存的内容。</p>
      <div className="dialog-actions">
        <Button variant="outline" autoFocus onClick={() => onResolve(false)}>
          取消
        </Button>
        <Button onClick={() => onResolve(true)}>放弃更改</Button>
      </div>
    </ModalDialog>
  )
}
