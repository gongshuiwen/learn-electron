export { ChatPanel } from './components/ChatPanel'
export { ChatSearchButton } from './components/ChatSearchButton'
export { ChatSearchPalette } from './components/ChatSearchPalette'
export { ChatSidebar } from './components/ChatSidebar'
export { ConversationHeader } from './components/ConversationHeader'
export { DeleteProjectDialog } from './components/DeleteProjectDialog'
export { InspectorToggleButton } from './components/InspectorToggleButton'
export { NewConversationButton } from './components/NewConversationButton'
export { ProjectDialog, type ProjectDialogAction } from './components/ProjectDialog'
export { ProjectHueDot } from './components/ProjectBadgeFields'
export { projectErrorMessage } from './state/project-queries'
export { ProjectMenuButton } from './components/ProjectMenu'
export { WorkspaceRail } from './components/WorkspaceRail'
export {
  aggregateConversationStatuses,
  formatScopeStatusDetail,
  matchesStatusFilter,
  resolveConversationStatus,
  type ConversationStatusSummary,
  type ResolvedConversationStatus,
  type SidebarStatusFilter,
  type SidebarVisualStatus,
} from './state/conversation-activity'
export { computeSmartProjectBadges, type ResolvedProjectBadge } from './state/project-badges'
export { useChat, type ChatController } from './state/use-chat'
export { useInspector, type InspectorController } from './state/use-inspector'
export {
  deriveComposeState,
  deriveSidebarContext,
  filterConversationsByScope,
  projectGroupId,
  useChatSidebar,
  type ChatSidebarState,
  type SidebarScope,
} from './state/use-chat-sidebar'
