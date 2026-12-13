import { useEffect, useState } from 'react'

export function useLiveNowMs(active: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  return active ? now : undefined
}

export function useLiveElapsedMs(
  startedAt: string | undefined,
  active: boolean,
): number | undefined {
  const now = useLiveNowMs(Boolean(active && startedAt))
  if (now === undefined || !startedAt) return undefined
  const started = Date.parse(startedAt)
  if (!Number.isFinite(started)) return undefined
  return Math.max(0, now - started)
}
