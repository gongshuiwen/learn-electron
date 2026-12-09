import { lazy, memo, Suspense, type MouseEvent, type RefObject } from 'react'
import { ArrowDown, CircleAlert, LoaderCircle, RotateCcw } from 'lucide-react'
import type { Message, Run } from '@/api'
import { CopyButton, Tooltip, TooltipContent, TooltipTrigger } from '@/components'
import { pendingToolApproval } from '../run-events'
import { groupMessagesIntoTurns, type SessionArtifact } from '../state/artifacts'
import { useTranscriptScroll } from '../state/use-transcript-scroll'
import { ProcessRail } from './ProcessRail'
import { TurnDeliverables } from './TurnDeliverables'
import { TurnHeader } from './TurnHeader'
import { TurnRail } from './TurnRail'

const MarkdownContent = lazy(() => import('./MarkdownContent'))

const replyTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function formatReplyTime(iso: string): string | undefined {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return undefined
  return replyTimeFormatter.format(parsed)
}

function focusReplyArticle(event: MouseEvent<HTMLButtonElement>): void {
  event.currentTarget.closest('article')?.focus({ preventScroll: true })
}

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
  const canRegenerate = Boolean(regenerate && !reconnect)
  const inlineRegenerate = canRegenerate && (serviceInterrupted || finishReason === 'failed')
  const showTools = hasText || (canRegenerate && !inlineRegenerate)
  const replyTime = !streaming ? formatReplyTime(message.createdAt) : undefined
  const waitingFirstToken =
    streaming &&
    !message.content &&
    !message.thinking &&
    !message.toolSteps?.length &&
    !message.process?.length &&
    !reconnect

  let statusText: string | undefined
  let statusTone: 'neutral' | 'warning' | 'danger' = 'neutral'
  if (reconnect) {
    statusText = approval ? '正在重连… 审批已暂停' : '正在重连…'
    statusTone = 'warning'
  } else if (serviceInterrupted) {
    statusText = copyable ? '服务中断，已保留部分回复' : '服务中断，任务已结束'
    statusTone = 'warning'
  } else if (finishReason === 'cancelled') {
    statusText = '回复已停止'
    statusTone = 'neutral'
  } else if (finishReason === 'failed') {
    statusText = run?.error ?? '生成失败'
    statusTone = 'danger'
  } else if (message.status === 'interrupted') {
    statusText = '回复未完成'
    statusTone = 'warning'
  }

  const hasStatusActions = Boolean(
    reconnect || (finishReason === 'failed' && repairHref) || inlineRegenerate,
  )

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
          process={message.process}
          streaming={streaming}
          hasContent={Boolean(message.content)}
          interrupted={message.status === 'interrupted'}
          waitingFirstToken={waitingFirstToken}
          recovering={reconnect ? run?.status : undefined}
          artifactsById={artifactsById}
          selectedArtifactId={selectedArtifactId}
          onInspectArtifact={onInspectArtifact}
        />
        {message.content ? (
          <div className="markdown">
            <Suspense fallback={<p className="whitespace-pre-wrap">{message.content}</p>}>
              <MarkdownContent content={message.content} streaming={streaming} />
            </Suspense>
          </div>
        ) : null}
        <TurnDeliverables
          key={`dlv:${message.id}`}
          messageId={message.id}
          steps={message.toolSteps}
          streaming={streaming}
          artifactsById={artifactsById}
          selectedArtifactId={selectedArtifactId}
          onInspectArtifact={onInspectArtifact}
        />
      </div>
      {statusText ? (
        <div className="reply-status" data-tone={statusTone}>
          <span
            className="reply-status-label"
            role={run ? (finishReason === 'failed' ? 'alert' : 'status') : undefined}
          >
            {reconnect ? (
              <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
            ) : serviceInterrupted || finishReason === 'failed' ? (
              <CircleAlert aria-hidden="true" />
            ) : null}
            <span>{statusText}</span>
          </span>
          {hasStatusActions ? (
            <>
              <span className="reply-status-sep" aria-hidden="true" />
              <span className="reply-status-actions">
                {reconnect ? (
                  <button
                    className="reply-status-action"
                    data-emphasis="accent"
                    type="button"
                    onClick={(event) => {
                      focusReplyArticle(event)
                      reconnect()
                    }}
                  >
                    立即重连
                  </button>
                ) : null}
                {finishReason === 'failed' && repairHref ? (
                  <a className="reply-status-action" href={repairHref}>
                    检查连接
                  </a>
                ) : null}
                {inlineRegenerate && regenerate ? (
                  <button
                    className="reply-status-action"
                    data-emphasis={serviceInterrupted ? 'accent' : 'ink'}
                    type="button"
                    disabled={regenerateDisabled}
                    onClick={(event) => {
                      focusReplyArticle(event)
                      void regenerate()
                    }}
                  >
                    重新生成
                  </button>
                ) : null}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
      {showTools ? (
        <div className="message-actions" aria-hidden={streaming}>
          <div className="message-actions-tools">
            <CopyButton text={message.content} subject="回复" />
            {regenerate && !inlineRegenerate ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="重新生成"
                      disabled={regenerateDisabled}
                      onClick={(event) => {
                        focusReplyArticle(event)
                        void regenerate()
                      }}
                    />
                  }
                >
                  <RotateCcw aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="top">重新生成</TooltipContent>
              </Tooltip>
            ) : null}
            <span className="message-actions-copied" aria-hidden="true">
              已复制
            </span>
          </div>
          {replyTime ? (
            <time className="message-actions-time" dateTime={message.createdAt}>
              {replyTime}
            </time>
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
  flashedTurn,
  onInspectArtifact,
  onLocateTurn,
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
  flashedTurn?: number | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onLocateTurn?: ((turnNumber: number) => void) | undefined
}) {
  const latestReply = messages.at(-1)
  const streaming = latestReply?.status === 'streaming'
  const turns = groupMessagesIntoTurns(messages)
  const {
    containerRef,
    contentRef,
    showJump,
    scrolledTop,
    scrolledBottom,
    canScroll,
    activeTurn,
    onScroll,
    jumpToLatest,
  } = useTranscriptScroll({
    conversationId,
    readingPositions,
    streaming,
    turnCount: turns.length,
  })

  return (
    <div
      className="transcript"
      data-scrolled-top={scrolledTop || undefined}
      data-scrolled-bottom={scrolledBottom || undefined}
    >
      <div className="messages-scroll" ref={containerRef} tabIndex={-1} onScroll={onScroll}>
        <div className="messages" ref={contentRef} role="log" aria-label="聊天消息" aria-live="off">
          {turns.map((turn) => {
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
                data-flash={flashedTurn === turn.turnNumber || undefined}
              >
                {turn.user ? <TurnHeader message={turn.user} /> : null}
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
      {onLocateTurn ? (
        <TurnRail
          turns={turns}
          activeTurn={activeTurn}
          canScroll={canScroll}
          onLocateTurn={onLocateTurn}
        />
      ) : null}
      {showJump ? (
        <button
          type="button"
          className="jump-to-latest"
          data-streaming={streaming || undefined}
          aria-label="回到底部"
          title="回到底部"
          onClick={jumpToLatest}
        >
          {streaming ? (
            <>
              <span className="process-live-dot" aria-hidden="true" />
              <span>新内容生成中</span>
            </>
          ) : null}
          <ArrowDown className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
