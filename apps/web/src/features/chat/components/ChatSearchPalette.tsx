import { useMemo, useState } from 'react'
import { FolderOpen, FolderPlus, MessageSquare, Pin } from 'lucide-react'
import { CommandPalette, type CommandPaletteItem } from '@/components'
import type { ChatController } from '../state/use-chat'
import type { ChatSidebarState } from '../state/use-chat-sidebar'

function showChat(): void {
  if (window.location.hash !== '#/') window.location.assign('#/')
}

function matchesTerms(text: string, terms: readonly string[]): boolean {
  if (!terms.length) return true
  const normalized = text.normalize('NFKC').toLocaleLowerCase()
  return terms.every((term) => normalized.includes(term))
}

export function ChatSearchPalette({
  chat,
  sidebar,
  onClose,
  onNavigate,
}: {
  chat: ChatController
  sidebar: ChatSidebarState
  onClose: () => void
  onNavigate: () => void
}) {
  const [query, setQuery] = useState('')
  const hasProjects = chat.projectsEnabled || chat.projects.length > 0
  const terms = useMemo(
    () => query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean),
    [query],
  )

  const items = useMemo<CommandPaletteItem[]>(() => {
    const pinned: CommandPaletteItem[] = []
    const projectItems: CommandPaletteItem[] = []
    const recent: CommandPaletteItem[] = []
    const nonemptyProjects = new Set<string>()
    const projectNames = new Map(chat.projects.map(({ id, name }) => [id, name]))

    for (const conversation of chat.conversations) {
      if (conversation.agent) nonemptyProjects.add(conversation.agent.projectId)
      const workspace = conversation.agent?.workspaceName
      const projectName = conversation.agent && projectNames.get(conversation.agent.projectId)
      if (!matchesTerms(`${conversation.title} ${projectName ?? ''} ${workspace ?? ''}`, terms))
        continue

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
        current: chat.selectedId === conversation.id,
        onSelect: () => {
          chat.selectConversation(conversation.id)
          if (conversation.agent) sidebar.revealProject(conversation.agent.projectId)
          else if (sidebar.scope.startsWith('project:')) sidebar.setScope('all')
          showChat()
          onNavigate()
        },
      }
      if (conversation.pinned) pinned.push(entry)
      else if (conversation.agent) projectItems.push(entry)
      else recent.push(entry)
    }

    for (const project of chat.projects) {
      if (nonemptyProjects.has(project.id)) continue
      if (!matchesTerms(`${project.name} ${project.workspaceName}`, terms)) continue
      projectItems.push({
        id: `project:${project.id}`,
        title: project.name,
        group: '项目',
        meta: '新建对话',
        icon: <FolderPlus aria-hidden="true" />,
        current: chat.draftProject?.id === project.id,
        onSelect: () => {
          chat.openDraft(project)
          sidebar.revealProject(project.id)
          showChat()
          onNavigate()
        },
      })
    }

    return [...pinned, ...projectItems, ...recent]
  }, [chat, sidebar, terms, onNavigate])

  return (
    <CommandPalette
      label="对话搜索"
      inputLabel={hasProjects ? '搜索项目或对话' : '搜索对话标题'}
      placeholder={hasProjects ? '搜索项目或对话…' : '搜索对话…'}
      clearLabel="清除搜索词"
      listLabel="对话搜索结果"
      emptyMessage={
        query.trim() ? (hasProjects ? '没有匹配的项目或对话' : '没有匹配的对话') : '暂无对话'
      }
      query={query}
      onQueryChange={setQuery}
      items={items}
      onClose={onClose}
    />
  )
}
