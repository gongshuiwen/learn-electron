import { lazy, memo, Suspense, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ArrowDown, CircleAlert, LoaderCircle, RotateCcw } from 'lucide-react'
import type { Message, Run } from '@/api'
import { CopyButton } from '@/components'
import { pendingToolApproval } from '../run-events'
import { groupMessagesIntoTurns, type SessionArtifact } from '../state/artifacts'
import { ProcessRail } from './ProcessRail'
import { TurnHeader } from './TurnHeader'

const MarkdownContent = lazy(() => import('./MarkdownContent'))

const AssistantReplyCard = memo(function AssistantReplyCard({
  message,
  latest,
  run,
  reconnect,
  repairHref,
  regenerate,
  regenerateDisabled,
  artifactsById,
  selectedArtifactId,
  onInspectArtifact,
}: {
  message: Message
  latest: boolean
  run: Run | undefined
  reconnect: (() => void) | undefined
  repairHref: string | undefined
  regenerate: (() => Promise<boolean>) | undefined
  regenerateDisabled: boolean
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const approval = pendingToolApproval(message)
  const streaming = message.status === 'streaming'
  const finishReason =
    message.status === 'interrupted' ? (message.finishReason ?? run?.status) : undefined
  const serviceInterrupted = finishReason === 'interrupted'
  const hasText = Boolean(message.content.trim())
  const copyable = !streaming && hasText
  const showTools = hasText || Boolean(regenerate)
  const waitingFirstToken =
    streaming && !message.content && !message.thinking && !message.toolSteps?.length && !reconnect
  let statusText
  if (reconnect) statusText = approval ? '正在重连… 审批已暂停' : '正在重连…'
  else if (streaming && !approval && !waitingFirstToken)
    statusText = run?.status === 'cancelling' ? '正在停止' : '正在生成'
  else if (serviceInterrupted)
    statusText = copyable ? '服务中断，已保留部分回复' : '服务中断，任务已结束'
  else if (finishReason === 'cancelled') statusText = '回复已停止'
  else if (finishReason === 'failed') statusText = run?.error ?? '生成失败'
  else if (message.status === 'interrupted') statusText = '回复未完成'

  return (
    <article
      className="message message-assistant"
      aria-label="助手回复"
      tabIndex={-1}
      data-streaming={streaming}
      data-latest={latest || undefined}
      data-message-id={message.id}
    >
      <div className="message-content">
        <ProcessRail
          messageId={message.id}
          thinking={message.thinking}
          steps={message.toolSteps}
          streaming={streaming}
          hasContent={Boolean(message.content)}
          interrupted={message.status === 'interrupted'}
          recovering={reconnect ? run?.status : undefined}
          artifactsById={artifactsById}
          selectedArtifactId={selectedArtifactId}
          onInspectArtifact={onInspectArtifact}
        />
        {waitingFirstToken ? (
          <p className="reply-placeholder" role="status">
            <span className="loading-dot" aria-hidden="true" />
            <span>正在思考…</span>
          </p>
        ) : message.content ? (
          <div className="markdown">
            <Suspense fallback={<p className="whitespace-pre-wrap">{message.content}</p>}>
              <MarkdownContent content={message.content} />
            </Suspense>
          </div>
        ) : null}
      </div>
      {statusText ? (
        <div className="reply-status">
          <span
            className="reply-status-label"
            role={run ? (finishReason === 'failed' ? 'alert' : 'status') : undefined}
          >
            {reconnect ? (
              <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
            ) : serviceInterrupted ? (
              <CircleAlert className="size-3.5" aria-hidden="true" />
            ) : null}
            {statusText}
          </span>
          {reconnect ? (
            <button
              className="recovery-action"
              type="button"
              onClick={(event) => {
                event.currentTarget.closest('article')?.focus({ preventScroll: true })
                reconnect()
              }}
            >
              立即重连
            </button>
          ) : null}
          {finishReason === 'failed' && repairHref ? (
            <a className="recovery-action" href={repairHref}>
              检查连接
            </a>
          ) : null}
        </div>
      ) : null}
      {showTools ? (
        <div className="message-actions" aria-hidden={streaming}>
          <CopyButton text={message.content} subject="回复" />
          {regenerate ? (
            <button
              type="button"
              className="icon-button"
              title="重新生成"
              aria-label="重新生成"
              disabled={regenerateDisabled}
              onClick={(event) => {
                event.currentTarget.closest('article')?.focus({ preventScroll: true })
                void regenerate()
              }}
            >
              <RotateCcw aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
})

export function MessageList({
  conversationId,
  readingPositions,
  messages,
  run,
  reconnect,
  repairHref,
  regenerate,
  regenerateDisabled,
  artifactsById,
  selectedArtifactId,
  onInspectArtifact,
}: {
  conversationId: string
  readingPositions: RefObject<Map<string, number>>
  messages: Message[]
  run: Run | null
  reconnect: (() => void) | undefined
  repairHref: string | undefined
  regenerate: (() => Promise<boolean>) | undefined
  regenerateDisabled: boolean
  artifactsById?: ReadonlyMap<string, SessionArtifact> | undefined
  selectedArtifactId?: string | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
}) {
  const container = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  // null waits for layout, a number holds the clamped offset, and undefined is settled.
  const restoreOffset = useRef<number | null | undefined>(null)
  const [showJump, setShowJump] = useState(false)

  function rememberReading(top?: number): void {
    restoreOffset.current = undefined
    const positions = readingPositions.current
    const reading = top !== undefined
    if (positions.has(conversationId) !== reading) setShowJump(reading)
    if (reading) positions.set(conversationId, top)
    else positions.delete(conversationId)
  }

  useLayoutEffect(() => {
    const element = container.current
    const transcript = content.current
    if (!element || !transcript) return
    const alignScroll = () => {
      if (!element.clientHeight) {
        restoreOffset.current = null
        return
      }
      const top = readingPositions.current.get(conversationId)
      const offset = restoreOffset.current
      if (top !== undefined && offset === undefined) return
      element.scrollTop = top ?? element.scrollHeight
      restoreOffset.current =
        top !== undefined && element.scrollTop + 1 < top ? element.scrollTop : undefined
      if (top !== undefined && offset === null) setShowJump(true)
    }
    alignScroll()
    const observer = new ResizeObserver(alignScroll)
    observer.observe(element)
    observer.observe(transcript)
    return () => observer.disconnect()
  }, [conversationId, readingPositions])

  const turns = groupMessagesIntoTurns(messages)
  const latestReply = messages.at(-1)

  return (
    <div className="transcript">
      <div
        className="messages-scroll"
        ref={container}
        tabIndex={-1}
        onScroll={(event) => {
          const element = event.currentTarget
          const { clientHeight, scrollHeight, scrollTop } = element
          const offset = restoreOffset.current
          if (!clientHeight || offset === null || offset === scrollTop) return
          const following = scrollHeight - clientHeight - scrollTop <= 48
          rememberReading(following ? undefined : Math.max(0, scrollTop))
        }}
      >
        <div className="messages" ref={content} role="log" aria-label="聊天消息" aria-live="off">
          {turns.map((turn, index) => {
            const isLatestTurn = index === turns.length - 1
            const latestAssistant =
              turn.assistant !== undefined &&
              turn.assistant === latestReply &&
              turn.assistant.role === 'assistant'
            return (
              <section
                key={turn.key}
                id={`turn-${turn.turnNumber}`}
                className="conversation-turn"
                data-turn={turn.turnNumber}
              >
                {turn.user ? (
                  <TurnHeader
                    message={turn.user}
                    turnNumber={turn.turnNumber}
                    latest={isLatestTurn}
                  />
                ) : null}
                {turn.assistant ? (
                  <AssistantReplyCard
                    message={turn.assistant}
                    latest={latestAssistant}
                    run={latestAssistant ? (run ?? undefined) : undefined}
                    reconnect={
                      latestAssistant && turn.assistant.status === 'streaming'
                        ? reconnect
                        : undefined
                    }
                    repairHref={latestAssistant ? repairHref : undefined}
                    regenerate={latestAssistant ? regenerate : undefined}
                    regenerateDisabled={latestAssistant && regenerateDisabled}
                    artifactsById={artifactsById}
                    selectedArtifactId={selectedArtifactId}
                    onInspectArtifact={onInspectArtifact}
                  />
                ) : null}
              </section>
            )
          })}
        </div>
      </div>
      {showJump ? (
        <button
          type="button"
          className="jump-to-latest"
          aria-label="回到底部"
          title="回到底部"
          onClick={() => {
            const element = container.current
            if (!element) return
            rememberReading()
            element.focus({ preventScroll: true })
            element.scrollTop = element.scrollHeight
          }}
        >
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
