import { useRef, useState, type ReactNode } from 'react'
import { ChevronDown, FolderOpen, Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { httpConstraints } from '@/api'
import { Button, ModalDialog, useDismissableLayer } from '@/components'
import type { ChatController } from '../state/use-chat'

export function ConversationHeader({
  chat,
  sidebarToggle,
  home,
}: {
  chat: ChatController
  sidebarToggle: ReactNode
  home: boolean
}) {
  const title = chat.snapshot?.conversation.title ?? '新的开始'
  const agent = chat.agent
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<'rename' | 'delete' | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const editFiles = chat.meta?.capabilities.editFiles
  const runCommands = chat.meta?.capabilities.runCommands
  const pinLabel = chat.pinned ? '取消置顶' : '置顶会话'

  const { onBlur: onMenuBlur } = useDismissableLayer({
    open,
    refs: [menuRef],
    onDismiss: (reason) => {
      setOpen(false)
      if (reason === 'escape') triggerRef.current?.focus({ preventScroll: true })
    },
  })

  function closeMenu(): void {
    setOpen(false)
  }

  function closeDialog(): void {
    setAction(null)
  }

  function focusActiveSidebarRow(): void {
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLButtonElement>(
        '#app-sidebar .conversation-item[aria-current="page"]',
      )
      if (!row || !row.getClientRects().length) return
      row.scrollIntoView({ block: 'nearest' })
      row.focus({ preventScroll: true })
    })
  }

  return (
    <>
      <header
        className={agent ? 'chat-header main-header project-header' : 'chat-header main-header'}
        data-home={home}
      >
        <div className="header-title">
          {sidebarToggle}
          <div className="chat-header-content">
            {chat.snapshot ? (
              <h1 className="chat-title" aria-labelledby="conversation-title-text">
                <div ref={menuRef} className="title-menu" onBlur={onMenuBlur}>
                  <button
                    ref={triggerRef}
                    type="button"
                    className="chat-title-trigger"
                    aria-label={`${title}，对话操作`}
                    aria-expanded={open}
                    aria-haspopup="menu"
                    title={title}
                    onClick={() => setOpen((current) => !current)}
                  >
                    <span id="conversation-title-text" className="chat-title-text">
                      {title}
                    </span>
                    <ChevronDown aria-hidden="true" />
                  </button>
                  {open ? (
                    <div className="details-menu-panel title-menu-items">
                      <div className="conversation-menu-title">{title}</div>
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
                        重命名
                      </button>
                      <button
                        type="button"
                        disabled={chat.pending}
                        onClick={() => {
                          closeMenu()
                          void chat.setPinned(!chat.pinned).then(() => focusActiveSidebarRow())
                        }}
                      >
                        {chat.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
                        {pinLabel}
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
                  ) : null}
                </div>
              </h1>
            ) : (
              <h1 className="chat-home-brand">新对话</h1>
            )}
            {agent ? (
              <p className="project-context">
                <FolderOpen aria-hidden="true" />
                <span title={agent.workspaceName}>{agent.workspaceName}</span>
                <span className="project-permission">
                  {runCommands ? '写入与执行需审批' : editFiles ? '写入需审批' : '只读工作区'}
                </span>
                {chat.model ? (
                  <span className="sr-only">{`${chat.model.model.provider} / ${chat.model.model.id}`}</span>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>
      </header>
      {action ? (
        <ModalDialog
          key={action}
          labelledBy="conversation-action-title"
          busy={chat.pending}
          onClose={closeDialog}
          onOpen={(element) => element.querySelector('input')?.select()}
        >
          <form
            className="ui-form"
            onSubmit={(event) => {
              event.preventDefault()
              void (action === 'rename' ? chat.rename(newTitle) : chat.remove()).then((ok) => {
                if (ok) closeDialog()
              })
            }}
          >
            <h2 id="conversation-action-title" className="dialog-title">
              {action === 'rename' ? '重命名对话' : '删除对话'}
            </h2>
            {action === 'rename' ? (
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
              <p className="dialog-description">删除「{title}」及其消息？</p>
            )}
            {chat.error ? (
              <p role="alert" className="danger-action text-sm">
                {chat.error}
              </p>
            ) : null}
            <div className="dialog-actions">
              <Button variant="outline" disabled={chat.pending} onClick={closeDialog}>
                取消
              </Button>
              <Button
                type="submit"
                variant={action === 'delete' ? 'destructive' : 'default'}
                disabled={chat.pending || (action === 'rename' && !newTitle.trim())}
              >
                {action === 'rename' ? '保存' : '删除对话'}
              </Button>
            </div>
          </form>
        </ModalDialog>
      ) : null}
    </>
  )
}
