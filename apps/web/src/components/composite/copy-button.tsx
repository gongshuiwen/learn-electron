import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib'
import { platform } from '@/platform'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { iconButtonVariants } from './icon-button-styles'

export function CopyButton({
  text,
  subject,
  label,
  copiedLabel,
  size = 'xs',
  className,
}: {
  text: string
  subject: '回复' | '代码' | '消息' | '公式'
  label?: string
  copiedLabel?: string
  size?: 'md' | 'sm' | 'xs'
  className?: string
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
  const buttonClass = label
    ? cn(
        'inline-flex items-center justify-center gap-1 rounded-sm px-[5px] text-xs whitespace-nowrap text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0',
        copied && 'is-copied text-success',
        className,
      )
    : cn(iconButtonVariants({ size }), copied && 'is-copied text-success', className)
  const button = (
    <button
      type="button"
      data-slot="copy-button"
      data-copied={copied || undefined}
      className={buttonClass}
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
        <span data-copy-error="" className="copy-error text-xs text-foreground" role="alert">
          复制失败，请重试
        </span>
      ) : null}
    </span>
  )
}
