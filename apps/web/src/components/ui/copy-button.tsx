import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { platform } from '@/platform'

export function CopyButton({ text, subject }: { text: string; subject: '回复' | '代码' | '消息' }) {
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

  const label = copied ? `${subject}已复制` : `复制${subject}`
  return (
    <span className="relative inline-flex items-center gap-1">
      <button
        type="button"
        className={copied ? 'icon-button is-copied' : 'icon-button'}
        aria-label={`复制${subject}`}
        title={label}
        disabled={!text.trim()}
        onClick={() => void copy()}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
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
