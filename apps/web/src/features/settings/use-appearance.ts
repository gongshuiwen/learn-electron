import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { isThemePalette, type ThemePalette, type ThemeSource } from '@ashore/native-bridge'
import { platform } from '@/platform'

const PALETTE_STORAGE_KEY = 'ashore.palette'
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')

export type { ThemePalette }

function readCachedPalette(): ThemePalette {
  try {
    const raw = window.localStorage.getItem(PALETTE_STORAGE_KEY)
    return isThemePalette(raw) ? raw : 'default'
  } catch {
    return 'default'
  }
}

function syncCachedPalette(palette: ThemePalette): void {
  try {
    if (palette === 'default') window.localStorage.removeItem(PALETTE_STORAGE_KEY)
    else window.localStorage.setItem(PALETTE_STORAGE_KEY, palette)
  } catch {
    // Allow live palette switching even when browser storage is blocked.
  }
}

function applyPalette(palette: ThemePalette): void {
  if (palette === 'brand') document.documentElement.dataset.palette = 'brand'
  else delete document.documentElement.dataset.palette
}

function watchSystemTheme(listener: () => void) {
  systemTheme.addEventListener('change', listener)
  return () => systemTheme.removeEventListener('change', listener)
}

export function useAppearance() {
  const [mode, setMode] = useState<ThemeSource>(() => platform.getInitialTheme?.() ?? 'system')
  const [palette, setPalette] = useState<ThemePalette>(
    () => platform.getInitialPalette?.() ?? readCachedPalette(),
  )
  const [pending, setPending] = useState(() => !platform.getInitialTheme)
  const [themeError, setThemeError] = useState('')
  const mediaDark = useSyncExternalStore(watchSystemTheme, () => systemTheme.matches)
  const dark = platform.kind === 'desktop' || mode === 'system' ? mediaDark : mode === 'dark'

  useEffect(() => {
    if (platform.getInitialTheme && platform.getInitialPalette) return
    let active = true
    void Promise.all([platform.getTheme(), platform.getPalette()]).then(
      ([savedMode, savedPalette]) => {
        if (!active) return
        setMode(savedMode)
        setPalette(savedPalette)
        syncCachedPalette(savedPalette)
        setPending(false)
      },
      () => {
        if (!active) return
        setThemeError('无法读取外观设置。')
        setPending(false)
      },
    )
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (platform.kind !== 'web') return
    const onStorage = (event: StorageEvent) => {
      if (event.key === PALETTE_STORAGE_KEY || event.key === null) {
        setPalette(readCachedPalette())
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  useLayoutEffect(() => {
    applyPalette(palette)
  }, [palette])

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

  async function changePalette(next: ThemePalette): Promise<void> {
    setPending(true)
    setThemeError('')
    try {
      const saved = await platform.setPalette(next)
      setPalette(saved)
      syncCachedPalette(saved)
    } catch {
      setThemeError('主题风格未能保存，请重试。')
    } finally {
      setPending(false)
    }
  }

  async function resetAppearance(): Promise<void> {
    setPending(true)
    setThemeError('')
    try {
      if (palette !== 'default') {
        const saved = await platform.setPalette('default')
        setPalette(saved)
        syncCachedPalette(saved)
      }
      if (mode !== 'system') {
        setMode(await platform.setTheme('system'))
      }
    } catch {
      setThemeError('外观设置未能恢复默认，请重试。')
    } finally {
      setPending(false)
    }
  }

  return {
    mode,
    palette,
    pending,
    themeError,
    changeMode,
    changePalette,
    resetAppearance,
  }
}

export type AppearanceControls = ReturnType<typeof useAppearance>
