import { useRef, useState } from 'react'
import type { Project } from '@/api'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  BusyLabel,
  Button,
} from '@/components'
import { projectErrorMessage } from '../state/project-queries'

export function DeleteProjectDialog({
  project,
  conversationCount,
  onConfirm,
  onClose,
}: {
  project: Project
  conversationCount: number
  onConfirm: (projectId: string) => Promise<void>
  onClose: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDelete() {
    if (deleting) return
    setDeleting(true)
    setError(null)
    try {
      await onConfirm(project.id)
    } catch (err) {
      setError(projectErrorMessage(err))
      setDeleting(false)
    }
  }

  return (
    <AlertDialog
      key={project.id}
      open
      onOpenChange={(next, details) => {
        if (next) return
        if (deleting) {
          details.cancel()
          return
        }
        onClose()
      }}
    >
      <AlertDialogContent initialFocus={cancelRef}>
        <AlertDialogTitle>移除项目「{project.name}」？</AlertDialogTitle>
        <AlertDialogDescription>
          {conversationCount > 0 ? (
            <>
              将从 Ashore 移除该项目，并永久删除其下{' '}
              <span className="tabular-nums">{conversationCount}</span>{' '}
              条对话记录及模型上下文。本机目录中的文件不会被删除。
            </>
          ) : (
            '将从 Ashore 移除该项目配置。本机目录中的文件不会被删除。'
          )}
        </AlertDialogDescription>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-destructive-text">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <Button ref={cancelRef} variant="outline" disabled={deleting} onClick={onClose}>
            取消
          </Button>
          <Button variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
            <BusyLabel busy={deleting} idle="确认移除" pending="正在移除…" />
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
