import { useLayoutEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'

export function DiscardChangesDialog({ onResolve }: { onResolve: (discard: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="connection-dialog conversation-dialog"
      aria-labelledby="discard-settings-title"
      onCancel={(event) => {
        event.preventDefault()
        onResolve(false)
      }}
    >
      <h2 id="discard-settings-title" className="text-base font-semibold">
        放弃未保存的更改？
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">离开后将恢复为上次保存的内容。</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="outline" autoFocus onClick={() => onResolve(false)}>
          继续编辑
        </Button>
        <Button onClick={() => onResolve(true)}>放弃更改</Button>
      </div>
    </dialog>
  )
}
