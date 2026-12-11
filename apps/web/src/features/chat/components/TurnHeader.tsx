import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { Message } from '@/api'
import { CopyButton } from '@/components'
import { AttachmentList } from './AttachmentList'

// ~5.5 lines at 15px * 1.55 line-height (~128px); clamp only when meaningfully longer.
const PROMPT_CLAMP_THRESHOLD = 136

export function TurnHeader({ message }: { message: Message }) {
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
      className="message turn-header relative flex w-fit min-w-0 flex-col justify-self-end bg-accent text-start"
      aria-label="你的消息"
    >
      <div className="message-content min-w-0 text-base leading-[1.56] wrap-anywhere">
        <AttachmentList files={message.attachments ?? []} />
        {message.content ? (
          <div
            ref={bodyRef}
            className="turn-prompt-body min-w-0"
            data-clamped={clamped || undefined}
          >
            <p className="whitespace-pre-wrap text-pretty">{message.content}</p>
          </div>
        ) : null}
      </div>
      {overflows ? (
        <div className="mt-1 flex items-center">
          <button
            type="button"
            className="-ms-2 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors duration-100 hover:bg-foreground/10 hover:text-foreground [&_svg]:size-3.5 [&_svg]:shrink-0"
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
        <div className="turn-header-actions inline-flex items-center rounded-md border border-border bg-card">
          <CopyButton
            text={message.content}
            subject="消息"
            label="复制"
            copiedLabel="已复制"
            className="h-5 min-w-[56px] [&_svg]:size-3"
          />
        </div>
      ) : null}
    </article>
  )
}
