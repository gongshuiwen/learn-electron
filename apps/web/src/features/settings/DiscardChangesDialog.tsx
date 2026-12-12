import { useRef } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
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
          <AlertDialogCancel ref={cancelRef}>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => onResolve(true)}>
            放弃更改
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
