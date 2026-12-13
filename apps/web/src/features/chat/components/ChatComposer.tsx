import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowUp,
  CircleAlert,
  CornerDownLeft,
  FileCode2,
  GitCompareArrows,
  Info,
  Maximize2,
  Minimize2,
  Plus,
  Square,
  Terminal,
  Upload,
  X,
} from 'lucide-react'
import { httpConstraints } from '@/api'
import { Button, buttonVariants, Separator, Spinner, StatusBadge, Toggle } from '@/components'
import { cn, normalizeAgentId } from '@/lib'
import { AcpAgentPicker, AcpConfigPickers } from '@/features/acp'
import { McpPicker } from '@/features/mcp'
import { ModelPicker, ThinkingLevelPicker } from '@/features/models'
import {
  composeMessageWithWorkbenchQuotes,
  type SessionArtifact,
  type WorkbenchQuoteRef,
} from '@/features/workbench'
import { pendingToolApproval } from '../run-events'
import type { ChatController } from '../state/use-chat'
import { attachmentAccept } from '../storage/attachments'
import { ActionDock } from './ActionDock'
import { AttachmentList } from './AttachmentList'
import { PermissionPicker } from './PermissionPicker'

const allowMotion = window.matchMedia('(prefers-reduced-motion: no-preference)')
const maxMessageLength = httpConstraints.StartRunRequest.message['x-utf16-maxLength']
const charCounterWarnThreshold = Math.floor(maxMessageLength * 0.8)
const charCounterDangerThreshold = Math.floor(maxMessageLength * 0.95)
const maxAttachmentCount = httpConstraints.StartRunRequest.attachments.maxItems

function hasFilesTransfer(dataTransfer: DataTransfer | null): boolean {
  return Boolean(dataTransfer && Array.from(dataTransfer.types).includes('Files'))
}

export interface AvailabilityNotice {
  id: 'model-availability' | 'acp-availability'
  message: string
  actionHref?: string | undefined
  actionLabel?: string | undefined
  onStartOver?: (() => void) | undefined
}

export interface DraftCarryCandidate {
  fromScope: string
  fromLabel: string
  targetScope: string
  text: string
}

const composerTrayClass =
  'composer-tray flex cursor-default flex-wrap items-center gap-2 px-3 py-[7px] text-sm leading-[1.45]'
const composerTrayBodyClass =
  'flex min-w-0 flex-[1_1_160px] items-center gap-[7px] wrap-anywhere [&_svg]:size-4 [&_svg]:shrink-0'
const composerTrayActionClass = 'rounded-full px-2.5'

export function ChatComposer({
  chat,
  fieldRef,
  hidden,
  emptyDraft,
  home,
  homeMode,
  inputDisabled,
  composerScope,
  pendingArtifact,
  inspectorFocusedPending,
  inlineApprovalVisible,
  availabilityNotice,
  activeCarry,
  workbenchQuotes = [],
  onRemoveWorkbenchQuote,
  onClearWorkbenchQuotes,
  modelSettingsHref,
  chatgptSettingsHref,
  mcpSettingsHref,
  acpSettingsHref,
  onInputFocus,
  onLongDraftChange,
  onInspectArtifact,
  onLocateTurn,
  onJumpToApproval,
  onCarryDraft,
  onDismissCarry,
}: {
  chat: ChatController
  fieldRef: RefObject<HTMLTextAreaElement | null>
  hidden: boolean
  emptyDraft: boolean
  home: boolean
  homeMode: 'welcome' | 'writing' | undefined
  inputDisabled: boolean
  composerScope: string
  pendingArtifact: SessionArtifact | undefined
  inspectorFocusedPending: boolean
  inlineApprovalVisible?: boolean | undefined
  availabilityNotice?: AvailabilityNotice | undefined
  activeCarry: DraftCarryCandidate | null
  workbenchQuotes?: readonly WorkbenchQuoteRef[] | undefined
  onRemoveWorkbenchQuote?: ((id: string) => void) | undefined
  onClearWorkbenchQuotes?: (() => void) | undefined
  modelSettingsHref: string
  chatgptSettingsHref?: string | undefined
  mcpSettingsHref?: string | undefined
  acpSettingsHref?: string | undefined
  onInputFocus: () => void
  onLongDraftChange: (long: boolean) => void
  onInspectArtifact: (id: string) => void
  onLocateTurn: (turnNumber: number) => void
  onJumpToApproval?: (() => void) | undefined
  onCarryDraft: (candidate: DraftCarryCandidate) => void
  onDismissCarry: () => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const firstMessage = useRef<{ form: HTMLFormElement; top: number | null } | null>(null)
  const dragDepth = useRef(0)
  const [expandableDraft, setExpandableDraft] = useState(false)
  const [expandedScope, setExpandedScope] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const { snapshot, model, session, draft, setDraft, active, pending, loading } = chat
  const run = snapshot?.run
  const agent = chat.agent
  const isAcpSession = session.agent.kind === 'acp'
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
  const mcpDisabled = loading || pending || active
  const mcpDisabledReason = active ? '任务运行期间不可更改 MCP 配置' : undefined
  const modelSwitchesToNewDraft = Boolean(chat.selectedId && !agent && hasHistory)

  const latestMessage = snapshot?.messages.at(-1)
  const hasPendingApproval = Boolean(pendingToolApproval(latestMessage))
  const docked = !emptyDraft && (Boolean(pendingArtifact) || chat.reconnecting)

  const showInlineStop = !emptyDraft && active && !pendingArtifact && !chat.reconnecting
  const composedMessage = workbenchQuotes.length
    ? composeMessageWithWorkbenchQuotes(workbenchQuotes, draft)
    : draft
  const hasDraftPayload = Boolean(draft.trim() || chat.files.length || workbenchQuotes.length > 0)
  // 请求确认前草稿或审批状态可能先变化，沿用提交时的按钮宽度。
  const [submittedSteer, setSubmittedSteer] = useState<string | null>(null)
  const steerLabel = chat.sending
    ? submittedSteer
    : active && hasDraftPayload
      ? hasPendingApproval
        ? '改方案'
        : '插话'
      : null
  const showStopButton = showInlineStop && !chat.sending
  const showPrimaryStop = showStopButton && !hasDraftPayload
  const commandRunning = Boolean(
    active &&
    latestMessage?.toolSteps?.some(
      (step) => step.tool === 'run_command' && step.status === 'applying',
    ),
  )
  const cancelling = run?.status === 'cancelling'
  const stopLabel = cancelling ? '正在停止' : commandRunning ? '停止任务' : '停止生成'
  const sendLabel = active ? (hasPendingApproval ? '直接改方案' : '插话发送') : '发送消息'
  const sendTitle = chat.sending
    ? '正在发送…'
    : active
      ? hasPendingApproval
        ? '直接发送以调整方案，并取代上方待审批操作'
        : '直接发送以中止当前轮次并开启新轮次'
      : 'Enter 发送，Shift + Enter 换行（支持 Ctrl/⌘ + Enter）'
  const sendButtonMode = chat.sending ? 'sending' : steerLabel ? 'steer' : undefined
  const draftLength = composedMessage.length
  const overMaxLength = draftLength > maxMessageLength
  const effectiveCanSend = Boolean(hasDraftPayload && chat.canSendPayload && !overMaxLength)
  const showCharCounter = draftLength >= charCounterWarnThreshold
  const charCounterTone = draftLength >= charCounterDangerThreshold ? 'danger' : 'warning'
  const expandedDraft = Boolean(draft) && expandedScope === composerScope
  const showExpandButton = Boolean(draft) && (expandableDraft || expandedDraft)
  const hasModelControls = chat.meta?.engine === 'pi' && !isAcpSession
  const showAcpPicker = Boolean(
    agent &&
    acpSettingsHref &&
    ((chat.selectedId && isAcpSession) || (!chat.selectedId && chat.acpEnabled)),
  )
  const acpLocked = Boolean(chat.selectedId && isAcpSession)
  const acpDisabled = loading || pending || active || acpLocked
  const acpDisabledReason = acpLocked
    ? '项目会话已绑定该 ACP 代理，更换请新建对话'
    : active
      ? '生成期间不可切换执行代理'
      : undefined
  const acpConfigDisabled = loading || pending || active || !session.ready
  const acpConfigDisabledReason = active
    ? '任务运行期间不可更改 ACP 会话配置'
    : !session.ready
      ? '当前 ACP 代理不可用'
      : undefined
  const showThinkingPicker = Boolean(chat.thinkingLevel && chat.thinkingLevels.length > 1)
  const hasDraftAttachments = !agent && chat.files.length > 0

  const placeholder = home
    ? '写下问题或想法…'
    : emptyDraft && agent
      ? '问点关于这个项目的问题…'
      : hasPendingApproval
        ? inspectorFocusedPending
          ? '直接输入意见以调整方案，或在右侧工作台批准…'
          : '直接输入意见以调整方案，或点击上方批准…'
        : active
          ? '直接输入补充或纠偏，发送后将中止当前轮次并开启新轮次…'
          : '发消息…'
  const describedBy =
    [availabilityNotice?.id ?? '', chat.attachmentsUnsupported ? 'attachment-availability' : '']
      .filter(Boolean)
      .join(' ') || undefined

  const notifyInputFocus = useEffectEvent(onInputFocus)
  const syncTextareaMetrics = useEffectEvent(() => {
    const input = fieldRef.current
    if (!input?.clientHeight) return
    const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight)
    if (!Number.isFinite(lineHeight) || lineHeight <= 0) return
    if (emptyDraft) onLongDraftChange(input.clientHeight > 3 * lineHeight + 1)
    setExpandableDraft(
      input.scrollHeight > 5 * lineHeight + 2 || input.scrollHeight > input.clientHeight + 2,
    )
  })

  useEffect(() => {
    const input = fieldRef.current
    if (!input) return

    // A textarea can match :focus-visible even when clicked.
    let fromPointer = false
    const markFocus = () => {
      input.toggleAttribute('data-pointer-focus', fromPointer)
      notifyInputFocus()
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
  }, [fieldRef])

  // Mount ResizeObserver once per textarea lifecycle; re-measure lightly when draft/layout changes.
  useEffect(() => {
    const input = fieldRef.current
    if (!input) return
    const observer = new ResizeObserver(() => syncTextareaMetrics())
    observer.observe(input)
    return () => observer.disconnect()
  }, [fieldRef])

  useEffect(() => {
    syncTextareaMetrics()
  }, [emptyDraft, draft, expandedDraft])

  useLayoutEffect(() => {
    const origin = firstMessage.current
    if (!origin || !snapshot?.messages.length || inputDisabled) return
    firstMessage.current = null
    if (hidden || !origin.form.isConnected) return
    if (document.activeElement === document.body) fieldRef.current?.focus({ preventScroll: true })
    if (origin.top === null || !allowMotion.matches) return

    const distance = origin.top - origin.form.getBoundingClientRect().top
    if (Math.abs(distance) > 1)
      origin.form.animate([{ transform: `translateY(${distance}px)` }, { transform: 'none' }], {
        duration: 220,
        easing: 'ease-out',
      })
  }, [fieldRef, hidden, inputDisabled, snapshot?.messages.length])

  return (
    <div className="composer-cluster">
      {docked ? (
        <ActionDock
          active={active}
          run={run}
          latestMessage={latestMessage}
          pendingArtifact={pendingArtifact}
          inspectorOpen={inspectorFocusedPending}
          inlineApprovalVisible={inlineApprovalVisible}
          reconnecting={chat.reconnecting}
          cancelDisabled={pending}
          onCancel={() => void chat.cancel()}
          onReconnect={() => chat.reconnect()}
          onInspectArtifact={onInspectArtifact}
          onLocateTurn={onLocateTurn}
          onJumpToApproval={onJumpToApproval}
        />
      ) : null}
      {activeCarry ? (
        <div
          className={`${composerTrayClass} border-primary-text/25 bg-primary-soft text-foreground`}
          data-tone="action"
        >
          <span className={composerTrayBodyClass} role="status">
            <span>{`已保留刚才在「${activeCarry.fromLabel}」输入的文字`}</span>
          </span>
          <div className="ms-auto flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className={cn(composerTrayActionClass, 'text-primary-text hover:text-primary-text')}
              disabled={inputDisabled}
              onClick={() => {
                onCarryDraft(activeCarry)
                fieldRef.current?.focus({ preventScroll: true })
              }}
            >
              带入此空间
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={cn(composerTrayActionClass, 'text-muted-foreground hover:text-foreground')}
              onClick={onDismissCarry}
            >
              忽略
            </Button>
          </div>
        </div>
      ) : null}
      {chat.attachmentsUnsupported ? (
        <div
          className={`${composerTrayClass} border-destructive-border bg-destructive-soft text-destructive-text`}
          data-tone="danger"
        >
          <span id="attachment-availability" className={composerTrayBodyClass} role="status">
            <CircleAlert aria-hidden="true" />
            <span>当前模型不支持图片附件，请移除图片或换一个支持图片的模型。</span>
          </span>
        </div>
      ) : null}
      {availabilityNotice ? (
        <div className={`${composerTrayClass} text-muted-foreground`} data-tone="neutral">
          <span id={availabilityNotice.id} className={composerTrayBodyClass} role="status">
            <CircleAlert aria-hidden="true" />
            <span>{availabilityNotice.message}</span>
          </span>
          <div className="ms-auto flex shrink-0 items-center gap-1">
            {availabilityNotice.actionHref && availabilityNotice.actionLabel ? (
              <a
                className={buttonVariants({
                  variant: 'ghost',
                  size: 'sm',
                  className: cn(
                    composerTrayActionClass,
                    'text-muted-foreground hover:text-foreground',
                  ),
                })}
                href={availabilityNotice.actionHref}
              >
                {availabilityNotice.actionLabel}
              </a>
            ) : null}
            {availabilityNotice.onStartOver ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cn(
                  composerTrayActionClass,
                  'text-muted-foreground hover:text-foreground',
                )}
                disabled={pending || active}
                onClick={availabilityNotice.onStartOver}
              >
                另开对话
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      <form
        className="composer"
        data-drag-over={dragOver || undefined}
        data-drag-blocked={agent ? 'true' : undefined}
        onMouseDown={(event) => {
          if (event.button !== 0 || inputDisabled) return
          const target = event.target as HTMLElement | null
          // 忽略经 React Portal 从输入栏浮层（模型 / MCP / 权限等选择器）冒泡而来的合成事件
          if (!target || !event.currentTarget.contains(target)) return
          if (
            target.closest(
              'textarea, input, button, a, summary, select, [role="checkbox"], [role="switch"], .attachment-chip',
            )
          )
            return
          event.preventDefault()
          fieldRef.current?.focus({ preventScroll: true })
        }}
        onDragEnter={(event) => {
          if (inputDisabled || !hasFilesTransfer(event.dataTransfer)) return
          event.preventDefault()
          dragDepth.current += 1
          setDragOver(true)
        }}
        onDragOver={(event) => {
          if (inputDisabled || !hasFilesTransfer(event.dataTransfer)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = agent ? 'none' : 'copy'
        }}
        onDragLeave={() => {
          if (dragDepth.current <= 0) return
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setDragOver(false)
        }}
        onDrop={(event) => {
          if (!hasFilesTransfer(event.dataTransfer)) return
          event.preventDefault()
          dragDepth.current = 0
          setDragOver(false)
          if (agent || inputDisabled) return
          if (event.dataTransfer.files?.length) {
            chat.addFiles(event.dataTransfer.files, { deduplicate: 'rename' })
            fieldRef.current?.focus({ preventScroll: true })
          }
        }}
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const origin =
            emptyDraft && effectiveCanSend
              ? { form, top: allowMotion.matches ? form.getBoundingClientRect().top : null }
              : null
          if (origin) firstMessage.current = origin
          if (effectiveCanSend) setSubmittedSteer(steerLabel)
          const sending = chat.send(workbenchQuotes.length ? composedMessage : undefined)
          void sending.then((sent) => {
            if (sent && workbenchQuotes.length) onClearWorkbenchQuotes?.()
            if (!sent && origin && firstMessage.current === origin) firstMessage.current = null
          })
          fieldRef.current?.focus({ preventScroll: true })
        }}
      >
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
                fieldRef.current?.focus({ preventScroll: true })
              }}
            />
          ) : null}
          <div
            className="composer-draft flex min-w-0 flex-col text-base leading-[1.6]"
            data-expanded={expandedDraft || undefined}
          >
            {hasDraftAttachments ? (
              <div className="composer-attachments-row mb-2 flex min-w-0 shrink-0 cursor-default items-center gap-2">
                <AttachmentList
                  files={chat.files.map(({ id, file, mimeType }) => ({
                    id,
                    name: file.name,
                    size: file.size,
                    mimeType,
                    file,
                  }))}
                  disabled={inputDisabled}
                  imagesUnsupported={chat.attachmentsUnsupported}
                  onRemove={(index) => {
                    chat.removeFile(index)
                    fieldRef.current?.focus({ preventScroll: true })
                  }}
                />
                <StatusBadge
                  className="me-1 font-mono select-none"
                  aria-hidden="true"
                  title={`已选 ${chat.files.length} / 最多 ${maxAttachmentCount} 个附件`}
                >
                  {`${chat.files.length}/${maxAttachmentCount}`}
                </StatusBadge>
              </div>
            ) : null}
            {workbenchQuotes.length > 0 ? (
              <div
                data-slot="composer-workbench-quotes"
                className="mb-1.5 flex min-w-0 shrink-0 flex-wrap items-center gap-1.5"
                aria-label="已引用的工作台上下文"
              >
                {workbenchQuotes.map((quote) => (
                  <span
                    key={quote.id}
                    className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-md border border-border bg-secondary px-2 py-0.5 font-mono text-xs leading-5 text-foreground"
                    title={quote.path}
                  >
                    {quote.kind === 'diff' ? (
                      <GitCompareArrows
                        className="size-3 shrink-0 text-primary-text"
                        aria-hidden="true"
                      />
                    ) : quote.kind === 'output' ? (
                      <Terminal
                        className="size-3 shrink-0 text-destructive-text"
                        aria-hidden="true"
                      />
                    ) : (
                      <FileCode2 className="size-3 shrink-0 text-primary-text" aria-hidden="true" />
                    )}
                    <span className="min-w-0 truncate">{quote.label}</span>
                    {onRemoveWorkbenchQuote ? (
                      <button
                        type="button"
                        className="ms-0.5 grid size-4 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                        aria-label={`移除引用 ${quote.label}`}
                        onClick={() => onRemoveWorkbenchQuote(quote.id)}
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="relative min-w-0">
              <textarea
                ref={fieldRef}
                id="message"
                className="scroll-fade-y"
                rows={1}
                maxLength={maxMessageLength}
                value={draft}
                placeholder={placeholder}
                aria-describedby={describedBy}
                disabled={inputDisabled}
                onChange={(event) => setDraft(event.currentTarget.value)}
                onPaste={(event) => {
                  if (agent || inputDisabled) return
                  const clipboardFiles = event.clipboardData?.files
                  if (!clipboardFiles?.length) return
                  event.preventDefault()
                  chat.addFiles(clipboardFiles, { deduplicate: 'rename' })
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && expandedDraft) {
                    event.preventDefault()
                    setExpandedScope(null)
                    return
                  }
                  if (event.key !== 'Enter') return
                  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                    return
                  }
                  if (!event.shiftKey) {
                    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }}
              />
            </div>
          </div>
          <div className="composer-bottom">
            <div className="flex min-w-0 flex-[1_1_176px] items-center gap-1 composer-compact:gap-0.5">
              {!agent ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="composer-attach size-(--composer-control-size) rounded-full bg-accent text-foreground enabled:hover:bg-foreground/10 enabled:active:bg-foreground/10 [&_svg]:size-4"
                  aria-label="添加附件"
                  title="添加 UTF-8 文本、PNG 或 JPEG（支持粘贴截图或直接拖入）"
                  disabled={inputDisabled}
                  onClick={() => picker.current?.click()}
                >
                  <Plus aria-hidden="true" />
                </Button>
              ) : chat.executionMode ? (
                <PermissionPicker
                  key={hidden ? 'settings' : (chat.selectedId ?? agent.projectId)}
                  value={chat.executionMode}
                  projectDefaultMode={chat.projectDefaultExecutionMode}
                  supportedModes={chat.supportedExecutionModes}
                  approvalModel={session.capabilities.approvalModel}
                  disabled={permissionDisabled}
                  disabledReason={permissionDisabledReason}
                  placement={homeMode === 'welcome' ? 'down' : 'up'}
                  onChange={chat.setExecutionMode}
                />
              ) : null}
              {showAcpPicker && acpSettingsHref ? (
                <AcpAgentPicker
                  key={`acp:${hidden ? 'settings' : (chat.selectedId ?? agent?.projectId ?? 'new')}`}
                  profiles={chat.acpProfiles}
                  selectedAgentId={normalizeAgentId(session.agent.id)}
                  projectDefaultAgentId={chat.projectDefaultAgentId}
                  fallbackLabel={isAcpSession ? session.agent.label : undefined}
                  disabled={acpDisabled}
                  locked={acpLocked}
                  disabledReason={acpDisabledReason}
                  settingsHref={acpSettingsHref}
                  placement={homeMode === 'welcome' ? 'down' : 'up'}
                  isPending={chat.acpProfilesPending}
                  isError={chat.acpProfilesError}
                  onChange={chat.setAgentId}
                />
              ) : null}
              {isAcpSession && chat.sessionOptions.length > 0 ? (
                <AcpConfigPickers
                  options={chat.sessionOptions}
                  disabled={acpConfigDisabled}
                  disabledReason={acpConfigDisabledReason}
                  placement={homeMode === 'welcome' ? 'down' : 'up'}
                  onChange={(optionId, value) => void chat.setSessionOption(optionId, value)}
                />
              ) : null}
              {hasModelControls ? (
                <div className="composer-model-duo">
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
                    hideChevron={showThinkingPicker}
                    onSelect={chat.chooseModel}
                  />
                  {showThinkingPicker && chat.thinkingLevel ? (
                    <>
                      <Separator
                        orientation="vertical"
                        className="composer-model-duo-sep h-[11px] self-center"
                        aria-hidden="true"
                      />
                      <ThinkingLevelPicker
                        levels={chat.thinkingLevels}
                        value={chat.thinkingLevel}
                        disabled={thinkingDisabled}
                        disabledReason={thinkingDisabledReason}
                        placement={homeMode === 'welcome' ? 'down' : 'up'}
                        hideChevron
                        onChange={chat.setThinkingLevel}
                      />
                    </>
                  ) : null}
                </div>
              ) : null}
              {session.capabilities.supportsMcp && mcpSettingsHref ? (
                <McpPicker
                  key={`mcp:${hidden ? 'settings' : (chat.selectedId ?? agent?.projectId ?? 'new')}`}
                  selectedIds={chat.mcpServerIds}
                  projectDefaultIds={chat.projectDefaultMcpServerIds}
                  allowHttp={session.capabilities.supportsMcpHttp}
                  externalAgent={isAcpSession}
                  disabled={mcpDisabled}
                  disabledReason={mcpDisabledReason}
                  settingsHref={mcpSettingsHref}
                  placement={homeMode === 'welcome' ? 'down' : 'up'}
                  onChange={chat.setMcpServerIds}
                />
              ) : null}
            </div>
            <div className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5 composer-compact:gap-1">
              {showExpandButton ? (
                <Toggle
                  size="sm"
                  pressed={expandedDraft}
                  className="size-(--composer-control-size) min-w-0 shrink-0 rounded-full p-0"
                  aria-label={expandedDraft ? '收起编辑区' : '展开编辑区'}
                  title={expandedDraft ? '收起长文编辑区 (Esc)' : '展开长文编辑区'}
                  disabled={inputDisabled}
                  onPressedChange={(next) => {
                    setExpandedScope(next ? composerScope : null)
                    fieldRef.current?.focus({ preventScroll: true })
                  }}
                >
                  {expandedDraft ? (
                    <Minimize2 aria-hidden="true" />
                  ) : (
                    <Maximize2 aria-hidden="true" />
                  )}
                </Toggle>
              ) : null}
              {showCharCounter ? (
                <span
                  data-slot="composer-char-counter"
                  className="shrink-0 px-1 font-mono text-xs leading-4 whitespace-nowrap text-warning-text tabular-nums select-none data-[tone=danger]:font-semibold data-[tone=danger]:text-destructive-text"
                  data-tone={charCounterTone}
                  title={`已输入 ${draftLength.toLocaleString()} / ${maxMessageLength.toLocaleString()} 字符`}
                  aria-live="polite"
                >
                  {`${draftLength.toLocaleString()} / ${maxMessageLength.toLocaleString()}`}
                </span>
              ) : null}
              {showStopButton ? (
                <button
                  type="button"
                  className="inline-flex h-(--composer-button-size) min-w-(--composer-button-size) shrink-0 items-center justify-center gap-1.5 rounded-full border border-input bg-card px-3.5 text-sm font-medium text-foreground transition-[background-color,border-color,color,opacity,transform] duration-100 data-[variant=compact]:px-0 enabled:hover:border-destructive-border enabled:hover:bg-destructive-soft enabled:hover:text-destructive-text enabled:active:scale-[0.96] disabled:opacity-50 composer-compact:px-0"
                  data-variant={hasDraftPayload ? 'compact' : 'primary'}
                  aria-label={stopLabel}
                  title={stopLabel}
                  disabled={pending || cancelling}
                  onClick={() => void chat.cancel()}
                >
                  <Square className="size-3.5" aria-hidden="true" />
                  {!hasDraftPayload ? (
                    <span className="composer-compact:hidden">{stopLabel}</span>
                  ) : null}
                </button>
              ) : chat.sending && steerLabel ? (
                <span className="size-(--composer-button-size) shrink-0" aria-hidden="true" />
              ) : null}
              {!showPrimaryStop ? (
                <button
                  className="inline-flex h-(--composer-button-size) min-w-(--composer-button-size) shrink-0 items-center justify-center gap-1.5 rounded-full bg-primary text-sm font-medium text-primary-foreground transition-[background-color,color,transform] duration-100 data-steer:px-3 enabled:hover:bg-primary-hover enabled:active:scale-[0.96] enabled:active:bg-primary-hover disabled:bg-accent disabled:text-muted-foreground disabled:opacity-100 data-[mode=sending]:disabled:cursor-progress data-[mode=sending]:disabled:bg-primary data-[mode=sending]:disabled:text-primary-foreground composer-compact:data-steer:px-0"
                  type="submit"
                  data-mode={sendButtonMode}
                  data-steer={steerLabel ? '' : undefined}
                  disabled={!effectiveCanSend}
                  aria-busy={chat.sending || undefined}
                  aria-label={sendLabel}
                  title={sendTitle}
                >
                  <span className="inline-grid place-items-center" aria-hidden="true">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 [grid-area:1/1]',
                        chat.sending && 'invisible',
                      )}
                    >
                      {steerLabel ? (
                        <>
                          <CornerDownLeft className="size-4 shrink-0" />
                          <span className="composer-compact:hidden">{steerLabel}</span>
                        </>
                      ) : (
                        <ArrowUp className="size-4" />
                      )}
                    </span>
                    {chat.sending ? <Spinner className="[grid-area:1/1]" /> : null}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <div
          className="composer-drop-overlay pointer-events-none absolute inset-1 z-(--z-resizer) flex scale-[0.99] items-center justify-center gap-2 border-[1.5px] border-dashed border-primary-text px-4 text-center text-sm font-medium text-primary-text opacity-0 transition-[opacity,transform] duration-100 data-[blocked=true]:border-input data-[blocked=true]:bg-muted data-[blocked=true]:text-muted-foreground"
          data-blocked={agent ? 'true' : undefined}
          aria-hidden="true"
        >
          {agent ? (
            <Info className="size-4.5 shrink-0" aria-hidden="true" />
          ) : (
            <Upload className="size-4.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {agent
              ? '项目对话暂不支持附件，可直接描述项目内文件路径'
              : `松开添加到当前对话（最多 ${maxAttachmentCount} 个，已选 ${chat.files.length}/${maxAttachmentCount}）`}
          </span>
        </div>
      </form>
    </div>
  )
}
