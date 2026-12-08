import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { ThemeSource } from '@ashore/native-bridge'
import { platform } from '@/platform'

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')

function watchSystemTheme(listener: () => void) {
  systemTheme.addEventListener('change', listener)
  return () => systemTheme.removeEventListener('change', listener)
}

export function useAppearance() {
  const [mode, setMode] = useState<ThemeSource>(() => platform.getInitialTheme?.() ?? 'system')
  const [pending, setPending] = useState(() => !platform.getInitialTheme)
  const [themeError, setThemeError] = useState('')
  const mediaDark = useSyncExternalStore(watchSystemTheme, () => systemTheme.matches)
  const dark = platform.kind === 'desktop' || mode === 'system' ? mediaDark : mode === 'dark'

  useEffect(() => {
    if (platform.getInitialTheme) return
    let active = true
    void platform.getTheme().then(
      (saved) => {
        if (active) {
          setMode(saved)
          setPending(false)
        }
      },
      () => {
        if (active) {
          setThemeError('无法读取显示模式。')
          setPending(false)
        }
      },
    )
    return () => {
      active = false
    }
  }, [])

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  async function changeMode(next: ThemeSource): Promise<void> {
    setPending(true)
    setThemeError('')
    try {
      setMode(await platform.setTheme(next))
    } catch {
      setThemeError('显示模式未能保存，请重试。')
    } finally {
      setPending(false)
    }
  }

  return {
    mode,
    pending,
    themeError,
    changeMode,
  }
}

export type AppearanceControls = ReturnType<typeof useAppearance>
