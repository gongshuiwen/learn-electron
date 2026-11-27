import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { platform } from '@/platform'

export function CopyButton({ text, subject }: { text: string; subject: '回复' | '代码' }) {
  const [feedback, setFeedback] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy(): Promise<void> {
    clearTimeout(timer.current)
    try {
      await platform.copyText(text)
      setFeedback('已复制' + subject)
      timer.current = setTimeout(() => setFeedback(''), 1600)
    } catch {
      setFeedback('复制失败，请重试')
    }
  }

  return (
    <div className="copy-action">
      <button
        type="button"
        className="icon-button"
        aria-label={'复制' + subject}
        title={'复制' + subject}
        onClick={() => void copy()}
      >
        {feedback.startsWith('已复制') ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
      <span role="status">{feedback}</span>
    </div>
  )
}
