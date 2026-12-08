import { useId, useState } from 'react'
import type { Project } from '@/api'
import { Button, ModalDialog } from '@/components'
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
  const titleId = useId()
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
    <ModalDialog
      key={project.id}
      labelledBy={titleId}
      busy={deleting}
      onClose={onClose}
      onOpen={(dialog) => {
        dialog
          .querySelector<HTMLButtonElement>('[data-safe-action]')
          ?.focus({ preventScroll: true })
      }}
    >
      <h2 id={titleId} className="dialog-title break-words">
        移除项目「{project.name}」？
      </h2>
      <p className="dialog-description">
        {conversationCount > 0 ? (
          <>
            将从 Ashore 移除该项目，并永久删除其下{' '}
            <span className="tabular-nums">{conversationCount}</span>{' '}
            条对话记录及模型上下文。本机目录中的文件不会被删除。
          </>
        ) : (
          '将从 Ashore 移除该项目配置。本机目录中的文件不会被删除。'
        )}
      </p>
      {error ? (
        <p role="alert" className="danger-action text-sm">
          {error}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button variant="outline" data-safe-action="" disabled={deleting} onClick={onClose}>
          取消
        </Button>
        <Button variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
          {deleting ? '正在移除…' : '确认移除'}
        </Button>
      </div>
    </ModalDialog>
  )
}
