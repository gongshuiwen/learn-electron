import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  CircleHelp,
  FileSearch,
  FolderTree,
  Lightbulb,
  ListChecks,
  RefreshCw,
  Wrench,
} from 'lucide-react'
import type { Project } from '@/api'
import { BrandMark, Button, InlineBanner, Skeleton } from '@/components'
import { modelRecovery, type ModelRecoveryAction } from '@/features/models'
import {
  DiffFullscreenDialog,
  hasArtifactDiff,
  WorkspaceWorkbench,
  type WorkbenchController,
  type WorkbenchPreset,
  type WorkbenchQuoteRef,
  type WorkbenchView,
} from '@/features/workbench'
import { cn } from '@/lib'
import type { ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import { ProjectAgentStart } from './AgentActivity'
import { ChatComposer, type AvailabilityNotice, type DraftCarryCandidate } from './ChatComposer'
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
const modelRecoveryLabels: Record<ModelRecoveryAction['kind'], string> = {
  'open-settings': '打开设置',
  'check-connection': '检查连接',
  'check-authorization': '检查授权',
}

export function ChatPanel({
  chat,
  workbench,
  workbenchView,
  workbenchPreset,
  onChangeWorkbenchPreset,
  hidden = false,
  narrow = false,
  projectBadge,
  projectBadges,
  onSwitchDraftScope,
  modelSettingsHref,
  chatgptSettingsHref,
  mcpSettingsHref,
  acpSettingsHref,
  getModelRecoveryHref,
}: {
  chat: ChatController
  workbench: WorkbenchController
  workbenchView: WorkbenchView | null
  workbenchPreset?: WorkbenchPreset | undefined
  onChangeWorkbenchPreset?: ((next: WorkbenchPreset) => void) | undefined
  hidden?: boolean
  narrow?: boolean
  projectBadge?: ResolvedProjectBadge | undefined
  projectBadges?: ReadonlyMap<string, ResolvedProjectBadge> | undefined
  onSwitchDraftScope?: ((project?: Project) => void) | undefined
  modelSettingsHref: string
  chatgptSettingsHref?: string | undefined
  mcpSettingsHref?: string | undefined
  acpSettingsHref?: string | undefined
  getModelRecoveryHref: (action: ModelRecoveryAction) => string
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const welcome = useRef<HTMLHeadingElement>(null)
  const readingPositions = useRef(new Map<string, number>())
  const [longDraft, setLongDraft] = useState(false)
  const [inlineApprovalVisible, setInlineApprovalVisible] = useState(true)
  const [carryCandidate, setCarryCandidate] = useState<DraftCarryCandidate | null>(null)
  const [quoteBucket, setQuoteBucket] = useState<{ scope: string; items: WorkbenchQuoteRef[] }>({
    scope: '',
    items: [],
  })
  const [flash, setFlash] = useState<{ conversationId: string | null; turn: number } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(flashTimer.current), [])
  const flashedTurn = flash?.conversationId === chat.selectedId ? flash.turn : undefined

  const { snapshot, model, session, draft, setDraft, pending, loading } = chat
  const run = snapshot?.run
  const agent = chat.agent
  const recovery =
    session.agent.kind === 'pi' && model && !loading
      ? modelRecovery(model, snapshot?.conversation.binding, run)
      : null
  const replyAction = recovery?.replyAction
  const modelNotice = recovery?.notice
  const availabilityNotice: AvailabilityNotice | undefined = loading
    ? undefined
    : !session.ready && session.recoveryTarget === 'acp'
      ? {
          id: 'acp-availability',
          message: chat.selectedId
            ? `ACP 代理「${session.agent.label}」已停用或不可用，请在 ACP 设置中启用或另开对话。`
            : '当前草稿选择的 ACP 代理已停用或移除，请切换代理或前往 ACP 设置检查。',
          actionHref: acpSettingsHref,
          actionLabel: '打开 ACP 设置',
          ...(chat.selectedId
            ? {
                onStartOver: () =>
                  chat.openDraft(
                    agent
                      ? chat.projects.find((project) => project.id === agent.projectId)
                      : undefined,
                  ),
              }
            : {}),
        }
      : modelNotice
        ? {
            id: 'model-availability',
            message: modelNotice.message,
            ...(modelNotice.action
              ? {
                  actionHref: getModelRecoveryHref(modelNotice.action),
                  actionLabel: modelRecoveryLabels[modelNotice.action.kind],
                }
              : {}),
            ...(modelNotice.startOver
              ? { onStartOver: () => chat.openDraft(undefined, chat.selectedId ?? undefined) }
              : {}),
          }
        : undefined
  const emptyDraft = !loading && !snapshot?.messages.length
  const home = !agent && emptyDraft
  const writing = chat.files.length > 0 || (Boolean(draft) && longDraft)
  const homeMode = emptyDraft ? (writing ? 'writing' : 'welcome') : undefined
  const activeStarters = agent ? projectStarters : starters
  const inputDisabled = !chat.draftReady || loading || chat.sending

  const fullscreenActive = Boolean(
    !hidden && workbench.fullscreenOpen && hasArtifactDiff(workbench.selected),
  )
  const inspectorFocusedPending = workbench.focusedPending
  const activeApprovalId = workbench.pendingArtifact?.approvalId
  const previousFullscreenRef = useRef<{
    open: boolean
    approvalId: string | undefined
  }>({ open: false, approvalId: undefined })

  useLayoutEffect(() => {
    const previous = previousFullscreenRef.current
    previousFullscreenRef.current = {
      open: workbench.fullscreenOpen,
      approvalId: activeApprovalId,
    }
    if (
      !previous.open ||
      workbench.fullscreenOpen ||
      hidden ||
      !activeApprovalId ||
      previous.approvalId === activeApprovalId
    ) {
      return
    }
    // 非补丁类新审批关闭宽幅弹窗后，等待浮层焦点陷阱释放再聚焦工作台审阅项选择器。
    const frame = requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          '[data-slot="workspace-workbench"] [data-slot="inspector-file-trigger"], [data-slot="inspector-file-trigger"]',
        )
        ?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [hidden, activeApprovalId, workbench.fullscreenOpen])

  function suggest(prefix: string): void {
    if (!draft || activeStarters.some(([, starter]) => draft === starter)) setDraft(prefix)
    field.current?.focus()
    requestAnimationFrame(() => {
      const input = field.current
      if (input) input.setSelectionRange(input.value.length, input.value.length)
    })
  }

  function locateTurn(turnNumber: number): void {
    if (workbenchView === 'drawer') workbench.close()
    else if (workbenchView === 'focus') onChangeWorkbenchPreset?.('split')
    const targetConversationId = chat.selectedId
    requestAnimationFrame(() => {
      const target = document.getElementById(`turn-${turnNumber}`)
      target?.scrollIntoView({ behavior: allowMotion.matches ? 'smooth' : 'auto', block: 'start' })
      clearTimeout(flashTimer.current)
      setFlash({ conversationId: targetConversationId, turn: turnNumber })
      flashTimer.current = setTimeout(() => setFlash(null), 950)
    })
  }

  function jumpToPendingApproval(): void {
    if (workbenchView === 'drawer') workbench.close()
    else if (workbenchView === 'focus') onChangeWorkbenchPreset?.('split')
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>('[data-slot="process-inline-approval"]')
      if (card) {
        card.scrollIntoView({ behavior: allowMotion.matches ? 'smooth' : 'auto', block: 'center' })
        return
      }
      if (workbench.pendingArtifact) locateTurn(workbench.pendingArtifact.turnNumber)
    })
  }

  const currentDraftScope = agent ? `project:${agent.projectId}` : 'new'
  const composerScope = chat.selectedId ?? currentDraftScope
  const workbenchQuotes = quoteBucket.scope === composerScope ? quoteBucket.items : []

  function handleAddWorkbenchQuote(ref: WorkbenchQuoteRef): void {
    setQuoteBucket((current) => {
      const existing = current.scope === composerScope ? current.items : []
      const next = [...existing.filter((item) => item.id !== ref.id), ref].slice(-6)
      return { scope: composerScope, items: next }
    })
    if (workbenchView === 'focus') onChangeWorkbenchPreset?.('split')
    requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true })
    })
  }

  function handleRemoveWorkbenchQuote(id: string): void {
    setQuoteBucket((current) =>
      current.scope === composerScope
        ? { scope: composerScope, items: current.items.filter((item) => item.id !== id) }
        : current,
    )
  }

  function handleClearWorkbenchQuotes(): void {
    setQuoteBucket({ scope: composerScope, items: [] })
  }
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

  const welcomeHeading = (
    <h2
      ref={welcome}
      className={cn(
        'welcome-heading flex items-center justify-center text-center font-medium',
        narrow ? 'gap-2' : 'gap-2.5',
      )}
    >
      <BrandMark small={narrow} className={narrow ? 'size-6' : ''} />
      <span>从哪里开始？</span>
    </h2>
  )

  return (
    <main
      data-slot="chat-panel"
      className="chat-panel flex min-h-0 min-w-0 flex-1 flex-col"
      hidden={hidden}
      data-home={homeMode}
    >
      <div className={cn('flex min-h-0 min-w-0 flex-1 overflow-hidden', !narrow && 'pe-2 pb-2')}>
        <div
          data-slot="chat-primary"
          hidden={workbenchView === 'focus'}
          className={cn(
            '@container/chat-primary flex min-h-0 min-w-0 flex-1 flex-col bg-background',
            narrow
              ? 'forced-colors:border-t forced-colors:border-[CanvasText]'
              : 'workbench-surface shadow-2xs',
            workbenchView === 'focus' && 'hidden',
          )}
        >
          {chat.error ? (
            <InlineBanner
              kind="error"
              flush
              className="mx-auto flex w-full max-w-(--reading-width) flex-wrap items-center gap-2 border-0 bg-transparent px-4 py-2"
            >
              <span>{chat.error}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={chat.retry}
                className="px-1.5 font-normal text-primary-text underline underline-offset-2 hover:text-foreground focus-visible:text-foreground"
              >
                <RefreshCw aria-hidden="true" />
                重试
              </Button>
            </InlineBanner>
          ) : null}
          <div className="chat-body">
            {loading ? (
              <div
                className="mx-auto grid w-full max-w-(--reading-width) min-w-0 flex-1 content-start gap-3 px-(--reading-inset) pt-5 pb-4"
                role="status"
              >
                <span className="sr-only">正在载入对话…</span>
                <Skeleton
                  className="chat-skeleton-prompt h-11 w-[min(300px,72%)] justify-self-end"
                  aria-hidden="true"
                />
                <div className="grid gap-2" aria-hidden="true">
                  <Skeleton className="h-3.5 w-[92%]" />
                  <Skeleton className="h-3.5 w-[84%]" />
                  <Skeleton className="h-3.5 w-[62%]" />
                </div>
                <Skeleton className="mt-1 h-24 w-full rounded-lg" aria-hidden="true" />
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
                artifactsById={workbench.artifactsById}
                selectedArtifactId={workbench.open ? workbench.selected?.id : undefined}
                inspectorFocusedPending={inspectorFocusedPending}
                flashedTurn={flashedTurn}
                decideApproval={chat.decideApproval}
                onInspectArtifact={workbench.openArtifact}
                onLocateTurn={locateTurn}
                onPendingApprovalVisibilityChange={setInlineApprovalVisible}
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
                    {welcomeHeading}
                  </div>
                ) : (
                  welcomeHeading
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
                pendingArtifact={workbench.pendingArtifact}
                inspectorFocusedPending={inspectorFocusedPending}
                inlineApprovalVisible={inlineApprovalVisible}
                availabilityNotice={availabilityNotice}
                activeCarry={activeCarry}
                workbenchQuotes={workbenchQuotes}
                onRemoveWorkbenchQuote={handleRemoveWorkbenchQuote}
                onClearWorkbenchQuotes={handleClearWorkbenchQuotes}
                modelSettingsHref={modelSettingsHref}
                chatgptSettingsHref={chatgptSettingsHref}
                mcpSettingsHref={mcpSettingsHref}
                acpSettingsHref={acpSettingsHref}
                onInputFocus={() => welcome.current?.setAttribute('data-input-focused', '')}
                onLongDraftChange={setLongDraft}
                onInspectArtifact={workbench.openArtifact}
                onLocateTurn={locateTurn}
                onJumpToApproval={jumpToPendingApproval}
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
                      <Button
                        key={label}
                        variant="secondary"
                        className="h-auto min-h-8 rounded-full px-3.5 py-1 whitespace-normal transition-[color,background-color,transform] duration-100 enabled:active:scale-[0.98] enabled:active:bg-foreground/10 [&_svg]:text-muted-foreground"
                        disabled={inputDisabled}
                        onClick={() => suggest(prefix)}
                      >
                        <Icon aria-hidden="true" />
                        {label}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        {workbenchView && !(workbenchView === 'drawer' && fullscreenActive) ? (
          <WorkspaceWorkbench
            view={workbenchView}
            workbench={workbench}
            preset={workbenchPreset}
            recovering={chat.reconnecting ? run?.status : undefined}
            decideApproval={chat.decideApproval}
            onChangePreset={onChangeWorkbenchPreset}
            onLocateTurn={locateTurn}
            onQuote={handleAddWorkbenchQuote}
          />
        ) : null}
        {fullscreenActive && hasArtifactDiff(workbench.selected) ? (
          <DiffFullscreenDialog
            artifacts={workbench.reviewArtifacts}
            selected={workbench.selected}
            diffWrap={workbench.diffWrap}
            recovering={chat.reconnecting ? run?.status : undefined}
            decideApproval={chat.decideApproval}
            onSelectArtifact={workbench.openArtifact}
            onChangeDiffWrap={workbench.setDiffWrap}
            onClose={() => {
              workbench.closeFullscreen()
              if (workbenchView === 'drawer') workbench.close()
            }}
          />
        ) : null}
      </div>
    </main>
  )
}
