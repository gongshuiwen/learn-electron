import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { httpConstraints } from '@/api'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  iconButtonVariants,
  SidebarMessageIcon,
  SidebarMoreIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components'
import { cn } from '@/lib'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import { ConversationActionDialog, type ConversationDialogAction } from './ConversationActionDialog'
import { ConversationMenuItems } from './ConversationMenuItems'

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
  const titleButtonRef = useRef<HTMLButtonElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const skipBlurCommitRef = useRef(false)
  const committingRenameRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(title)
  const [action, setAction] = useState<ConversationDialogAction | null>(null)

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
            <span
              className="project-badge project-badge-xs"
              data-hue={badge.hue}
              aria-hidden="true"
            >
              {badge.abbr}
            </span>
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
            icon: <SidebarMessageIcon className="size-4 shrink-0" />,
            label: '普通对话',
            ariaLabel: '定位「普通对话」',
            title: '当前为普通对话（不绑定本机目录），点击在侧栏切回普通对话',
          }
        : null
  const chipClass = cn(
    'project-context-chip inline-flex max-w-[40%] min-w-0 shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm leading-5 font-ui text-muted-foreground transition-colors duration-100 first:-ms-1.5',
    contextChip?.compact && 'max-w-none p-0.5',
    onRevealContext && 'hover:bg-accent hover:text-foreground active:bg-foreground/10',
  )
  const chipBody = contextChip ? (
    <>
      {contextChip.icon}
      {!contextChip.compact ? (
        <span className="max-w-[160px] min-w-0 truncate @max-[561px]/chat-primary:max-w-[96px]">
          {contextChip.label}
        </span>
      ) : null}
    </>
  ) : null
  const showDraftLabel = narrow || Boolean(contextChip)

  return (
    <>
      <header
        data-slot="chat-header"
        className="chat-header relative z-(--z-header) flex h-(--header-height) min-h-(--header-height) shrink-0 items-center justify-between gap-3 px-(--page-inset) data-[home=false]:border-b data-[home=false]:border-border"
        data-home={home}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {sidebarToggle}
          {leadingAction}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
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
                  <span
                    className="shrink-0 text-sm leading-5 text-muted-foreground opacity-50 select-none"
                    aria-hidden="true"
                  >
                    /
                  </span>
                ) : null}
              </>
            ) : null}
            {conversation ? (
              editingTitle ? (
                <form
                  className="flex min-w-0 flex-1 items-center"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void commitInlineRename('submit')
                  }}
                >
                  <input
                    ref={titleInputRef}
                    type="text"
                    className="h-8 w-full max-w-[360px] min-w-[96px] rounded-md border border-primary-text bg-card px-2 text-sm leading-5 font-ui-strong text-foreground ring-2 ring-ring/50 outline-none disabled:opacity-60"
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
                <h1
                  className={cn(
                    'chat-title relative max-w-full min-w-0',
                    !contextChip && '-ms-1.5',
                  )}
                  aria-labelledby="conversation-title-text"
                >
                  <button
                    ref={titleButtonRef}
                    type="button"
                    data-slot="chat-title-trigger"
                    className="group inline-flex max-w-full min-w-0 cursor-text items-center gap-1.5 rounded-md px-1.5 py-1 text-sm leading-5 font-ui-strong text-foreground transition-colors duration-100 hover:bg-accent disabled:opacity-60 pointer-coarse:min-h-11"
                    aria-label={`重命名对话「${title}」`}
                    title={`点击重命名：${title}`}
                    disabled={chat.pending}
                    onClick={startInlineRename}
                  >
                    <span id="conversation-title-text" className="truncate">
                      {title}
                    </span>
                    <Pencil
                      className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-85 group-focus-visible:opacity-85 [@media(hover:none)]:opacity-55"
                      aria-hidden="true"
                    />
                  </button>
                </h1>
              )
            ) : (
              <h1
                className={cn(
                  'truncate text-sm leading-5 font-ui-strong text-muted-foreground max-[800px]:text-foreground',
                  !showDraftLabel && 'sr-only',
                )}
              >
                {agent ? '新项目对话' : '新对话'}
              </h1>
            )}
            {agent && chat.model ? (
              <span className="sr-only">{`${chat.model.model.provider} / ${chat.model.model.id}`}</span>
            ) : null}
          </div>
        </div>
        {headerAction || conversation ? (
          <div className="flex shrink-0 items-center gap-2">
            {headerAction}
            {conversation ? (
              <div className="relative inline-flex shrink-0">
                <Tooltip disabled={open}>
                  <DropdownMenu open={open} onOpenChange={setOpen}>
                    <DropdownMenuTrigger
                      render={
                        <TooltipTrigger
                          render={
                            <button
                              type="button"
                              className={cn(
                                iconButtonVariants({ size: 'sm' }),
                                'chat-menu-trigger rounded-lg aria-expanded:bg-accent aria-expanded:text-foreground',
                              )}
                              aria-label={`${title}，对话操作`}
                            />
                          }
                        />
                      }
                    >
                      <SidebarMoreIcon />
                    </DropdownMenuTrigger>
                    <ConversationMenuItems
                      title={title}
                      pinned={chat.pinned}
                      disabled={chat.pending}
                      deleteDisabled={chat.active || chat.pending}
                      deleteDisabledReason={chat.active ? '生成期间无法删除对话' : undefined}
                      skipFocusOnRename
                      onRename={startInlineRename}
                      onTogglePin={() => {
                        void chat.setPinned(!chat.pinned).then(() => focusActiveSidebarRow())
                      }}
                      onDelete={() => {
                        setAction({ kind: 'delete', id: conversation.id, title })
                      }}
                    />
                  </DropdownMenu>
                  <TooltipContent side="bottom">对话操作</TooltipContent>
                </Tooltip>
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
