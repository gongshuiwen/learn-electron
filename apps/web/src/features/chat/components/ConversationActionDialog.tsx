import { useState } from 'react'
import { httpConstraints } from '@/api'
import { Button, ModalDialog } from '@/components'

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

  return (
    <ModalDialog
      key={`${action.kind}:${action.id}`}
      labelledBy="conversation-action-title"
      busy={pending}
      onClose={onClose}
      onOpen={(element) => element.querySelector('input')?.select()}
    >
      <form
        className="ui-form"
        onSubmit={(event) => {
          event.preventDefault()
          void (
            action.kind === 'rename' ? onRename(newTitle, action.id) : onDelete(action.id)
          ).then((ok) => {
            if (ok) onClose()
          })
        }}
      >
        <h2 id="conversation-action-title" className="dialog-title">
          {action.kind === 'rename' ? '重命名对话' : '删除对话'}
        </h2>
        {action.kind === 'rename' ? (
          <label className="rename-field">
            <span className="sr-only">对话标题</span>
            <input
              aria-label="对话标题"
              value={newTitle}
              onChange={(event) => setNewTitle(event.currentTarget.value)}
              maxLength={
                httpConstraints.UpdateConversationRequest.title['x-trimmed-utf16-maxLength']
              }
            />
          </label>
        ) : (
          <p className="dialog-description">删除「{action.title}」及其消息？</p>
        )}
        {error ? (
          <p role="alert" className="danger-action text-sm">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            variant={action.kind === 'delete' ? 'destructive' : 'default'}
            disabled={pending || (action.kind === 'rename' && !newTitle.trim())}
          >
            {action.kind === 'rename' ? '保存' : '删除对话'}
          </Button>
        </div>
      </form>
    </ModalDialog>
  )
}
