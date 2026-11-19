import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { ThemeSource } from '@learn-electron/native-bridge'
import { platform } from '@/platform'

export const palettes = [
  ['cloud', '云白 · 青绿'],
  ['original', '原版 · 青绿'],
  ['pine', '雾白 · 墨绿'],
  ['slate', '青灰 · 靛蓝'],
  ['clay', '纸白 · 陶土'],
] as const

const defaults = {
  palette: 'cloud',
  textSize: 'standard',
  density: 'comfortable',
} as const
const key = 'learn-electron.appearance.v1'

type Preferences = {
  palette: (typeof palettes)[number][0]
  textSize: 'small' | 'standard' | 'large'
  density: 'comfortable' | 'compact'
}

function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Preferences> | null
    return {
      palette: palettes.find(([id]) => id === value?.palette)?.[0] ?? defaults.palette,
      textSize:
        value?.textSize === 'small' || value?.textSize === 'large'
          ? value.textSize
          : defaults.textSize,
      density: value?.density === 'compact' ? value.density : defaults.density,
    }
  } catch {
    return defaults
  }
}

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')

function watchSystemTheme(listener: () => void) {
  systemTheme.addEventListener('change', listener)
  return () => systemTheme.removeEventListener('change', listener)
}

export function useAppearance() {
  const [preferences, setPreferences] = useState(readPreferences)
  const [mode, setMode] = useState<ThemeSource>('system')
  const [pending, setPending] = useState(true)
  const [themeError, setThemeError] = useState('')
  const [storageError, setStorageError] = useState(false)
  const mediaDark = useSyncExternalStore(watchSystemTheme, () => systemTheme.matches)
  const dark = platform.kind === 'desktop' || mode === 'system' ? mediaDark : mode === 'dark'

  useEffect(() => {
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
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    const { dataset } = root
    dataset.palette = preferences.palette
    dataset.textSize = preferences.textSize
    dataset.density = preferences.density
  }, [dark, preferences])

  function update(next: Preferences): void {
    setPreferences(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }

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
    preferences,
    mode,
    pending,
    themeError,
    storageError,
    dark,
    isDefault:
      mode === 'system' &&
      preferences.palette === defaults.palette &&
      preferences.textSize === defaults.textSize &&
      preferences.density === defaults.density,
    update,
    changeMode,
    reset: () => {
      update(defaults)
      if (mode !== 'system' || themeError) void changeMode('system')
    },
  }
}

export type AppearanceControls = ReturnType<typeof useAppearance>
