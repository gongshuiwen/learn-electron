import type { Message } from '@/api'
import { CopyButton } from '@/components'
import { AttachmentList } from './AttachmentList'

export function TurnHeader({
  message,
  turnNumber,
  latest,
}: {
  message: Message
  turnNumber: number
  latest: boolean
}) {
  const hasText = Boolean(message.content.trim())

  return (
    <article
      className="message message-user turn-header"
      aria-label="你的消息"
      data-latest={latest || undefined}
    >
      <div className="turn-header-meta">
        <span className="turn-header-index">第 {turnNumber} 轮</span>
        {hasText ? (
          <div className="message-actions">
            <CopyButton text={message.content} subject="消息" />
          </div>
        ) : null}
      </div>
      <div className="message-content">
        <AttachmentList files={message.attachments ?? []} />
        {message.content ? <p className="whitespace-pre-wrap">{message.content}</p> : null}
      </div>
    </article>
  )
}
