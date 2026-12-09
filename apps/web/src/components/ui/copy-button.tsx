import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { platform } from '@/platform'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'

export function CopyButton({
  text,
  subject,
  label,
  copiedLabel,
}: {
  text: string
  subject: '回复' | '代码' | '消息' | '公式'
  label?: string
  copiedLabel?: string
}) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy(): Promise<void> {
    clearTimeout(timer.current)
    setError(false)
    try {
      await platform.copyText(text)
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
      setError(true)
    }
  }

  const tipLabel = copied ? `${subject}已复制` : `复制${subject}`
  const baseClass = label ? 'copy-button-labeled' : 'icon-button'
  const button = (
    <button
      type="button"
      className={copied ? `${baseClass} is-copied` : baseClass}
      aria-label={`复制${subject}`}
      title={label ? tipLabel : undefined}
      disabled={!text.trim()}
      onClick={() => void copy()}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {label ? <span>{copied ? (copiedLabel ?? label) : label}</span> : null}
    </button>
  )

  return (
    <span className="relative inline-flex items-center gap-1">
      {label ? (
        button
      ) : (
        <Tooltip>
          <TooltipTrigger render={button} />
          <TooltipContent side="top">{tipLabel}</TooltipContent>
        </Tooltip>
      )}
      <span className="sr-only" role="status">
        {copied ? `已复制${subject}` : ''}
      </span>
      {error ? (
        <span className="copy-error" role="alert">
          复制失败，请重试
        </span>
      ) : null}
    </span>
  )
}
