import { useCallback, useEffect, useRef, useState } from 'react'
import { platform } from '@/platform'

export function useCopyFeedback(durationMs = 1600) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      clearTimeout(timer.current)
      setError(false)
      try {
        await platform.copyText(text)
        setCopied(true)
        timer.current = setTimeout(() => setCopied(false), durationMs)
        return true
      } catch {
        setCopied(false)
        setError(true)
        return false
      }
    },
    [durationMs],
  )

  return { copied, error, copy }
}
