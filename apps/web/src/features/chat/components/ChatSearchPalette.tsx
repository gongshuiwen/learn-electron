import { useMemo, useState } from 'react'
import { CornerDownLeft, FolderOpen, MessageSquare, Pin } from 'lucide-react'
import { Badge, CommandPalette, SidebarComposeIcon, type CommandPaletteItem } from '@/components'
import { matchAtProjects, parseOmniboxQuery } from '../state/omnibox'
import { computeSmartProjectBadges, type ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import type { ChatSidebarState } from '../state/use-chat-sidebar'
import { ConversationStatusGlyph } from './ConversationStatusGlyph'

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

function focusComposer(): void {
  requestAnimationFrame(() => {
    document.getElementById('message')?.focus({ preventScroll: true })
  })
}

function matchesTerms(text: string, terms: readonly string[]): boolean {
  if (!terms.length) return true
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  return terms.every((term) => normalized.includes(term))
}

export function ChatSearchPalette({
  chat,
  sidebar,
  projectBadges,
  onClose,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  onClose: () => void
  onNavigate: () => void
}) {
  const [query, setQuery] = useState('')
  const hasProjects = chat.projectsEnabled || chat.projects.length > 0
  const badges = useMemo(
    () => projectBadges ?? computeSmartProjectBadges(chat.projects),
    [projectBadges, chat.projects],
  )
  const unsentDraftScopes = useMemo(
    () => new Set((chat.unsentNewDrafts ?? []).map((entry) => entry.scope)),
    [chat.unsentNewDrafts],
  )
  const parsed = useMemo(
    () => parseOmniboxQuery(query, chat.projects, badges),
    [query, chat.projects, badges],
  )
  const terms = useMemo(
    () =>
      parsed.promptText.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean),
    [parsed.promptText],
  )

  const { items, noMatchNotice } = useMemo<{
    items: CommandPaletteItem[]
    noMatchNotice: string | undefined
  }>(() => {
    const projectNames = new Map(chat.projects.map(({ id, name }) => [id, name]))
    const finishNavigation = (focusInput = false) => {
      showChat()
      onNavigate()
      if (focusInput) focusComposer()
    }

    // Mode 1: `@` prefix before completing a project route.
    if (parsed.isAtQuery && !parsed.project && !parsed.promptText) {
      const candidates = matchAtProjects(parsed.atToken, chat.projects, badges)
      const completionItems: CommandPaletteItem[] = candidates.map((project) => {
        const badge = badges.get(project.id)
        const token = badge?.abbr ?? project.name
        return {
          id: `route:${project.id}`,
          title: `@${token} · ${project.name}`,
          group: '指定项目提问',
          meta: '补全后继续输入',
          icon: badge ? (
            <span className="project-badge project-badge-xs" data-hue={badge.hue}>
              {badge.abbr}
            </span>
          ) : (
            <FolderOpen aria-hidden="true" />
          ),
          keepOpen: true,
          onSelect: () => {
            setQuery(`@${token} `)
          },
        }
      })
      return { items: completionItems, noMatchNotice: undefined }
    }

    const pinned: CommandPaletteItem[] = []
    const projectConversations: CommandPaletteItem[] = []
    const recent: CommandPaletteItem[] = []

    for (const conversation of chat.conversations) {
      if (parsed.project && conversation.agent?.projectId !== parsed.project.id) continue
      const workspace = conversation.agent?.workspaceName
      const projectName = conversation.agent && projectNames.get(conversation.agent.projectId)
      if (!matchesTerms(`${conversation.title} ${projectName ?? ''} ${workspace ?? ''}`, terms))
        continue

      const resolvedStatus = chat.conversationStatuses?.get(conversation.id)
      const entry: CommandPaletteItem = {
        id: `conversation:${conversation.id}`,
        title: conversation.title,
        group: conversation.pinned ? '置顶' : conversation.agent ? '项目' : '对话',
        meta: projectName ?? workspace,
        icon: conversation.pinned ? (
          <Pin aria-hidden="true" />
        ) : conversation.agent ? (
          <FolderOpen aria-hidden="true" />
        ) : (
          <MessageSquare aria-hidden="true" />
        ),
        trailing: resolvedStatus?.status ? (
          <ConversationStatusGlyph status={resolvedStatus.status} />
        ) : undefined,
        current: chat.selectedId === conversation.id,
        onSelect: () => {
          chat.selectConversation(conversation.id)
          if (conversation.agent) sidebar.revealProject(conversation.agent.projectId)
          else if (sidebar.scope.startsWith('project:')) sidebar.setScope('all')
          finishNavigation(false)
        },
      }
      if (conversation.pinned) pinned.push(entry)
      else if (conversation.agent) projectConversations.push(entry)
      else recent.push(entry)
    }

    const matchedConversations = [...pinned, ...projectConversations, ...recent]

    // Quick-create project items when query is empty or matches project/new keywords.
    const quickCreateItems: CommandPaletteItem[] = []
    const emptyQuery = !query.trim()
    const newKeywordQuery = !emptyQuery && matchesTerms('新建对话 new chat', terms)

    if (emptyQuery || newKeywordQuery) {
      quickCreateItems.push({
        id: 'new:general',
        title: '新建对话',
        group: '快捷新建',
        meta: unsentDraftScopes.has('new') ? '继续草稿' : undefined,
        icon: <SidebarComposeIcon />,
        current: !chat.selectedId && !chat.draftProject,
        onSelect: () => {
          chat.openDraft()
          finishNavigation(true)
        },
      })
    }

    if (parsed.project && !parsed.promptText) {
      const target = parsed.project
      const badge = badges.get(target.id)
      const draftKey = `project:${target.id}`
      quickCreateItems.push({
        id: `new:project:${target.id}`,
        title: `在「${target.name}」中新建对话`,
        group: '快捷新建',
        meta: unsentDraftScopes.has(draftKey) ? '继续草稿' : '新建对话',
        accent: true,
        icon: badge ? (
          <span className="project-badge project-badge-xs" data-hue={badge.hue}>
            {badge.abbr}
          </span>
        ) : (
          <SidebarComposeIcon />
        ),
        current: !chat.selectedId && chat.draftProject?.id === target.id,
        onSelect: () => {
          chat.openDraft(target)
          sidebar.revealProject(target.id)
          finishNavigation(true)
        },
      })
    } else if (!parsed.project) {
      for (const project of chat.projects) {
        const badge = badges.get(project.id)
        const searchable = `${project.name} ${project.workspaceName} ${badge?.abbr ?? ''} 新建项目对话`
        if (!emptyQuery && !matchesTerms(searchable, terms)) continue
        const draftKey = `project:${project.id}`
        quickCreateItems.push({
          id: `project:${project.id}`,
          title: `在「${project.name}」中新建对话`,
          group: '快捷新建',
          meta: unsentDraftScopes.has(draftKey) ? '继续草稿' : '新建对话',
          icon: badge ? (
            <span className="project-badge project-badge-xs" data-hue={badge.hue}>
              {badge.abbr}
            </span>
          ) : (
            <SidebarComposeIcon />
          ),
          current: !chat.selectedId && chat.draftProject?.id === project.id,
          onSelect: () => {
            chat.openDraft(project)
            sidebar.revealProject(project.id)
            finishNavigation(true)
          },
        })
      }
    }

    // Omnibox zero-step send: triggered when `@project <prompt>` is used, or when no existing
    // conversation or quick-create entry matched the typed text.
    const shouldOfferOmniboxSend =
      Boolean(parsed.promptText) &&
      (Boolean(parsed.project) ||
        (matchedConversations.length === 0 && quickCreateItems.length === 0))

    if (shouldOfferOmniboxSend) {
      const targetProject = parsed.project
      const targetScope = targetProject ? `project:${targetProject.id}` : 'new'
      const targetLabel = targetProject ? `「${targetProject.name}」` : '普通对话'
      const hasExistingDraft = unsentDraftScopes.has(targetScope)
      const busy = chat.loading || chat.pending || chat.sending
      const omniboxItems: CommandPaletteItem[] = []

      if (!hasExistingDraft && !busy) {
        omniboxItems.push({
          id: `omnibox:send:${targetScope}`,
          title: targetProject
            ? `直接向${targetLabel}提问：“${parsed.promptText}”`
            : `直接发起新对话：“${parsed.promptText}”`,
          group: '直接提问',
          meta: chat.model?.configured ? '回车发送' : '打开草稿',
          accent: true,
          icon: <CornerDownLeft aria-hidden="true" />,
          onSelect: () => {
            if (targetProject) sidebar.revealProject(targetProject.id)
            chat.quickSend(parsed.promptText, targetProject)
            finishNavigation(true)
          },
        })
      }

      omniboxItems.push({
        id: `omnibox:draft:${targetScope}`,
        title: hasExistingDraft
          ? `追加到${targetLabel}草稿继续编辑`
          : `带入${targetLabel}草稿继续编辑`,
        group: '直接提问',
        meta: hasExistingDraft ? '保留原草稿' : '编辑草稿',
        accent: hasExistingDraft || busy,
        icon: <SidebarComposeIcon />,
        onSelect: () => {
          if (targetProject) sidebar.revealProject(targetProject.id)
          chat.openDraftWithText(parsed.promptText, targetProject)
          finishNavigation(true)
        },
      })

      const notice =
        !parsed.project && matchedConversations.length === 0
          ? hasProjects
            ? '没有匹配的项目或对话'
            : '没有匹配的对话'
          : undefined

      return {
        items: [...omniboxItems, ...matchedConversations],
        noMatchNotice: notice,
      }
    }

    return {
      items: [...matchedConversations, ...quickCreateItems],
      noMatchNotice: undefined,
    }
  }, [
    badges,
    chat,
    hasProjects,
    onNavigate,
    parsed.atToken,
    parsed.isAtQuery,
    parsed.project,
    parsed.promptText,
    query,
    sidebar,
    terms,
    unsentDraftScopes,
  ])

  const parsedBadge = parsed.project ? badges.get(parsed.project.id) : undefined
  const headerPrefix = parsed.project ? (
    <Badge
      variant="secondary"
      className="h-auto max-w-[168px] gap-1.5 rounded-md border-primary-text/25 bg-primary-soft leading-4 text-primary-text"
      title={`目标项目：${parsed.project.name}`}
    >
      {parsedBadge ? (
        <span
          className="project-badge project-badge-xs"
          data-hue={parsedBadge.hue}
          aria-hidden="true"
        >
          {parsedBadge.abbr}
        </span>
      ) : null}
      <span className="min-w-0 truncate">{parsed.project.name}</span>
    </Badge>
  ) : undefined

  return (
    <CommandPalette
      label="对话搜索"
      inputLabel={hasProjects ? '搜索项目或对话' : '搜索对话标题'}
      placeholder={hasProjects ? '搜索对话、@项目，或直接输入提问…' : '搜索对话，或直接输入提问…'}
      clearLabel="清除搜索词"
      listLabel="对话搜索结果"
      emptyMessage={
        query.trim() ? (hasProjects ? '没有匹配的项目或对话' : '没有匹配的对话') : '暂无对话'
      }
      query={query}
      onQueryChange={setQuery}
      items={items}
      headerPrefix={headerPrefix}
      noMatchNotice={noMatchNotice}
      onClose={onClose}
    />
  )
}
