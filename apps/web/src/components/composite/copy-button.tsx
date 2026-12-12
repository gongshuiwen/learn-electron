import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useCopyFeedback } from './use-copy-feedback'

const iconSizeMap = {
  md: 'icon',
  sm: 'icon-sm',
  xs: 'icon-xs',
} as const

export function CopyButton({
  text,
  subject,
  label,
  copiedLabel,
  size = 'xs',
  className,
}: {
  text: string
  subject: '回复' | '代码' | '消息' | '公式' | '内容'
  label?: string
  copiedLabel?: string
  size?: 'md' | 'sm' | 'xs'
  className?: string
}) {
  const { copied, error, copy } = useCopyFeedback(1600)

  const tipLabel = copied ? `${subject}已复制` : `复制${subject}`
  const button = (
    <Button
      variant="ghost"
      size={label ? 'xs' : iconSizeMap[size]}
      data-slot="copy-button"
      data-copied={copied || undefined}
      className={cn(
        label
          ? 'h-auto rounded-sm px-[5px] py-0 font-normal text-muted-foreground [&_svg]:size-3.5'
          : 'text-muted-foreground',
        copied && 'is-copied text-success hover:text-success',
        className,
      )}
      aria-label={`复制${subject}`}
      title={label ? tipLabel : undefined}
      disabled={!text.trim()}
      onClick={() => void copy(text)}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {label ? <span>{copied ? (copiedLabel ?? label) : label}</span> : null}
    </Button>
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
