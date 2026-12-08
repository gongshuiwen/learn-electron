import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { Message } from '@/api'
import { CopyButton } from '@/components'
import { AttachmentList } from './AttachmentList'

// ~5.5 lines at 15px * 1.55 line-height (~128px); clamp only when meaningfully longer.
const PROMPT_CLAMP_THRESHOLD = 136

export function TurnHeader({ message, latest }: { message: Message; latest: boolean }) {
  const hasText = Boolean(message.content.trim())
  const bodyRef = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    const element = bodyRef.current
    if (!element || !message.content) {
      setOverflows(false)
      return
    }
    const sync = () => {
      const next = element.scrollHeight > PROMPT_CLAMP_THRESHOLD
      setOverflows((previous) => (previous === next ? previous : next))
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    return () => observer.disconnect()
  }, [message.content])

  const clamped = overflows && !expanded

  return (
    <article
      className="message message-user turn-header"
      aria-label="你的消息"
      data-latest={latest || undefined}
    >
      <div className="message-content">
        <AttachmentList files={message.attachments ?? []} />
        {message.content ? (
          <div ref={bodyRef} className="turn-prompt-body" data-clamped={clamped || undefined}>
            <p className="whitespace-pre-wrap">{message.content}</p>
          </div>
        ) : null}
      </div>
      {overflows ? (
        <div className="turn-prompt-expand-bar">
          <button
            type="button"
            className="turn-prompt-expand"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (
              <>
                <ChevronUp aria-hidden="true" />
                <span>收起长提问</span>
              </>
            ) : (
              <>
                <ChevronDown aria-hidden="true" />
                <span>展开完整提问</span>
              </>
            )}
          </button>
        </div>
      ) : null}
      {hasText ? (
        <div className="turn-header-actions">
          <CopyButton text={message.content} subject="消息" label="复制" copiedLabel="已复制" />
        </div>
      ) : null}
    </article>
  )
}
