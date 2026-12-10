import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  CircleHelp,
  FileSearch,
  FolderTree,
  Lightbulb,
  ListChecks,
  PanelRight,
  RefreshCw,
  Wrench,
} from 'lucide-react'
import type { Project } from '@/api'
import { BrandMark } from '@/components'
import { modelRecovery, type ModelRecoveryAction } from '@/features/models'
import { canUpgradeApprovalToAutoEdit } from '../state/execution-mode'
import type { ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import { useInspector } from '../state/use-inspector'
import { ProjectAgentStart } from './AgentActivity'
import { ArtifactInspector } from './ArtifactInspector'
import { ChatComposer, type DraftCarryCandidate } from './ChatComposer'
import { ConversationHeader } from './ConversationHeader'
import { DraftScopePicker } from './DraftScopePicker'
import { MessageList } from './MessageList'

const starters = [
  ['梳理想法', '我有个想法，', Lightbulb],
  ['弄懂一个问题', '有件事我没想明白，', CircleHelp],
  ['制定计划', '我想做个计划，', ListChecks],
] as const

const projectStarters = [
  ['梳理项目结构', '帮我梳理这个项目的目录结构和核心模块，', FolderTree],
  ['定位配置入口', '帮我定位这个项目的配置读取和启动入口，', FileSearch],
  ['排查问题或报错', '帮我排查项目里的一个问题：', Wrench],
] as const

const allowMotion = window.matchMedia('(prefers-reduced-motion: no-preference)')

export function ChatPanel({
  chat,
  hidden = false,
  narrow = false,
  sidebarToggle,
  headerLeading,
  showProjectContext = false,
  projectName,
  projectBadge,
  projectBadges,
  onRevealContext,
  onSwitchDraftScope,
  modelSettingsHref,
  chatgptSettingsHref,
  mcpSettingsHref,
  getModelRecoveryHref,
}: {
  chat: ChatController
  hidden?: boolean
  narrow?: boolean
  sidebarToggle: ReactNode
  headerLeading?: ReactNode
  showProjectContext?: boolean
  projectName?: string | undefined
  projectBadge?: ResolvedProjectBadge | undefined
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  onRevealContext?: (() => void) | undefined
  onSwitchDraftScope?: ((project?: Project) => void) | undefined
  modelSettingsHref: string
  chatgptSettingsHref?: string | undefined
  mcpSettingsHref?: string | undefined
  getModelRecoveryHref: (action: ModelRecoveryAction) => string
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const welcome = useRef<HTMLHeadingElement>(null)
  const workbenchRef = useRef<HTMLDivElement>(null)
  const readingPositions = useRef(new Map<string, number>())
  const [longDraft, setLongDraft] = useState(false)
  const [workbenchWidth, setWorkbenchWidth] = useState(0)
  const [carryCandidate, setCarryCandidate] = useState<DraftCarryCandidate | null>(null)
  const [flash, setFlash] = useState<{ conversationId: string | null; turn: number } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(flashTimer.current), [])
  const flashedTurn = flash?.conversationId === chat.selectedId ? flash.turn : undefined

  const { snapshot, model, draft, setDraft, pending, loading } = chat
  const run = snapshot?.run
  const agent = chat.agent
  const recovery =
    model && !loading ? modelRecovery(model, snapshot?.conversation.binding, run) : null
  const replyAction = recovery?.replyAction
  const modelNotice = recovery?.notice
  const emptyDraft = !loading && !snapshot?.messages.length
  const home = !agent && emptyDraft
  const writing = chat.files.length > 0 || (Boolean(draft) && longDraft)
  const homeMode = emptyDraft ? (writing ? 'writing' : 'welcome') : undefined
  const activeStarters = agent ? projectStarters : starters
  const inputDisabled = !chat.draftReady || loading || chat.sending

  const inspector = useInspector({
    conversationId: chat.selectedId,
    messages: snapshot?.messages ?? [],
    workbenchWidth,
  })
  const canUpgradeDockAutoEdit = canUpgradeApprovalToAutoEdit(
    inspector.pendingArtifact?.tool,
    chat.executionMode,
    chat.supportedExecutionModes,
  )
  const canUpgradeSelectedAutoEdit = Boolean(
    inspector.selected?.pending &&
    canUpgradeApprovalToAutoEdit(
      inspector.selected.tool,
      chat.executionMode,
      chat.supportedExecutionModes,
    ),
  )
  const inspectorFocusedPending = Boolean(
    inspector.open &&
    inspector.pendingArtifact &&
    inspector.selected?.id === inspector.pendingArtifact.id,
  )

  useLayoutEffect(() => {
    const element = workbenchRef.current
    if (!element) return
    const sync = () => setWorkbenchWidth(element.getBoundingClientRect().width)
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  function suggest(prefix: string): void {
    if (!draft || activeStarters.some(([, starter]) => draft === starter)) setDraft(prefix)
    field.current?.focus()
    requestAnimationFrame(() => {
      const input = field.current
      if (input) input.setSelectionRange(input.value.length, input.value.length)
    })
  }

  function locateTurn(turnNumber: number): void {
    if (inspector.narrow && inspector.open) inspector.close()
    const targetConversationId = chat.selectedId
    requestAnimationFrame(() => {
      const target = document.getElementById(`turn-${turnNumber}`)
      target?.scrollIntoView({ behavior: allowMotion.matches ? 'smooth' : 'auto', block: 'start' })
      clearTimeout(flashTimer.current)
      setFlash({ conversationId: targetConversationId, turn: turnNumber })
      flashTimer.current = setTimeout(() => setFlash(null), 950)
    })
  }

  const inspectorToggle =
    !emptyDraft && inspector.artifacts.length > 0 ? (
      <button
        type="button"
        className="relative inline-flex min-h-[30px] shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-sm font-medium whitespace-nowrap text-foreground transition-colors duration-100 hover:bg-accent aria-expanded:border-primary-text/25 aria-expanded:bg-primary-soft aria-expanded:text-primary-text [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground aria-expanded:[&_svg]:text-primary-text"
        aria-expanded={inspector.open}
        aria-label={inspector.open ? '收起随行审阅台' : '展开随行审阅台'}
        onClick={inspector.toggle}
      >
        <PanelRight aria-hidden="true" />
        <span>审阅台 ({inspector.artifacts.length})</span>
        {inspector.pendingArtifact ? (
          <span
            className="size-1.5 shrink-0 rounded-full bg-warning motion-safe:animate-status-pulse"
            aria-hidden="true"
          />
        ) : null}
      </button>
    ) : null

  const currentDraftScope = agent ? `project:${agent.projectId}` : 'new'
  const composerScope = chat.selectedId ?? currentDraftScope
  const unsentDraftsByScope = useMemo(
    () => new Map((chat.unsentNewDrafts ?? []).map((entry) => [entry.scope, entry])),
    [chat.unsentNewDrafts],
  )
  const unsentDraftScopes = useMemo(
    () => new Set(unsentDraftsByScope.keys()),
    [unsentDraftsByScope],
  )
  const activeCarry =
    carryCandidate &&
    !chat.selectedId &&
    currentDraftScope === carryCandidate.targetScope &&
    !draft.trim()
      ? carryCandidate
      : null

  function handleDraftScopeSelect(nextProject?: Project): void {
    const nextScope = nextProject ? `project:${nextProject.id}` : 'new'
    if (nextScope === currentDraftScope) return
    const currentLabel = chat.draftProject?.name ?? agent?.workspaceName ?? '普通对话'
    const targetHasText = Boolean(unsentDraftsByScope.get(nextScope)?.text.trim())
    if (draft.trim() && !targetHasText) {
      setCarryCandidate({
        fromScope: currentDraftScope,
        fromLabel: currentLabel,
        targetScope: nextScope,
        text: draft,
      })
    } else {
      setCarryCandidate(null)
    }
    if (onSwitchDraftScope) onSwitchDraftScope(nextProject)
    else chat.openDraft(nextProject)
  }

  const canSwitchDraftScope = Boolean(emptyDraft && !chat.selectedId && chat.projects.length > 0)
  const scopePickerNode = canSwitchDraftScope ? (
    <DraftScopePicker
      projects={chat.projects}
      projectBadges={projectBadges}
      selectedProject={
        agent ? chat.projects.find((project) => project.id === agent.projectId) : undefined
      }
      fallbackName={agent ? (chat.draftProject?.name ?? agent.workspaceName) : undefined}
      fallbackBadge={projectBadge}
      unsentDraftScopes={unsentDraftScopes}
      disabled={loading || pending || chat.sending}
      onSelect={handleDraftScopeSelect}
    />
  ) : null

  return (
    <main
      data-slot="chat-panel"
      className="chat-panel flex min-h-0 min-w-0 flex-1 flex-col"
      hidden={hidden}
      data-home={homeMode}
    >
      <div ref={workbenchRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div
          data-slot="chat-primary"
          className="@container/chat-primary flex min-h-0 min-w-0 flex-1 flex-col"
        >
          <ConversationHeader
            key={hidden ? 'settings' : (chat.selectedId ?? 'home')}
            chat={chat}
            narrow={narrow}
            sidebarToggle={sidebarToggle}
            leadingAction={headerLeading}
            headerAction={inspectorToggle ?? undefined}
            home={home}
            showProjectContext={showProjectContext}
            projectName={projectName}
            projectBadge={projectBadge}
            onRevealContext={onRevealContext}
          />
          {chat.error ? (
            <div
              className="mx-auto flex w-full max-w-(--reading-width) flex-wrap items-center gap-2 px-4 py-2 text-sm text-destructive-text"
              role="alert"
            >
              <span>{chat.error}</span>
              <button
                type="button"
                onClick={chat.retry}
                className="inline-flex min-h-7 items-center gap-1.5 rounded-md px-1.5 text-start text-sm text-primary-text underline underline-offset-2 transition-colors duration-100 hover:bg-accent hover:text-foreground focus-visible:text-foreground [&_svg]:size-4 [&_svg]:shrink-0"
              >
                <RefreshCw aria-hidden="true" />
                重试
              </button>
            </div>
          ) : null}
          <div className="chat-body">
            {loading ? (
              <div
                className="mx-auto grid w-full max-w-(--reading-width) min-w-0 flex-1 content-start gap-3 px-(--reading-inset) pt-5 pb-4"
                role="status"
              >
                <span className="sr-only">正在载入对话…</span>
                <div
                  className="chat-skeleton-prompt h-11 w-[min(300px,72%)] justify-self-end bg-accent motion-safe:animate-pulse"
                  aria-hidden="true"
                />
                <div className="grid gap-2" aria-hidden="true">
                  <div className="h-3.5 w-[92%] rounded-md bg-accent motion-safe:animate-pulse" />
                  <div className="h-3.5 w-[84%] rounded-md bg-accent motion-safe:animate-pulse" />
                  <div className="h-3.5 w-[62%] rounded-md bg-accent motion-safe:animate-pulse" />
                </div>
                <div
                  className="mt-1 h-24 w-full rounded-lg border border-border bg-muted motion-safe:animate-pulse"
                  aria-hidden="true"
                />
              </div>
            ) : snapshot?.messages.length ? (
              <MessageList
                key={snapshot.conversation.id}
                conversationId={snapshot.conversation.id}
                readingPositions={readingPositions}
                messages={snapshot.messages}
                run={snapshot.run}
                reconnect={chat.reconnecting ? chat.reconnect : undefined}
                repairHref={replyAction ? getModelRecoveryHref(replyAction) : undefined}
                regenerate={chat.regenerate}
                regenerateDisabled={chat.regenerateDisabled}
                artifactsById={inspector.artifactsById}
                selectedArtifactId={inspector.open ? inspector.selected?.id : undefined}
                flashedTurn={flashedTurn}
                onInspectArtifact={inspector.openArtifact}
                onLocateTurn={locateTurn}
              />
            ) : null}
            <div className="composer-wrap">
              {emptyDraft ? (
                agent ? (
                  <ProjectAgentStart
                    projectName={chat.draftProject?.name ?? agent.workspaceName}
                    badge={projectBadge}
                    scopePicker={scopePickerNode}
                  />
                ) : scopePickerNode ? (
                  <div className="welcome-start grid justify-items-center gap-2.5 text-center">
                    {scopePickerNode}
                    <h2
                      ref={welcome}
                      className="welcome-heading flex items-center justify-center gap-2.5 text-center font-medium max-[800px]:gap-2"
                    >
                      <BrandMark small={narrow} className="max-[800px]:size-6" />
                      <span>从哪里开始？</span>
                    </h2>
                  </div>
                ) : (
                  <h2
                    ref={welcome}
                    className="welcome-heading flex items-center justify-center gap-2.5 text-center font-medium max-[800px]:gap-2"
                  >
                    <BrandMark small={narrow} className="max-[800px]:size-6" />
                    <span>从哪里开始？</span>
                  </h2>
                )
              ) : null}
              <ChatComposer
                chat={chat}
                fieldRef={field}
                hidden={hidden}
                emptyDraft={emptyDraft}
                home={home}
                homeMode={homeMode}
                inputDisabled={inputDisabled}
                composerScope={composerScope}
                pendingArtifact={inspector.pendingArtifact}
                inspectorFocusedPending={inspectorFocusedPending}
                canUpgradeDockAutoEdit={canUpgradeDockAutoEdit}
                modelNotice={modelNotice}
                activeCarry={activeCarry}
                modelSettingsHref={modelSettingsHref}
                chatgptSettingsHref={chatgptSettingsHref}
                mcpSettingsHref={mcpSettingsHref}
                getModelRecoveryHref={getModelRecoveryHref}
                onInputFocus={() => welcome.current?.setAttribute('data-input-focused', '')}
                onLongDraftChange={setLongDraft}
                onInspectArtifact={inspector.openArtifact}
                onLocateTurn={locateTurn}
                onCarryDraft={(candidate) => {
                  setCarryCandidate(null)
                  void chat.carryDraftText(candidate.fromScope, candidate.text)
                }}
                onDismissCarry={() => setCarryCandidate(null)}
              />
            </div>
            {emptyDraft ? (
              <div className="starters-slot">
                {!writing ? (
                  <div
                    className="flex max-w-full flex-wrap justify-center gap-2 px-4"
                    aria-label={agent ? '项目快捷提问' : '灵感'}
                  >
                    {activeStarters.map(([label, prefix, Icon]) => (
                      <button
                        key={label}
                        type="button"
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1 text-sm font-medium text-foreground shadow-sm transition-[background-color,border-color,transform] duration-100 hover:border-input hover:bg-accent enabled:active:scale-[0.98] enabled:active:bg-foreground/10 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                        disabled={inputDisabled}
                        onClick={() => suggest(prefix)}
                      >
                        <Icon aria-hidden="true" />
                        {label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        {!emptyDraft ? (
          <ArtifactInspector
            open={inspector.open}
            narrow={inspector.narrow}
            widthPercent={inspector.widthPercent}
            maxWidthPercent={inspector.maxWidthPercent}
            artifacts={inspector.artifacts}
            selected={inspector.selected}
            diffLayout={inspector.diffLayout}
            recovering={chat.reconnecting ? run?.status : undefined}
            canUpgradeAutoEdit={canUpgradeSelectedAutoEdit}
            decideApproval={chat.decideApproval}
            onSelectArtifact={inspector.openArtifact}
            onChangeDiffLayout={inspector.setDiffLayout}
            onResizeWidth={inspector.setWidthPercent}
            onLocateTurn={locateTurn}
            onClose={inspector.close}
          />
        ) : null}
      </div>
    </main>
  )
}
