import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Folder, Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { httpConstraints } from '@/api/generated/metadata'
import { Button } from '@/components/ui/button'
import { useDetailsMenu } from '@/components/ui/use-details-menu'
import type { useChat } from './use-chat'

export function ConversationHeader({
  chat,
  sidebarToggle,
  home,
}: {
  chat: ReturnType<typeof useChat>
  sidebarToggle: ReactNode
  home: boolean
}) {
  const title = chat.snapshot?.conversation.title ?? '新的开始'
  const agent = chat.snapshot?.conversation.agent
  const { open, close: closeMenu, detailsProps } = useDetailsMenu()
  const dialog = useRef<HTMLDialogElement>(null)
  const [action, setAction] = useState<'rename' | 'delete' | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const editFiles = chat.meta?.capabilities.editFiles
  const runCommands = chat.meta?.capabilities.runCommands
  const pinLabel = chat.pinned ? '取消置顶对话' : '置顶对话'

  useLayoutEffect(() => {
    if (action && dialog.current && !dialog.current.open) {
      dialog.current.showModal()
      dialog.current.querySelector('input')?.select()
    }
  }, [action])

  function closeDialog(): void {
    dialog.current?.close()
  }

  return (
    <>
      <header className="chat-header main-header" data-home={home}>
        {sidebarToggle}
        <div className="chat-header-content">
          {chat.snapshot ? (
            <div className="chat-title">
              <h1 title={title}>{title}</h1>
              <details className="title-menu" {...detailsProps}>
                <summary role="button" aria-label="对话操作" aria-expanded={open} title={title}>
                  <ChevronDown aria-hidden="true" />
                </summary>
                <div className="title-menu-items">
                  <button
                    type="button"
                    disabled={chat.pending}
                    onClick={() => {
                      closeMenu()
                      void chat.setPinned(!chat.pinned)
                    }}
                  >
                    {chat.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
                    {pinLabel}
                  </button>
                  <button
                    type="button"
                    disabled={chat.pending}
                    onClick={() => {
                      closeMenu()
                      setNewTitle(title)
                      setAction('rename')
                    }}
                  >
                    <Pencil aria-hidden="true" />
                    重命名对话
                  </button>
                  <button
                    type="button"
                    className="danger-action"
                    disabled={chat.active || chat.pending}
                    onClick={() => {
                      closeMenu()
                      setAction('delete')
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                    删除对话
                  </button>
                </div>
              </details>
            </div>
          ) : (
            <h1 className="chat-home-brand">Athena</h1>
          )}
          {agent ? (
            <p className="workspace-caption">
              <Folder aria-hidden="true" />
              <span>
                {editFiles ? 'Agent' : '只读 Agent'} · {agent.workspaceName}
              </span>
              <span>
                {runCommands ? '改动与执行需审批' : editFiles ? '改动需审批' : '只读工作区'}
              </span>
              {chat.model ? (
                <span className="sr-only">{`${chat.model.model.provider} / ${chat.model.model.id}`}</span>
              ) : null}
            </p>
          ) : null}
        </div>
      </header>
      {action ? (
        <dialog
          ref={dialog}
          className="connection-dialog conversation-dialog"
          aria-labelledby="conversation-action-title"
          onClose={() => setAction(null)}
          onCancel={(event) => {
            if (chat.pending) event.preventDefault()
          }}
        >
          <form
            className="conversation-form"
            onSubmit={(event) => {
              event.preventDefault()
              void (action === 'rename' ? chat.rename(newTitle) : chat.remove()).then((ok) => {
                if (ok) closeDialog()
              })
            }}
          >
            <h2 id="conversation-action-title" className="section-title">
              {action === 'rename' ? '重命名对话' : '删除对话'}
            </h2>
            {action === 'rename' ? (
              <label className="conversation-name">
                对话标题
                <input
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.currentTarget.value)}
                  maxLength={
                    httpConstraints.UpdateConversationRequest.title['x-trimmed-utf16-maxLength']
                  }
                />
              </label>
            ) : (
              <p>删除「{title}」及其消息？</p>
            )}
            {chat.error ? (
              <p role="alert" className="danger-action">
                {chat.error}
              </p>
            ) : null}
            <div className="conversation-form-actions">
              <Button variant="outline" disabled={chat.pending} onClick={closeDialog}>
                {action === 'rename' ? '取消' : '保留'}
              </Button>
              <Button
                type="submit"
                disabled={chat.pending || (action === 'rename' && !newTitle.trim())}
              >
                {action === 'rename' ? (
                  <>
                    <Check aria-hidden="true" />
                    保存
                  </>
                ) : (
                  '确认删除'
                )}
              </Button>
            </div>
          </form>
        </dialog>
      ) : null}
    </>
  )
}
