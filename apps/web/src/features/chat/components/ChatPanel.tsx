import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUp,
  CircleAlert,
  CircleHelp,
  FileSearch,
  FolderTree,
  Lightbulb,
  ListChecks,
  PanelRight,
  Plus,
  RefreshCw,
  Square,
  Wrench,
} from 'lucide-react'
import { httpConstraints, type Project } from '@/api'
import { BrandMark } from '@/components'
import {
  ModelPicker,
  modelRecovery,
  ThinkingLevelPicker,
  type ModelRecoveryAction,
} from '@/features/models'
import { pendingToolApproval } from '../run-events'
import { canUpgradeApprovalToAutoEdit } from '../state/execution-mode'
import type { ResolvedProjectBadge } from '../state/project-badges'
import type { ChatController } from '../state/use-chat'
import { useInspector } from '../state/use-inspector'
import { attachmentAccept } from '../storage/attachments'
import { ActionDock } from './ActionDock'
import { ProjectAgentStart } from './AgentActivity'
import { ArtifactInspector } from './ArtifactInspector'
import { AttachmentList } from './AttachmentList'
import { ConversationHeader } from './ConversationHeader'
import { DraftScopePicker } from './DraftScopePicker'
import { MessageList } from './MessageList'
import { PermissionPicker } from './PermissionPicker'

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

const modelRecoveryLabels: Record<ModelRecoveryAction['kind'], string> = {
  'open-settings': '打开设置',
  'check-connection': '检查连接',
  'check-authorization': '检查授权',
}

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
  onRevealProject,
  onSwitchDraftScope,
  modelSettingsHref,
  chatgptSettingsHref,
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
  onRevealProject?: ((projectId: string) => void) | undefined
  onSwitchDraftScope?: ((project?: Project) => void) | undefined
  modelSettingsHref: string
  chatgptSettingsHref?: string | undefined
  getModelRecoveryHref: (action: ModelRecoveryAction) => string
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const welcome = useRef<HTMLHeadingElement>(null)
  const workbenchRef = useRef<HTMLDivElement>(null)
  const firstMessage = useRef<{ form: HTMLFormElement; top: number | null } | null>(null)
  const readingPositions = useRef(new Map<string, number>())
  const [longDraft, setLongDraft] = useState(false)
  const [workbenchWidth, setWorkbenchWidth] = useState(0)
  const [carryCandidate, setCarryCandidate] = useState<{
    fromScope: string
    fromLabel: string
    targetScope: string
    text: string
  } | null>(null)
  const { snapshot, model, draft, setDraft, active, pending, loading } = chat
  const run = snapshot?.run
  const agent = chat.agent
  const binding = snapshot?.conversation.binding
  const hasHistory = Boolean(binding || snapshot?.messages.length)
  const modelLocked = Boolean(agent && hasHistory)
  const modelDisabled = loading || pending || active || modelLocked
  const modelDisabledReason = modelLocked
    ? '项目会话已绑定该模型，更换请新建对话'
    : active
      ? '生成期间不可切换模型'
      : undefined
  const thinkingDisabled = loading || pending || active || !model?.configured
  const thinkingDisabledReason = active
    ? '生成期间不可调整思考等级'
    : !model?.configured
      ? '当前模型不可用'
      : undefined
  const permissionDisabled = loading || pending || active
  const permissionDisabledReason = active ? '任务运行期间不可更改执行权限' : undefined
  const modelSwitchesToNewDraft = Boolean(chat.selectedId && !agent && hasHistory)
  const recovery = model && !loading ? modelRecovery(model, binding, run) : null
  const replyAction = recovery?.replyAction
  const modelNotice = recovery?.notice
  const emptyDraft = !loading && !snapshot?.messages.length
  const home = !agent && emptyDraft
  const writing = chat.files.length > 0 || (Boolean(draft) && longDraft)
  const homeMode = emptyDraft ? (writing ? 'writing' : 'welcome') : undefined
  const activeStarters = agent ? projectStarters : starters
  const inputDisabled = !chat.draftReady || loading || chat.sending
  const latestMessage = snapshot?.messages.at(-1)
  const hasPendingApproval = Boolean(pendingToolApproval(latestMessage))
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
  const docked = !emptyDraft && (Boolean(inspector.pendingArtifact) || chat.reconnecting)
  const dockTone = inspector.pendingArtifact
    ? inspectorFocusedPending && !chat.reconnecting
      ? 'quiet'
      : 'warning'
    : 'warning'
  const showInlineStop = !emptyDraft && active && !inspector.pendingArtifact && !chat.reconnecting
  const latestStep = latestMessage?.toolSteps?.at(-1)
  const commandRunning = Boolean(
    active && latestStep?.tool === 'run_command' && latestStep.status === 'applying',
  )
  const cancelling = run?.status === 'cancelling'
  const stopLabel = cancelling ? '正在停止' : commandRunning ? '停止任务' : '停止生成'
  const sendLabel = active ? (hasPendingApproval ? '直接改方案' : '插话发送') : '发送消息'
  const sendTitle = active
    ? chat.stepApplying
      ? '操作正在执行，请等待结束或先停止'
      : hasPendingApproval
        ? '直接发送以调整方案，并取代上方待审批操作'
        : '直接发送并打断当前生成'
    : 'Enter 发送，Shift + Enter 换行'
  const placeholder = home
    ? '写下问题或想法…'
    : emptyDraft && agent
      ? '问点关于这个项目的问题…'
      : chat.stepApplying
        ? '操作正在执行，请等待结束或先停止…'
        : hasPendingApproval
          ? inspectorFocusedPending
            ? '直接输入意见以调整方案，或在右侧审阅台批准…'
            : '直接输入意见以调整方案，或点击上方批准…'
          : active
            ? '直接输入补充或纠偏，发送后将立即切入新指令…'
            : '发消息…'
  const describedBy =
    [
      modelNotice ? 'model-availability' : '',
      chat.attachmentsUnsupported ? 'attachment-availability' : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined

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

  useEffect(() => {
    const input = field.current
    if (!input) return

    // A textarea can match :focus-visible even when clicked.
    let fromPointer = false
    const markFocus = () => {
      input.toggleAttribute('data-pointer-focus', fromPointer)
      welcome.current?.setAttribute('data-input-focused', '')
    }
    const rememberPointer = (event: PointerEvent) => {
      fromPointer = true
      if (event.target === input) markFocus()
    }
    const rememberKeyboard = () => {
      fromPointer = false
    }
    input.addEventListener('focus', markFocus)
    document.addEventListener('pointerdown', rememberPointer, true)
    document.addEventListener('keydown', rememberKeyboard, true)
    return () => {
      input.removeEventListener('focus', markFocus)
      document.removeEventListener('pointerdown', rememberPointer, true)
      document.removeEventListener('keydown', rememberKeyboard, true)
    }
  }, [])

  useEffect(() => {
    const input = field.current
    if (!emptyDraft || !input) return
    const observer = new ResizeObserver(() => {
      if (input.clientHeight) {
        const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight)
        setLongDraft(input.clientHeight > 3 * lineHeight + 1)
      }
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [emptyDraft])

  useLayoutEffect(() => {
    const origin = firstMessage.current
    if (!origin || !snapshot?.messages.length || inputDisabled) return
    firstMessage.current = null
    if (hidden || !origin.form.isConnected) return
    if (document.activeElement === document.body) field.current?.focus({ preventScroll: true })
    if (origin.top === null || !allowMotion.matches) return

    const distance = origin.top - origin.form.getBoundingClientRect().top
    if (Math.abs(distance) > 1)
      origin.form.animate([{ transform: `translateY(${distance}px)` }, { transform: 'none' }], {
        duration: 220,
        easing: 'ease-out',
      })
  }, [hidden, inputDisabled, snapshot?.messages.length])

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
    requestAnimationFrame(() => {
      const target = document.getElementById(`turn-${turnNumber}`)
      target?.scrollIntoView({ behavior: allowMotion.matches ? 'smooth' : 'auto', block: 'start' })
    })
  }

  const inspectorToggle =
    !emptyDraft && inspector.artifacts.length > 0 ? (
      <button
        type="button"
        className="inspector-toggle"
        aria-expanded={inspector.open}
        aria-label={inspector.open ? '收起随行审阅台' : '展开随行审阅台'}
        onClick={inspector.toggle}
      >
        <PanelRight aria-hidden="true" />
        <span>审阅台 ({inspector.artifacts.length})</span>
        {inspector.pendingArtifact ? (
          <span className="inspector-toggle-dot" aria-hidden="true" />
        ) : null}
      </button>
    ) : null

  const currentDraftScope = agent ? `project:${agent.projectId}` : 'new'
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

  const headerAction = inspectorToggle ?? undefined

  return (
    <main className="chat-panel main-panel" hidden={hidden} data-home={homeMode}>
      <div ref={workbenchRef} className="chat-workbench">
        <div className="chat-primary">
          <ConversationHeader
            key={hidden ? 'settings' : (chat.selectedId ?? 'home')}
            chat={chat}
            narrow={narrow}
            sidebarToggle={sidebarToggle}
            leadingAction={headerLeading}
            headerAction={headerAction}
            home={home}
            showProjectContext={showProjectContext}
            projectName={projectName}
            projectBadge={projectBadge}
            onRevealProject={onRevealProject}
          />
          {chat.error ? (
            <div className="notice-error" role="alert">
              <span>{chat.error}</span>
              <button type="button" onClick={chat.retry} className="recovery-action">
                <RefreshCw aria-hidden="true" />
                重试
              </button>
            </div>
          ) : null}
          <div className="chat-body">
            {loading ? (
              <div className="chat-empty" role="status">
                <span className="loading-dot" />
                正在载入对话…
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
                onInspectArtifact={inspector.openArtifact}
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
                  <div className="welcome-start">
                    {scopePickerNode}
                    <h2 ref={welcome} className="welcome-heading">
                      <BrandMark small={narrow} />
                      <span>从哪里开始？</span>
                    </h2>
                  </div>
                ) : (
                  <h2 ref={welcome} className="welcome-heading">
                    <BrandMark small={narrow} />
                    <span>从哪里开始？</span>
                  </h2>
                )
              ) : null}
              <form
                className="composer"
                data-docked={docked || undefined}
                data-dock-tone={docked ? dockTone : undefined}
                onSubmit={(event) => {
                  event.preventDefault()
                  const form = event.currentTarget
                  const origin =
                    emptyDraft && chat.canSend
                      ? { form, top: allowMotion.matches ? form.getBoundingClientRect().top : null }
                      : null
                  if (origin) firstMessage.current = origin
                  const sending = chat.send()
                  if (origin)
                    void sending.then((sent) => {
                      if (!sent && firstMessage.current === origin) firstMessage.current = null
                    })
                  field.current?.focus({ preventScroll: true })
                }}
              >
                {docked ? (
                  <ActionDock
                    active={active}
                    run={run}
                    latestMessage={latestMessage}
                    pendingArtifact={inspector.pendingArtifact}
                    inspectorOpen={inspectorFocusedPending}
                    reconnecting={chat.reconnecting}
                    cancelDisabled={pending}
                    canUpgradeAutoEdit={canUpgradeDockAutoEdit}
                    decideApproval={chat.decideApproval}
                    onCancel={() => void chat.cancel()}
                    onReconnect={() => chat.reconnect()}
                    onInspectArtifact={inspector.openArtifact}
                    onLocateTurn={locateTurn}
                  />
                ) : null}
                <div className="composer-body">
                  <label className="sr-only" htmlFor="message">
                    发送消息
                  </label>
                  {!agent ? (
                    <input
                      ref={picker}
                      type="file"
                      accept={attachmentAccept}
                      multiple
                      hidden
                      aria-label="选择附件"
                      onChange={(event) => {
                        const { files } = event.currentTarget
                        if (files?.length) chat.addFiles(files)
                        event.currentTarget.value = ''
                        field.current?.focus({ preventScroll: true })
                      }}
                    />
                  ) : null}
                  <div className="composer-draft">
                    {!agent ? (
                      <AttachmentList
                        files={chat.files.map(({ file }) => file)}
                        disabled={inputDisabled}
                        onRemove={(index) => {
                          chat.removeFile(index)
                          field.current?.focus({ preventScroll: true })
                        }}
                      />
                    ) : null}
                    <textarea
                      ref={field}
                      id="message"
                      rows={1}
                      maxLength={httpConstraints.StartRunRequest.message['x-utf16-maxLength']}
                      value={draft}
                      placeholder={placeholder}
                      aria-describedby={describedBy}
                      disabled={inputDisabled}
                      onChange={(event) => setDraft(event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (
                          event.key === 'Enter' &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault()
                          event.currentTarget.form?.requestSubmit()
                        }
                      }}
                    />
                  </div>
                  <div className="composer-bottom">
                    {!agent ? (
                      <button
                        className="icon-button composer-attach"
                        type="button"
                        aria-label="添加附件"
                        title="添加 UTF-8 文本、PNG 或 JPEG"
                        disabled={inputDisabled}
                        onClick={() => picker.current?.click()}
                      >
                        <Plus aria-hidden="true" />
                      </button>
                    ) : chat.executionMode ? (
                      <PermissionPicker
                        key={hidden ? 'settings' : (chat.selectedId ?? agent.projectId)}
                        value={chat.executionMode}
                        supportedModes={chat.supportedExecutionModes}
                        disabled={permissionDisabled}
                        disabledReason={permissionDisabledReason}
                        placement={homeMode === 'welcome' ? 'down' : 'up'}
                        onChange={chat.setExecutionMode}
                      />
                    ) : null}
                    <div className="composer-actions">
                      {chat.meta?.engine === 'pi' ? (
                        <>
                          <ModelPicker
                            key={hidden ? 'settings' : chat.selectedId}
                            model={model}
                            settingsHref={modelSettingsHref}
                            chatgptSettingsHref={chatgptSettingsHref}
                            disabled={modelDisabled}
                            locked={modelLocked}
                            disabledReason={modelDisabledReason}
                            opensNewDraft={modelSwitchesToNewDraft}
                            hasImageAttachments={chat.files.some(
                              ({ mimeType }) => mimeType !== 'text/plain',
                            )}
                            conversations={chat.conversations}
                            recentModelKeys={chat.recentModelKeys}
                            placement={homeMode === 'welcome' ? 'down' : 'up'}
                            onSelect={chat.chooseModel}
                          />
                          {chat.thinkingLevel ? (
                            <ThinkingLevelPicker
                              levels={chat.thinkingLevels}
                              value={chat.thinkingLevel}
                              disabled={thinkingDisabled}
                              disabledReason={thinkingDisabledReason}
                              placement={homeMode === 'welcome' ? 'down' : 'up'}
                              onChange={chat.setThinkingLevel}
                            />
                          ) : null}
                        </>
                      ) : null}
                      {chat.canDirectFollowUp ? (
                        <span className="composer-direct-hint" aria-hidden="true">
                          直接追问
                        </span>
                      ) : null}
                      {showInlineStop ? (
                        <button
                          type="button"
                          className="composer-stop-button"
                          aria-label={stopLabel}
                          title={stopLabel}
                          disabled={pending || cancelling}
                          onClick={() => void chat.cancel()}
                        >
                          <Square className="size-3" aria-hidden="true" />
                          <span>{stopLabel}</span>
                        </button>
                      ) : null}
                      <button
                        className="send-button"
                        type="submit"
                        disabled={!chat.canSend}
                        aria-label={sendLabel}
                        title={sendTitle}
                      >
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {activeCarry ? (
                    <div className="composer-recovery composer-carry">
                      <span className="composer-recovery-message" role="status">
                        <span>{`已保留刚才在「${activeCarry.fromLabel}」输入的文字`}</span>
                      </span>
                      <div className="composer-recovery-actions">
                        <button
                          type="button"
                          className="composer-recovery-action"
                          disabled={inputDisabled}
                          onClick={() => {
                            const candidate = activeCarry
                            setCarryCandidate(null)
                            void chat.carryDraftText(candidate.fromScope, candidate.text)
                            field.current?.focus({ preventScroll: true })
                          }}
                        >
                          带入此空间
                        </button>
                        <button
                          type="button"
                          className="composer-recovery-action composer-carry-dismiss"
                          onClick={() => setCarryCandidate(null)}
                        >
                          忽略
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {chat.attachmentsUnsupported ? (
                    <div className="composer-recovery">
                      <span
                        id="attachment-availability"
                        className="composer-recovery-message"
                        role="status"
                      >
                        <CircleAlert aria-hidden="true" />
                        <span>当前模型不支持图片附件，请移除图片或换一个支持图片的模型。</span>
                      </span>
                    </div>
                  ) : null}
                  {modelNotice ? (
                    <div className="composer-recovery">
                      <span
                        id="model-availability"
                        className="composer-recovery-message"
                        role="status"
                      >
                        <CircleAlert aria-hidden="true" />
                        <span>{modelNotice.message}</span>
                      </span>
                      <div className="composer-recovery-actions">
                        {modelNotice.action ? (
                          <a
                            className="composer-recovery-action"
                            href={getModelRecoveryHref(modelNotice.action)}
                          >
                            {modelRecoveryLabels[modelNotice.action.kind]}
                          </a>
                        ) : null}
                        {modelNotice.startOver ? (
                          <button
                            type="button"
                            className="composer-recovery-action"
                            disabled={pending || active}
                            onClick={() => chat.openDraft(undefined, chat.selectedId ?? undefined)}
                          >
                            另开对话
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              </form>
            </div>
            {emptyDraft ? (
              <div className="starters-slot">
                {!writing ? (
                  <div className="starters" aria-label={agent ? '项目快捷提问' : '灵感'}>
                    {activeStarters.map(([label, prefix, Icon]) => (
                      <button
                        key={label}
                        type="button"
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
