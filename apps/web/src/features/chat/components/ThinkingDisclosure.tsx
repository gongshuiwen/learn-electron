import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'

export function ThinkingDisclosure({
  thinking,
  streaming,
  hasContent,
  hasToolSteps,
  interrupted,
}: {
  thinking?: string | undefined
  streaming: boolean
  hasContent: boolean
  hasToolSteps: boolean
  interrupted: boolean
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const autoFollowRef = useRef(true)

  const thinkingActive = streaming && Boolean(thinking) && !hasContent && !hasToolSteps
  const open = manualOpen ?? thinkingActive

  useLayoutEffect(() => {
    const element = bodyRef.current
    if (!element || !open || !thinkingActive || !autoFollowRef.current) return
    element.scrollTop = element.scrollHeight
  }, [open, thinking, thinkingActive])

  if (!thinking) return null

  const label = thinkingActive
    ? '正在思考…'
    : interrupted && !hasContent
      ? '思考过程（未完成）'
      : '思考过程'

  return (
    <details className="thinking-disclosure" open={open} data-active={thinkingActive || undefined}>
      <summary
        aria-expanded={open}
        onClick={(event) => {
          event.preventDefault()
          const next = !open
          if (next) autoFollowRef.current = true
          setManualOpen(next)
        }}
      >
        <ChevronRight className="thinking-disclosure-chevron" aria-hidden="true" />
        {thinkingActive ? <span className="loading-dot" aria-hidden="true" /> : null}
        <span>{label}</span>
      </summary>
      <div
        ref={bodyRef}
        className="thinking-disclosure-body"
        role="region"
        aria-label="思考过程内容"
        onScroll={(event) => {
          const element = event.currentTarget
          autoFollowRef.current =
            element.scrollHeight - element.clientHeight - element.scrollTop <= 24
        }}
      >
        <p className="whitespace-pre-wrap">{thinking}</p>
      </div>
    </details>
  )
}
