import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { normalizeHexColor, type WindowThemeChrome } from '@ashore/native-bridge'
import {
  APPEARANCE_STORAGE_KEY,
  applyThemeToDocument,
  DEFAULT_THEME_APPEARANCE,
  deriveThemeTokens,
  isDefaultThemeAppearance,
  readStoredAppearance,
  saveStoredAppearance,
  THEME_PRESETS,
  toWindowThemeChrome,
  type ThemeAppearance,
  type ThemeContrast,
  type ThemeMode,
  type ThemePresetId,
  type ThemeSeedColors,
  type ThemeSource,
} from '@/lib'
import { platform } from '@/platform'

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')

function watchSystemTheme(listener: () => void) {
  systemTheme.addEventListener('change', listener)
  return () => systemTheme.removeEventListener('change', listener)
}

export function useAppearance() {
  const [appearance, setAppearance] = useState<ThemeAppearance>(readStoredAppearance)
  const [themeError, setThemeError] = useState('')
  const mediaDark = useSyncExternalStore(watchSystemTheme, () => systemTheme.matches)
  const dark = appearance.mode === 'system' ? mediaDark : appearance.mode === 'dark'
  const activeMode: ThemeMode = dark ? 'dark' : 'light'

  const lightDerived = useMemo(
    () => deriveThemeTokens(appearance.light, 'light', appearance.contrast),
    [appearance.light, appearance.contrast],
  )
  const darkDerived = useMemo(
    () => deriveThemeTokens(appearance.dark, 'dark', appearance.contrast),
    [appearance.dark, appearance.contrast],
  )
  const activeDerived = dark ? darkDerived : lightDerived
  const windowChrome = useMemo(
    () => toWindowThemeChrome(appearance, lightDerived, darkDerived),
    [appearance, lightDerived, darkDerived],
  )

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const debounceSyncRef = useRef(false)
  const latestChromeRef = useRef<WindowThemeChrome>(windowChrome)
  const appliedModeRef = useRef<{ dark: boolean; contrast: ThemeContrast } | null>(null)

  useLayoutEffect(() => {
    const prev = appliedModeRef.current
    const shouldFreeze =
      prev !== null && (prev.dark !== dark || prev.contrast !== appearance.contrast)
    appliedModeRef.current = { dark, contrast: appearance.contrast }

    const root = document.documentElement
    if (shouldFreeze) root.dataset.themeSwitching = ''
    applyThemeToDocument(dark, appearance, activeDerived)
    if (!shouldFreeze) return

    // 强制同步冲刷一帧样式后再恢复过渡，消除深浅或对比度切换瞬间的拼块感。
    void root.offsetHeight
    const frame = requestAnimationFrame(() => {
      delete root.dataset.themeSwitching
    })
    return () => {
      cancelAnimationFrame(frame)
      delete root.dataset.themeSwitching
    }
  }, [dark, appearance, activeDerived])

  useEffect(() => {
    latestChromeRef.current = windowChrome
    const syncNative = platform.syncWindowTheme
    if (!syncNative) return
    clearTimeout(syncTimerRef.current)
    const run = (chrome: WindowThemeChrome) => {
      void syncNative(chrome).then(
        () => setThemeError(''),
        () => setThemeError('桌面窗口主题未能同步，请重试。'),
      )
    }
    if (!debounceSyncRef.current) {
      run(windowChrome)
      return
    }
    debounceSyncRef.current = false
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = undefined
      run(latestChromeRef.current)
    }, 120)
  }, [windowChrome])

  useEffect(
    () => () => {
      if (syncTimerRef.current === undefined) return
      clearTimeout(syncTimerRef.current)
      syncTimerRef.current = undefined
      void platform.syncWindowTheme?.(latestChromeRef.current).catch(() => {})
    },
    [],
  )

  useEffect(() => {
    if (platform.kind !== 'web') return
    const onStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) {
        setAppearance(readStoredAppearance())
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  function commit(updater: (current: ThemeAppearance) => ThemeAppearance, debounceNative = false) {
    debounceSyncRef.current = debounceNative
    setThemeError('')
    setAppearance((current) => {
      const next = updater(current)
      if (next !== current) saveStoredAppearance(next)
      return next
    })
  }

  return {
    mode: appearance.mode,
    contrast: appearance.contrast,
    activeMode,
    appearance,
    lightDerived,
    darkDerived,
    activeDerived,
    isDefault: isDefaultThemeAppearance(appearance),
    themeError,
    changeMode: (next: ThemeSource) =>
      commit((cur) => (cur.mode === next ? cur : { ...cur, mode: next })),
    changeContrast: (next: ThemeContrast) =>
      commit((cur) => (cur.contrast === next ? cur : { ...cur, contrast: next })),
    applyPreset: (targetMode: ThemeMode, presetId: ThemePresetId) =>
      commit((cur) => ({ ...cur, [targetMode]: { ...THEME_PRESETS[presetId][targetMode] } })),
    updateSeedColor: (
      targetMode: ThemeMode,
      field: keyof ThemeSeedColors,
      rawHex: string,
      options?: { immediate?: boolean },
    ) => {
      const normalized = normalizeHexColor(rawHex)
      if (!normalized) return
      commit(
        (cur) =>
          cur[targetMode][field] === normalized
            ? cur
            : { ...cur, [targetMode]: { ...cur[targetMode], [field]: normalized } },
        !options?.immediate,
      )
    },
    resetAppearance: () => commit(() => DEFAULT_THEME_APPEARANCE),
    exportAppearanceJson: () => JSON.stringify(appearance, null, 2),
  }
}

export type AppearanceControls = ReturnType<typeof useAppearance>
