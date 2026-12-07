import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Pencil } from 'lucide-react'
import { httpConstraints } from '@/api'
import { SidebarMessageIcon, SidebarMoreIcon, useDismissableLayer } from '@/components'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationMenuItems, type MenuFocusTarget } from './ConversationMenuItems'

export function ConversationHeader({
  chat,
  narrow,
  sidebarToggle,
  leadingAction,
  headerAction,
  home,
  showProjectContext,
  projectName,
  projectBadge,
  onRevealContext,
}: {
  chat: ChatController
  narrow: boolean
  sidebarToggle: ReactNode
  leadingAction?: ReactNode
  headerAction?: ReactNode
  home: boolean
  showProjectContext: boolean
  projectName?: string | undefined
  projectBadge?: ResolvedProjectBadge | undefined
  onRevealContext?: (() => void) | undefined
}) {
  const conversation = chat.snapshot?.conversation
  const title = conversation?.title ?? '新的开始'
  const agent = chat.agent
  const resolvedProjectName = projectName ?? agent?.workspaceName
  const fallbackBadge = useMemo(
    () =>
      agent && !projectBadge
        ? computeSmartProjectBadges([
            {
              id: agent.projectId,
              name: resolvedProjectName ?? agent.workspaceName,
            },
          ]).get(agent.projectId)
        : undefined,
    [agent, projectBadge, resolvedProjectName],
  )
  const badge = projectBadge ?? fallbackBadge
  const menuPanelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const titleButtonRef = useRef<HTMLButtonElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const skipBlurCommitRef = useRef(false)
  const committingRenameRef = useRef(false)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const [initialFocus, setInitialFocus] = useState<MenuFocusTarget>('first')
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(title)
  const [action, setAction] = useState<ConversationDialogAction | null>(null)

  const openMenu = useCallback((focusTarget: MenuFocusTarget = 'first') => {
    setInitialFocus(focusTarget)
    setOpen(true)
  }, [])

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const { onBlur: onMenuBlur } = useDismissableLayer({
    open,
    refs: [menuPanelRef, triggerRef],
    onDismiss: (reason) => closeMenu(reason === 'escape'),
  })

  useLayoutEffect(() => {
    if (!editingTitle) return
    const input = titleInputRef.current
    if (!input) return
    input.focus({ preventScroll: true })
    input.select()
  }, [editingTitle])

  function startInlineRename(): void {
    if (!conversation || chat.pending) return
    skipBlurCommitRef.current = false
    setDraftTitle(title)
    setEditingTitle(true)
  }

  function cancelInlineRename(restoreFocus = true): void {
    skipBlurCommitRef.current = true
    setEditingTitle(false)
    setDraftTitle(title)
    if (restoreFocus) {
      requestAnimationFrame(() => titleButtonRef.current?.focus({ preventScroll: true }))
    }
  }

  async function commitInlineRename(source: 'submit' | 'blur'): Promise<void> {
    if (!conversation || committingRenameRef.current) return
    const trimmed = draftTitle.trim()
    if (!trimmed || (source === 'blur' && trimmed === title)) {
      cancelInlineRename(source === 'submit')
      return
    }
    skipBlurCommitRef.current = true
    committingRenameRef.current = true
    try {
      const ok = await chat.rename(trimmed, conversation.id)
      if (ok) {
        setEditingTitle(false)
        if (source === 'submit') {
          requestAnimationFrame(() => titleButtonRef.current?.focus({ preventScroll: true }))
        }
      } else {
        skipBlurCommitRef.current = false
        titleInputRef.current?.focus({ preventScroll: true })
      }
    } finally {
      committingRenameRef.current = false
    }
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

  const contextChip = !showProjectContext
    ? null
    : agent && resolvedProjectName
      ? {
          compact: narrow,
          icon: badge ? (
            narrow ? (
              <span
                className="project-badge project-badge-xs"
                data-hue={badge.hue}
                aria-hidden="true"
              >
                {badge.abbr}
              </span>
            ) : (
              <span className="project-hue-dot" data-hue={badge.hue} aria-hidden="true" />
            )
          ) : null,
          label: resolvedProjectName,
          ariaLabel: `定位项目「${resolvedProjectName}」`,
          title: onRevealContext
            ? `当前对话所属项目：${resolvedProjectName}，点击在侧栏定位`
            : `当前对话所属项目：${resolvedProjectName}`,
        }
      : !agent && onRevealContext
        ? {
            compact: false,
            icon: <SidebarMessageIcon className="project-context-icon" />,
            label: '普通对话',
            ariaLabel: '定位「普通对话」',
            title: '当前为普通对话（不绑定本机目录），点击在侧栏切回普通对话',
          }
        : null
  const chipClass = contextChip?.compact
    ? 'project-context-chip project-context-chip-compact'
    : 'project-context-chip'
  const chipBody = contextChip ? (
    <>
      {contextChip.icon}
      {!contextChip.compact ? (
        <span className="project-context-name">{contextChip.label}</span>
      ) : null}
    </>
  ) : null
  const showDraftLabel = narrow || Boolean(contextChip)

  return (
    <>
      <header
        className={agent ? 'chat-header main-header project-header' : 'chat-header main-header'}
        data-home={home}
      >
        <div className="header-title">
          {sidebarToggle}
          {leadingAction}
          <div className="chat-header-content">
            {contextChip ? (
              <>
                {onRevealContext ? (
                  <button
                    type="button"
                    className={chipClass}
                    title={contextChip.title}
                    aria-label={contextChip.ariaLabel}
                    onClick={onRevealContext}
                  >
                    {chipBody}
                  </button>
                ) : (
                  <span className={chipClass} title={contextChip.title}>
                    {chipBody}
                  </span>
                )}
                {!contextChip.compact ? (
                  <span className="project-context-sep" aria-hidden="true">
                    /
                  </span>
                ) : null}
              </>
            ) : null}
            {conversation ? (
              editingTitle ? (
                <form
                  className="chat-title-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void commitInlineRename('submit')
                  }}
                >
                  <input
                    ref={titleInputRef}
                    type="text"
                    className="chat-title-input"
                    aria-label="对话标题"
                    value={draftTitle}
                    disabled={chat.pending}
                    maxLength={
                      httpConstraints.UpdateConversationRequest.title['x-trimmed-utf16-maxLength']
                    }
                    onChange={(event) => setDraftTitle(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && event.nativeEvent.isComposing) {
                        event.preventDefault()
                        return
                      }
                      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        cancelInlineRename(true)
                      }
                    }}
                    onBlur={() => {
                      if (!skipBlurCommitRef.current) void commitInlineRename('blur')
                    }}
                  />
                </form>
              ) : (
                <h1 className="chat-title" aria-labelledby="conversation-title-text">
                  <button
                    ref={titleButtonRef}
                    type="button"
                    className="chat-title-trigger"
                    aria-label={`重命名对话「${title}」`}
                    title={`点击重命名：${title}`}
                    disabled={chat.pending}
                    onClick={startInlineRename}
                  >
                    <span id="conversation-title-text" className="chat-title-text">
                      {title}
                    </span>
                    <Pencil className="chat-title-edit-icon" aria-hidden="true" />
                  </button>
                </h1>
              )
            ) : (
              <h1 className={showDraftLabel ? 'chat-home-brand' : 'chat-home-brand sr-only'}>
                {agent ? '新项目对话' : '新对话'}
              </h1>
            )}
            {agent && chat.model ? (
              <span className="sr-only">{`${chat.model.model.provider} / ${chat.model.model.id}`}</span>
            ) : null}
          </div>
        </div>
        {headerAction || conversation ? (
          <div className="chat-header-trailing">
            {headerAction}
            {conversation ? (
              <div className="title-menu">
                <button
                  ref={triggerRef}
                  type="button"
                  className="icon-button chat-menu-trigger"
                  aria-label={`${title}，对话操作`}
                  aria-expanded={open}
                  aria-haspopup="menu"
                  aria-controls={open ? menuId : undefined}
                  title="对话操作"
                  onClick={() => {
                    if (open) closeMenu(false)
                    else openMenu('first')
                  }}
                  onKeyDown={(event) => {
                    if (open) return
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault()
                      openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
                    }
                  }}
                >
                  <SidebarMoreIcon />
                </button>
                {open ? (
                  <ConversationMenuItems
                    id={menuId}
                    menuRef={menuPanelRef}
                    className="details-menu-panel title-menu-items"
                    side="bottom"
                    title={title}
                    showTitle
                    pinned={chat.pinned}
                    disabled={chat.pending}
                    deleteDisabled={chat.active || chat.pending}
                    deleteDisabledReason={chat.active ? '生成期间无法删除对话' : undefined}
                    initialFocus={initialFocus}
                    onBlur={onMenuBlur}
                    onTabOut={() => closeMenu(false)}
                    onRename={() => {
                      closeMenu(false)
                      startInlineRename()
                    }}
                    onTogglePin={() => {
                      closeMenu(false)
                      void chat.setPinned(!chat.pinned).then(() => focusActiveSidebarRow())
                    }}
                    onDelete={() => {
                      closeMenu(true)
                      setAction({ kind: 'delete', id: conversation.id, title })
                    }}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </header>
      {action ? (
        <ConversationActionDialog
          action={action}
          pending={chat.pending}
          error={chat.error}
          onRename={chat.rename}
          onDelete={chat.remove}
          onClose={closeDialog}
        />
      ) : null}
    </>
  )
}
