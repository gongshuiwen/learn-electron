import { useRef } from 'react'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
} from '@/components'

export function DiscardChangesDialog({ onResolve }: { onResolve: (discard: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next) onResolve(false)
      }}
    >
      <AlertDialogContent initialFocus={cancelRef}>
        <AlertDialogTitle>放弃未保存的更改？</AlertDialogTitle>
        <AlertDialogDescription>
          当前配置还没有保存，离开后将恢复为上次保存的内容。
        </AlertDialogDescription>
        <AlertDialogFooter>
          <Button ref={cancelRef} variant="outline" onClick={() => onResolve(false)}>
            取消
          </Button>
          <Button onClick={() => onResolve(true)}>放弃更改</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
