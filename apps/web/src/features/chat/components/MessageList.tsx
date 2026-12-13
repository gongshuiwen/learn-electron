import { lazy, memo, Suspense, type MouseEvent, type RefObject } from 'react'
import { ArrowDown, CircleAlert, RotateCcw } from 'lucide-react'
import type { Message, PendingSteer, Run } from '@/api'
import {
  Button,
  buttonVariants,
  CopyButton,
  Separator,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components'
import { cn } from '@/lib'
import { pendingToolApproval } from '../run-events'
import {
  groupMessagesIntoTurns,
  type ApprovalDecision,
  type SessionArtifact,
} from '../state/artifacts'
import { useTranscriptScroll } from '../state/use-transcript-scroll'
import { ProcessSteerIcon } from './ProcessPrimitives'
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

const replyStatusActionClass =
  'px-[7px] text-muted-foreground hover:bg-foreground/6 hover:text-foreground'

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
  inspectorFocusedPending,
  pendingSteers,
  decideApproval,
  onInspectArtifact,
  onPendingApprovalVisibilityChange,
  onEditPendingSteer,
  onWithdrawPendingSteer,
  onCommitPendingSteers,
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
  inspectorFocusedPending?: boolean | undefined
  pendingSteers?: readonly PendingSteer[] | undefined
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
  onEditPendingSteer?: ((steerId: string, nextText: string) => Promise<boolean>) | undefined
  onWithdrawPendingSteer?: ((steerId: string) => Promise<boolean>) | undefined
  onCommitPendingSteers?: ((steerId?: string) => Promise<boolean>) | undefined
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
  } else if (finishReason === 'steered') {
    statusText = '已按后续补充转向'
    statusTone = 'neutral'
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
      className="message message-assistant relative min-w-0"
      aria-label="助手回复"
      tabIndex={-1}
      data-streaming={streaming}
      data-latest={latest || undefined}
      data-message-id={message.id}
    >
      <div className="message-content min-w-0 text-base leading-[1.56] wrap-anywhere">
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
          inspectorFocusedPending={latest ? inspectorFocusedPending : false}
          pendingSteers={latest ? pendingSteers : undefined}
          decideApproval={latest ? decideApproval : undefined}
          onInspectArtifact={onInspectArtifact}
          onPendingApprovalVisibilityChange={latest ? onPendingApprovalVisibilityChange : undefined}
          onEditPendingSteer={latest ? onEditPendingSteer : undefined}
          onWithdrawPendingSteer={latest ? onWithdrawPendingSteer : undefined}
          onCommitPendingSteers={latest ? onCommitPendingSteers : undefined}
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
        <div
          className={cn(
            'mt-1.5 inline-flex w-fit max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border px-2.5 py-1 text-xs leading-[1.45] [.message-content:empty+&]:mt-0',
            statusTone === 'warning'
              ? 'border-warning-border bg-warning-soft text-foreground'
              : statusTone === 'danger'
                ? 'border-destructive-border bg-destructive-soft text-destructive-text'
                : 'border-border bg-muted text-muted-foreground',
          )}
          data-tone={statusTone}
        >
          <span
            className={cn(
              'inline-flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0',
              statusTone === 'warning' && '[&_svg]:text-warning-text',
              statusTone === 'danger' && '[&_svg]:text-destructive-text',
            )}
            role={run ? (finishReason === 'failed' ? 'alert' : 'status') : undefined}
          >
            {reconnect ? (
              <Spinner aria-hidden="true" />
            ) : finishReason === 'steered' ? (
              <ProcessSteerIcon className="text-primary-text" />
            ) : serviceInterrupted || finishReason === 'failed' ? (
              <CircleAlert aria-hidden="true" />
            ) : null}
            <span>{statusText}</span>
          </span>
          {hasStatusActions ? (
            <>
              <Separator
                orientation="vertical"
                className="h-3 self-center bg-foreground/14"
                aria-hidden="true"
              />
              <span className="inline-flex shrink-0 flex-wrap items-center gap-1">
                {reconnect ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    className={cn(
                      replyStatusActionClass,
                      'text-primary-text enabled:hover:bg-primary-soft enabled:hover:text-primary-text',
                    )}
                    data-emphasis="accent"
                    onClick={(event) => {
                      focusReplyArticle(event)
                      reconnect()
                    }}
                  >
                    立即重连
                  </Button>
                ) : null}
                {finishReason === 'failed' && repairHref ? (
                  <a
                    className={buttonVariants({
                      variant: 'ghost',
                      size: 'xs',
                      className: replyStatusActionClass,
                    })}
                    href={repairHref}
                  >
                    检查连接
                  </a>
                ) : null}
                {inlineRegenerate && regenerate ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    className={cn(
                      replyStatusActionClass,
                      serviceInterrupted
                        ? 'text-primary-text enabled:hover:bg-primary-soft enabled:hover:text-primary-text'
                        : 'text-foreground',
                    )}
                    data-emphasis={serviceInterrupted ? 'accent' : 'ink'}
                    disabled={regenerateDisabled}
                    onClick={(event) => {
                      focusReplyArticle(event)
                      void regenerate()
                    }}
                  >
                    重新生成
                  </Button>
                ) : null}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
      {showTools ? (
        <div
          className="message-actions flex items-center justify-between gap-2 text-muted-foreground transition-opacity duration-100"
          aria-hidden={streaming}
        >
          <div className="message-actions-tools -ms-1 flex items-center gap-0.5">
            <CopyButton text={message.content} subject="回复" />
            {regenerate && !inlineRegenerate ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground"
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
            <span
              className="message-actions-copied pointer-events-none ms-1 text-xs font-medium text-success transition-opacity duration-100 select-none"
              aria-hidden="true"
            >
              已复制
            </span>
          </div>
          {replyTime ? (
            <time
              className="message-actions-time shrink-0 text-xs text-muted-foreground tabular-nums select-none"
              dateTime={message.createdAt}
            >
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
  inspectorFocusedPending,
  pendingSteers,
  flashedTurn,
  decideApproval,
  onInspectArtifact,
  onLocateTurn,
  onPendingApprovalVisibilityChange,
  onEditPendingSteer,
  onWithdrawPendingSteer,
  onCommitPendingSteers,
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
  inspectorFocusedPending?: boolean | undefined
  pendingSteers?: readonly PendingSteer[] | undefined
  flashedTurn?: number | undefined
  decideApproval?: ApprovalDecision | undefined
  onInspectArtifact?: ((id: string) => void) | undefined
  onLocateTurn?: ((turnNumber: number) => void) | undefined
  onPendingApprovalVisibilityChange?: ((visible: boolean) => void) | undefined
  onEditPendingSteer?: ((steerId: string, nextText: string) => Promise<boolean>) | undefined
  onWithdrawPendingSteer?: ((steerId: string) => Promise<boolean>) | undefined
  onCommitPendingSteers?: ((steerId?: string) => Promise<boolean>) | undefined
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
      className="transcript relative min-h-0 flex-1 overflow-clip"
      data-scrolled-top={scrolledTop || undefined}
      data-scrolled-bottom={scrolledBottom || undefined}
    >
      <div
        data-slot="messages-scroll"
        className="thin-scroll relative h-full scroll-pt-10 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]"
        ref={containerRef}
        tabIndex={-1}
        onScroll={onScroll}
      >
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
                className="conversation-turn relative grid min-w-0 scroll-mt-4 grid-cols-[minmax(0,1fr)] gap-3.5"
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
                    inspectorFocusedPending={latestAssistant ? inspectorFocusedPending : false}
                    pendingSteers={latestAssistant ? pendingSteers : undefined}
                    decideApproval={latestAssistant ? decideApproval : undefined}
                    onInspectArtifact={onInspectArtifact}
                    onPendingApprovalVisibilityChange={
                      latestAssistant ? onPendingApprovalVisibilityChange : undefined
                    }
                    onEditPendingSteer={latestAssistant ? onEditPendingSteer : undefined}
                    onWithdrawPendingSteer={latestAssistant ? onWithdrawPendingSteer : undefined}
                    onCommitPendingSteers={latestAssistant ? onCommitPendingSteers : undefined}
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
        <Button
          variant="outline"
          className="absolute bottom-3.5 left-1/2 z-(--z-float) h-auto min-h-[34px] min-w-[34px] -translate-x-1/2 rounded-full border-input px-2 text-xs shadow-md transition-[color,background-color,border-color,transform] duration-100 active:scale-96 data-[streaming=true]:border-[color-mix(in_oklab,var(--primary-text)_28%,var(--input))] data-[streaming=true]:px-3 data-[streaming=true]:[&_svg]:text-primary-text pointer-coarse:min-h-10 pointer-coarse:min-w-10"
          data-streaming={streaming || undefined}
          aria-label="回到底部"
          title="回到底部"
          onClick={jumpToLatest}
        >
          {streaming ? (
            <>
              <span
                className="size-2 shrink-0 rounded-full bg-primary-text motion-safe:animate-status-pulse"
                aria-hidden="true"
              />
              <span>新内容生成中</span>
            </>
          ) : null}
          <ArrowDown className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  )
}
