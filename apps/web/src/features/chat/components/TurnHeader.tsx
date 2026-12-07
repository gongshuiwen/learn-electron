import type { Message } from '@/api'
import { CopyButton } from '@/components'
import { AttachmentList } from './AttachmentList'

export function TurnHeader({ message, latest }: { message: Message; latest: boolean }) {
  const hasText = Boolean(message.content.trim())

  return (
    <article
      className="message message-user turn-header"
      aria-label="你的消息"
      data-latest={latest || undefined}
      data-copyable={hasText || undefined}
    >
      <div className="message-content">
        <AttachmentList files={message.attachments ?? []} />
        {message.content ? <p className="whitespace-pre-wrap">{message.content}</p> : null}
      </div>
      {hasText ? (
        <div className="message-actions turn-header-actions">
          <CopyButton text={message.content} subject="消息" />
        </div>
      ) : null}
    </article>
  )
}
