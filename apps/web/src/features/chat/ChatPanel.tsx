import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUp,
  CircleAlert,
  CircleHelp,
  Folder,
  Lightbulb,
  ListChecks,
  Plus,
  RefreshCw,
  Square,
} from 'lucide-react'
import { httpConstraints } from '@/api/generated/metadata'
import { BrandMark } from '@/components/BrandMark'
import { ModelPicker } from '@/features/models/ModelPicker'
import { modelRecovery, type ModelRecoveryAction } from '@/features/models/recovery'
import { ConversationHeader } from './ConversationHeader'
import { AttachmentList } from './AttachmentList'
import { MessageList } from './MessageList'
import { attachmentAccept } from './attachments'
import type { useChat } from './use-chat'

const starters = [
  ['梳理想法', '我有个想法，', Lightbulb],
  ['弄懂一个问题', '有件事我没想明白，', CircleHelp],
  ['制定计划', '我想做个计划，', ListChecks],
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
  sidebarToggle,
  modelSettingsHref,
  getModelRecoveryHref,
}: {
  chat: ReturnType<typeof useChat>
  hidden: boolean
  sidebarToggle: ReactNode
  modelSettingsHref: string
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
  const recovery = model && !loading ? modelRecovery(model, binding, run) : null
  const replyAction = recovery?.replyAction
  const modelNotice = recovery?.notice
  const home = !agent && !loading && !snapshot?.messages.length
  const writing = chat.files.length > 0 || (Boolean(draft) && longDraft)
  const homeMode = home ? (writing ? 'writing' : 'welcome') : undefined
  const inputDisabled = !chat.draftReady || loading
  const editFiles = chat.meta?.capabilities.editFiles
  const runCommands = chat.meta?.capabilities.runCommands
  const cancelling = run?.status === 'cancelling'
  const sendLabel = active ? '停止生成' : '发送消息'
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
    if (!home || !input) return
    const observer = new ResizeObserver(() => {
      if (input.clientHeight) {
        const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight)
        setLongDraft(input.clientHeight > 3 * lineHeight + 1)
      }
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [home])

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
    if (!draft || starters.some(([, starter]) => draft === starter)) setDraft(prefix)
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
        ) : agent ? (
          <div className="chat-empty workspace-empty">
            <Folder aria-hidden="true" />
            <h2>{agent.workspaceName}</h2>
            <p>向此项目提问</p>
          </div>
        ) : null}
        <div className="composer-wrap">
          {home ? (
            <h2 ref={welcome} className={writing ? 'sr-only' : 'welcome-heading'}>
              <BrandMark />
              <span>从哪里开始？</span>
            </h2>
          ) : null}
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault()
              const form = event.currentTarget
              const origin =
                home && chat.canSend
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
                placeholder={home ? '写下问题或想法…' : '发消息…'}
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
              {active && !chat.reconnecting ? (
                <span className="composer-progress" role="status">
                  {cancelling ? '正在停止…' : '正在生成…'}
                </span>
              ) : null}
              <div className="composer-actions">
                {chat.meta?.engine === 'pi' ? (
                  <ModelPicker
                    key={hidden ? 'settings' : chat.selectedId}
                    model={model}
                    settingsHref={modelSettingsHref}
                    disabled={loading || pending || active || Boolean(agent && hasHistory)}
                    hasHistory={hasHistory}
                    conversations={chat.conversations}
                    recentModelKeys={chat.recentModelKeys}
                    onSelect={chat.chooseModel}
                  />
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
                    <Square className="size-3 fill-current" aria-hidden="true" />
                  ) : (
                    <ArrowUp className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            {chat.attachmentsUnsupported ? (
              <div className="composer-recovery">
                <span id="attachment-availability" className="reply-status-label" role="status">
                  <CircleAlert aria-hidden="true" />
                  当前模型不支持图片附件，请移除图片或换一个支持图片的模型。
                </span>
              </div>
            ) : null}
            {chat.sendUnconfirmed ? (
              <div className="composer-recovery">
                <span className="reply-status-label" role="status">
                  <CircleAlert aria-hidden="true" />
                  发送结果待确认
                </span>
                <button
                  type="button"
                  className="recovery-action"
                  disabled={pending}
                  onClick={chat.retrySend}
                >
                  重试上次发送
                </button>
              </div>
            ) : null}
            {modelNotice ? (
              <div className="composer-recovery">
                <span id="model-availability" className="reply-status-label" role="status">
                  <CircleAlert aria-hidden="true" />
                  {modelNotice.message}
                </span>
                {modelNotice.action ? (
                  <a className="recovery-action" href={getModelRecoveryHref(modelNotice.action)}>
                    {modelRecoveryLabels[modelNotice.action.kind]}
                  </a>
                ) : null}
                {modelNotice.startOver ? (
                  <button
                    type="button"
                    className="recovery-action"
                    disabled={pending || active}
                    onClick={() => chat.openDraft(undefined, chat.selectedId ?? undefined)}
                  >
                    另开对话
                  </button>
                ) : null}
              </div>
            ) : null}
          </form>
          {agent ? (
            <p className="composer-hint">
              {runCommands
                ? '项目片段和命令输出可能发送给当前模型供应商。改动文件或执行命令前需要你的批准。'
                : '读取的项目片段可能发送给当前模型供应商。' +
                  (editFiles ? '改动文件前需要你的批准。' : '')}
            </p>
          ) : null}
        </div>
        {homeMode === 'welcome' ? (
          <div className="starters" aria-label="灵感">
            {starters.map(([label, prefix, Icon]) => (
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
    </main>
  )
}
