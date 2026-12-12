import { useLayoutEffect, useRef, useState } from 'react'
import { httpConstraints } from '@/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
} from '@/components'

export type ConversationDialogAction = {
  kind: 'rename' | 'delete'
  id: string
  title: string
}

export function ConversationActionDialog({
  action,
  pending,
  error,
  onRename,
  onDelete,
  onClose,
}: {
  action: ConversationDialogAction
  pending: boolean
  error: string | null
  onRename: (title: string, id: string) => Promise<boolean>
  onDelete: (id: string) => Promise<boolean>
  onClose: () => void
}) {
  const [newTitle, setNewTitle] = useState(action.title)
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (action.kind === 'rename') {
      inputRef.current?.select()
    }
  }, [action.kind, action.id])

  if (action.kind === 'delete') {
    return (
      <AlertDialog
        key={`${action.kind}:${action.id}`}
        open
        onOpenChange={(next, details) => {
          if (next) return
          if (pending) {
            details.cancel()
            return
          }
          onClose()
        }}
      >
        <AlertDialogContent initialFocus={cancelRef}>
          <form
            className="grid gap-4 text-sm"
            onSubmit={(event) => {
              event.preventDefault()
              void onDelete(action.id).then((ok) => {
                if (ok) onClose()
              })
            }}
          >
            <AlertDialogTitle>删除对话</AlertDialogTitle>
            <AlertDialogDescription>删除「{action.title}」及其消息？</AlertDialogDescription>
            {error ? (
              <p role="alert" className="text-sm text-destructive-text">
                {error}
              </p>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel ref={cancelRef} disabled={pending}>
                取消
              </AlertDialogCancel>
              <AlertDialogAction type="submit" variant="destructive" disabled={pending}>
                删除对话
              </AlertDialogAction>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    )
  }

  return (
    <Dialog
      key={`${action.kind}:${action.id}`}
      open
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (next) return
        if (pending) {
          details.cancel()
          return
        }
        onClose()
      }}
    >
      <DialogContent className="w-[min(440px,calc(100vw-32px))] p-6" initialFocus={inputRef}>
        <form
          className="grid gap-4 text-sm"
          onSubmit={(event) => {
            event.preventDefault()
            void onRename(newTitle, action.id).then((ok) => {
              if (ok) onClose()
            })
          }}
        >
          <DialogTitle>重命名对话</DialogTitle>
          <Field className="mt-5" data-invalid={Boolean(error) || undefined}>
            <FieldLabel htmlFor={`rename-${action.id}`} className="sr-only">
              对话标题
            </FieldLabel>
            <Input
              ref={inputRef}
              id={`rename-${action.id}`}
              className="h-[38px]"
              aria-invalid={Boolean(error)}
              value={newTitle}
              onChange={(event) => setNewTitle(event.currentTarget.value)}
              maxLength={
                httpConstraints.UpdateConversationRequest.title['x-trimmed-utf16-maxLength']
              }
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={pending || !newTitle.trim()}>
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
