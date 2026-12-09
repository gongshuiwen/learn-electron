import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowUp,
  CircleAlert,
  CornerDownLeft,
  Info,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Plus,
  Square,
  Upload,
} from 'lucide-react'
import { httpConstraints } from '@/api'
import { McpPicker } from '@/features/mcp'
import {
  ModelPicker,
  modelRecovery,
  ThinkingLevelPicker,
  type ModelRecoveryAction,
} from '@/features/models'
import { pendingToolApproval } from '../run-events'
import type { SessionArtifact } from '../state/artifacts'
import type { ChatController } from '../state/use-chat'
import { attachmentAccept } from '../storage/attachments'
import { ActionDock } from './ActionDock'
import { AttachmentList } from './AttachmentList'
import { PermissionPicker } from './PermissionPicker'

const modelRecoveryLabels: Record<ModelRecoveryAction['kind'], string> = {
  'open-settings': '打开设置',
  'check-connection': '检查连接',
  'check-authorization': '检查授权',
}

const allowMotion = window.matchMedia('(prefers-reduced-motion: no-preference)')
const maxMessageLength = httpConstraints.StartRunRequest.message['x-utf16-maxLength']
const charCounterWarnThreshold = Math.floor(maxMessageLength * 0.8)
const charCounterDangerThreshold = Math.floor(maxMessageLength * 0.95)
const maxAttachmentCount = httpConstraints.StartRunRequest.attachments.maxItems

function hasFilesTransfer(dataTransfer: DataTransfer | null): boolean {
  return Boolean(dataTransfer && Array.from(dataTransfer.types).includes('Files'))
}

function syncScrollFadeAttributes(input: HTMLTextAreaElement): void {
  const maxScroll = input.scrollHeight - input.clientHeight
  if (maxScroll <= 2) {
    input.removeAttribute('data-scrolled-top')
    input.removeAttribute('data-scrolled-bottom')
    return
  }
  input.toggleAttribute('data-scrolled-top', input.scrollTop > 4)
  input.toggleAttribute('data-scrolled-bottom', input.scrollTop < maxScroll - 4)
}

type ModelNotice = NonNullable<ReturnType<typeof modelRecovery>>['notice']

export interface DraftCarryCandidate {
  fromScope: string
  fromLabel: string
  targetScope: string
  text: string
}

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
  canUpgradeDockAutoEdit,
  modelNotice,
  activeCarry,
  modelSettingsHref,
  chatgptSettingsHref,
  mcpSettingsHref,
  getModelRecoveryHref,
  onInputFocus,
  onLongDraftChange,
  onInspectArtifact,
  onLocateTurn,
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
  canUpgradeDockAutoEdit: boolean
  modelNotice: ModelNotice | undefined
  activeCarry: DraftCarryCandidate | null
  modelSettingsHref: string
  chatgptSettingsHref?: string | undefined
  mcpSettingsHref?: string | undefined
  getModelRecoveryHref: (action: ModelRecoveryAction) => string
  onInputFocus: () => void
  onLongDraftChange: (long: boolean) => void
  onInspectArtifact: (id: string) => void
  onLocateTurn: (turnNumber: number) => void
  onCarryDraft: (candidate: DraftCarryCandidate) => void
  onDismissCarry: () => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const firstMessage = useRef<{ form: HTMLFormElement; top: number | null } | null>(null)
  const dragDepth = useRef(0)
  const [expandableDraft, setExpandableDraft] = useState(false)
  const [expandedScope, setExpandedScope] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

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
  const mcpDisabled = loading || pending || active
  const mcpDisabledReason = active ? '任务运行期间不可更改 MCP 配置' : undefined
  const modelSwitchesToNewDraft = Boolean(chat.selectedId && !agent && hasHistory)

  const latestMessage = snapshot?.messages.at(-1)
  const hasPendingApproval = Boolean(pendingToolApproval(latestMessage))
  const docked = !emptyDraft && (Boolean(pendingArtifact) || chat.reconnecting)

  const showInlineStop = !emptyDraft && active && !pendingArtifact && !chat.reconnecting
  const hasDraftPayload = Boolean(draft.trim() || chat.files.length)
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
      ? chat.stepApplying
        ? '操作正在执行，请等待结束或先停止'
        : hasPendingApproval
          ? '直接发送以调整方案，并取代上方待审批操作'
          : '直接发送并打断当前生成'
      : 'Enter 发送，Shift + Enter 换行（支持 Ctrl/⌘ + Enter）'
  const sendButtonMode = chat.sending ? 'sending' : active && hasDraftPayload ? 'steer' : undefined
  const draftLength = draft.length
  const showCharCounter = draftLength >= charCounterWarnThreshold
  const charCounterTone = draftLength >= charCounterDangerThreshold ? 'danger' : 'warning'
  const expandedDraft = Boolean(draft) && expandedScope === composerScope
  const showExpandButton = Boolean(draft) && (expandableDraft || expandedDraft)
  const hasModelControls = chat.meta?.engine === 'pi'
  const showThinkingPicker = Boolean(chat.thinkingLevel && chat.thinkingLevels.length > 1)
  const hasDraftAttachments = !agent && chat.files.length > 0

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
    syncScrollFadeAttributes(input)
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
          reconnecting={chat.reconnecting}
          cancelDisabled={pending}
          canUpgradeAutoEdit={canUpgradeDockAutoEdit}
          decideApproval={chat.decideApproval}
          onCancel={() => void chat.cancel()}
          onReconnect={() => chat.reconnect()}
          onInspectArtifact={onInspectArtifact}
          onLocateTurn={onLocateTurn}
        />
      ) : null}
      {activeCarry ? (
        <div className="composer-tray composer-carry" data-tone="action">
          <span className="composer-recovery-message" role="status">
            <span>{`已保留刚才在「${activeCarry.fromLabel}」输入的文字`}</span>
          </span>
          <div className="composer-recovery-actions">
            <button
              type="button"
              className="composer-recovery-action"
              disabled={inputDisabled}
              onClick={() => {
                onCarryDraft(activeCarry)
                fieldRef.current?.focus({ preventScroll: true })
              }}
            >
              带入此空间
            </button>
            <button
              type="button"
              className="composer-recovery-action composer-carry-dismiss"
              onClick={onDismissCarry}
            >
              忽略
            </button>
          </div>
        </div>
      ) : null}
      {chat.attachmentsUnsupported ? (
        <div className="composer-tray" data-tone="danger">
          <span id="attachment-availability" className="composer-recovery-message" role="status">
            <CircleAlert aria-hidden="true" />
            <span>当前模型不支持图片附件，请移除图片或换一个支持图片的模型。</span>
          </span>
        </div>
      ) : null}
      {modelNotice ? (
        <div className="composer-tray" data-tone="neutral">
          <span id="model-availability" className="composer-recovery-message" role="status">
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
            emptyDraft && chat.canSend
              ? { form, top: allowMotion.matches ? form.getBoundingClientRect().top : null }
              : null
          if (origin) firstMessage.current = origin
          const sending = chat.send()
          if (origin)
            void sending.then((sent) => {
              if (!sent && firstMessage.current === origin) firstMessage.current = null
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
          <div className="composer-draft" data-expanded={expandedDraft || undefined}>
            {hasDraftAttachments ? (
              <div className="composer-attachments-row">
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
                <span
                  className="attachment-counter-pill"
                  aria-hidden="true"
                  title={`已选 ${chat.files.length} / 最多 ${maxAttachmentCount} 个附件`}
                >
                  {`${chat.files.length}/${maxAttachmentCount}`}
                </span>
              </div>
            ) : null}
            <div className="composer-input-wrap">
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
                onScroll={(event) => syncScrollFadeAttributes(event.currentTarget)}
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
            <div className="composer-controls">
              {!agent ? (
                <button
                  className="icon-button composer-attach"
                  type="button"
                  aria-label="添加附件"
                  title="添加 UTF-8 文本、PNG 或 JPEG（支持粘贴截图或直接拖入）"
                  disabled={inputDisabled}
                  onClick={() => picker.current?.click()}
                >
                  <Plus aria-hidden="true" />
                </button>
              ) : chat.executionMode ? (
                <PermissionPicker
                  key={hidden ? 'settings' : (chat.selectedId ?? agent.projectId)}
                  value={chat.executionMode}
                  projectDefaultMode={chat.projectDefaultExecutionMode}
                  supportedModes={chat.supportedExecutionModes}
                  disabled={permissionDisabled}
                  disabledReason={permissionDisabledReason}
                  placement={homeMode === 'welcome' ? 'down' : 'up'}
                  onChange={chat.setExecutionMode}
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
                    onSelect={chat.chooseModel}
                  />
                  {showThinkingPicker && chat.thinkingLevel ? (
                    <>
                      <span className="composer-model-duo-sep" aria-hidden="true" />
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
              {chat.mcpEnabled && mcpSettingsHref ? (
                <McpPicker
                  key={`mcp:${hidden ? 'settings' : (chat.selectedId ?? agent?.projectId ?? 'new')}`}
                  selectedIds={chat.mcpServerIds}
                  projectDefaultIds={chat.projectDefaultMcpServerIds}
                  disabled={mcpDisabled}
                  disabledReason={mcpDisabledReason}
                  settingsHref={mcpSettingsHref}
                  placement={homeMode === 'welcome' ? 'down' : 'up'}
                  onChange={chat.setMcpServerIds}
                />
              ) : null}
            </div>
            <div className="composer-submit">
              {showExpandButton ? (
                <button
                  type="button"
                  className="composer-expand-inline"
                  aria-label={expandedDraft ? '收起编辑区' : '展开编辑区'}
                  aria-pressed={expandedDraft}
                  title={expandedDraft ? '收起长文编辑区 (Esc)' : '展开长文编辑区'}
                  disabled={inputDisabled}
                  onClick={() => {
                    setExpandedScope((previous) =>
                      previous === composerScope ? null : composerScope,
                    )
                    fieldRef.current?.focus({ preventScroll: true })
                  }}
                >
                  {expandedDraft ? (
                    <Minimize2 className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              ) : null}
              {showCharCounter ? (
                <span
                  className="composer-char-counter"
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
                  className="composer-stop-button"
                  data-variant={hasDraftPayload ? 'compact' : 'primary'}
                  aria-label={stopLabel}
                  title={stopLabel}
                  disabled={pending || cancelling}
                  onClick={() => void chat.cancel()}
                >
                  <Square className="size-3.5" aria-hidden="true" />
                  {!hasDraftPayload ? (
                    <span className="composer-stop-label">{stopLabel}</span>
                  ) : null}
                </button>
              ) : null}
              {!showPrimaryStop ? (
                <button
                  className="send-button"
                  type="submit"
                  data-mode={sendButtonMode}
                  disabled={!chat.canSend}
                  aria-busy={chat.sending || undefined}
                  aria-label={sendLabel}
                  title={sendTitle}
                >
                  {chat.sending ? (
                    <LoaderCircle className="size-4 status-spinner" aria-hidden="true" />
                  ) : active && hasDraftPayload ? (
                    <>
                      <CornerDownLeft className="size-4 shrink-0" aria-hidden="true" />
                      <span className="send-button-label">
                        {hasPendingApproval ? '改方案' : '插话'}
                      </span>
                    </>
                  ) : (
                    <ArrowUp className="size-4" aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <div
          className="composer-drop-overlay"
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
