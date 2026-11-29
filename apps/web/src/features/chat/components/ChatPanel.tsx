import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUp,
  CircleAlert,
  CircleHelp,
  FileSearch,
  FolderTree,
  Lightbulb,
  ListChecks,
  Plus,
  RefreshCw,
  Square,
  Wrench,
} from 'lucide-react'
import { httpConstraints } from '@/api'
import { BrandMark } from '@/components'
import {
  ModelPicker,
  modelRecovery,
  ThinkingLevelPicker,
  type ModelRecoveryAction,
} from '@/features/models'
import { pendingToolApproval } from '../run-events'
import type { ChatController } from '../state/use-chat'
import { attachmentAccept } from '../storage/attachments'
import { ProjectAgentStart } from './AgentActivity'
import { AttachmentList } from './AttachmentList'
import { ConversationHeader } from './ConversationHeader'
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

const modelRecoveryLabels: Record<ModelRecoveryAction['kind'], string> = {
  'open-settings': '打开设置',
  'check-connection': '检查连接',
  'check-authorization': '检查授权',
}

const allowMotion = window.matchMedia('(prefers-reduced-motion: no-preference)')

export function ChatPanel({
  chat,
  hidden,
  narrow = false,
  sidebarToggle,
  modelSettingsHref,
  accountsSettingsHref,
  getModelRecoveryHref,
}: {
  chat: ChatController
  hidden: boolean
  narrow?: boolean
  sidebarToggle: ReactNode
  modelSettingsHref: string
  accountsSettingsHref: string
  getModelRecoveryHref: (action: ModelRecoveryAction) => string
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const welcome = useRef<HTMLHeadingElement>(null)
  const firstMessage = useRef<{ form: HTMLFormElement; top: number | null } | null>(null)
  const readingPositions = useRef(new Map<string, number>())
  const [longDraft, setLongDraft] = useState(false)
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
  const modelSwitchesToNewDraft = Boolean(chat.selectedId && !agent && hasHistory)
  const recovery = model && !loading ? modelRecovery(model, binding, run) : null
  const replyAction = recovery?.replyAction
  const modelNotice = recovery?.notice
  const emptyDraft = !loading && !snapshot?.messages.length
  const home = !agent && emptyDraft
  const writing = chat.files.length > 0 || (Boolean(draft) && longDraft)
  const homeMode = emptyDraft ? (writing ? 'writing' : 'welcome') : undefined
  const activeStarters = agent ? projectStarters : starters
  const inputDisabled = !chat.draftReady || loading
  const latestMessage = snapshot?.messages.at(-1)
  const hasPendingApproval = Boolean(pendingToolApproval(latestMessage))
  const latestStep = latestMessage?.toolSteps?.at(-1)
  const commandRunning = Boolean(
    active && latestStep?.tool === 'run_command' && latestStep.status === 'applying',
  )
  const cancelling = run?.status === 'cancelling'
  const sendLabel = active
    ? cancelling
      ? '正在停止'
      : commandRunning
        ? '停止任务'
        : '停止生成'
    : '发送消息'
  const placeholder = home
    ? '写下问题或想法…'
    : emptyDraft && agent
      ? '问点关于这个项目的问题…'
      : hasPendingApproval
        ? '审批后可继续提问…'
        : commandRunning
          ? '执行结束后可继续提问…'
          : '发消息…'
  const describedBy =
    [
      modelNotice ? 'model-availability' : '',
      chat.attachmentsUnsupported ? 'attachment-availability' : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined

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
    if (!origin || !snapshot?.messages.length) return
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
  }, [hidden, snapshot?.messages.length])

  function suggest(prefix: string): void {
    if (!draft || activeStarters.some(([, starter]) => draft === starter)) setDraft(prefix)
    field.current?.focus()
    requestAnimationFrame(() => {
      const input = field.current
      if (input) input.setSelectionRange(input.value.length, input.value.length)
    })
  }

  return (
    <main className="chat-panel main-panel" hidden={hidden} data-home={homeMode}>
      <ConversationHeader
        key={hidden ? 'settings' : (chat.selectedId ?? 'home')}
        chat={chat}
        sidebarToggle={sidebarToggle}
        home={home}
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
            decideApproval={chat.decideApproval}
          />
        ) : null}
        <div className="composer-wrap">
          {emptyDraft ? (
            agent ? (
              <ProjectAgentStart workspaceName={agent.workspaceName} />
            ) : (
              <h2 ref={welcome} className="welcome-heading">
                <BrandMark small={narrow} />
                <span>从哪里开始？</span>
              </h2>
            )
          ) : null}
          <form
            className="composer"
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
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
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
              ) : null}
              <div className="composer-actions">
                {chat.meta?.engine === 'pi' ? (
                  <>
                    <ModelPicker
                      key={hidden ? 'settings' : chat.selectedId}
                      model={model}
                      settingsHref={modelSettingsHref}
                      accountsSettingsHref={accountsSettingsHref}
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
                <button
                  className="send-button"
                  type={active ? 'button' : 'submit'}
                  disabled={active ? pending || cancelling : !chat.canSend}
                  onClick={active ? () => void chat.cancel() : undefined}
                  aria-label={sendLabel}
                  title={active ? sendLabel : 'Enter 发送，Shift + Enter 换行'}
                >
                  {active ? (
                    <Square className="size-4" aria-hidden="true" />
                  ) : (
                    <ArrowUp className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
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
            {chat.sendUnconfirmed ? (
              <div className="composer-recovery">
                <span className="composer-recovery-message" role="status">
                  <CircleAlert aria-hidden="true" />
                  <span>发送结果待确认</span>
                </span>
                <button
                  type="button"
                  className="composer-recovery-action"
                  disabled={pending}
                  onClick={chat.retrySend}
                >
                  重试上次发送
                </button>
              </div>
            ) : null}
            {modelNotice ? (
              <div className="composer-recovery">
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
    </main>
  )
}
