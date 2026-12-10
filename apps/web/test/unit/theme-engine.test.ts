import { afterEach, expect, test, vi } from 'vitest'
import {
  DEFAULT_WINDOW_THEME_CHROME,
  normalizeHexColor,
  parseWindowThemeChrome,
} from '@ashore/native-bridge'
import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_THEME_APPEARANCE,
  deriveThemeTokens,
  isDefaultThemeAppearance,
  matchThemePreset,
  parseThemeAppearance,
  readStoredAppearance,
  resolveMermaidThemeColors,
  saveStoredAppearance,
  THEME_PRESETS,
  toWindowThemeChrome,
  type ThemeContrast,
  type ThemeMode,
  type ThemePresetId,
} from '@/lib'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('all 6 built-in presets across light/dark and default/strong contrasts pass WCAG 2.1 AA', () => {
  const modes: readonly ThemeMode[] = ['light', 'dark']
  const contrasts: readonly ThemeContrast[] = ['default', 'strong']

  for (const presetId of Object.keys(THEME_PRESETS) as ThemePresetId[]) {
    const preset = THEME_PRESETS[presetId]
    for (const mode of modes) {
      expect(matchThemePreset(preset[mode], mode)).toBe(presetId)
      for (const contrast of contrasts) {
        const derived = deriveThemeTokens(preset[mode], mode, contrast)
        expect(
          derived.aa.passes,
          `${presetId}/${mode}/${contrast} failed (${derived.aa.minPair.label}: ${derived.aa.minPair.ratio.toFixed(2)}:1)`,
        ).toBe(true)
        expect(derived.aa.minPair.ratio).toBeGreaterThanOrEqual(4.5)
      }
    }
  }
})

test('extreme custom accent colors are auto-calibrated to meet WCAG 2.1 AA in both modes', () => {
  const extremeAccents = ['#eab308', '#7c3aed', '#00ffff', '#808080', '#ffffff', '#000000']
  for (const mode of ['light', 'dark'] as const) {
    const base = THEME_PRESETS.default[mode]
    for (const contrast of ['default', 'strong'] as const) {
      for (const accent of extremeAccents) {
        const derived = deriveThemeTokens({ ...base, accent }, mode, contrast)
        expect(
          derived.aa.passes,
          `custom accent ${accent} (${mode}/${contrast}) failed: ${derived.aa.minPair.label} = ${derived.aa.minPair.ratio.toFixed(2)}:1`,
        ).toBe(true)
      }
    }
  }
  expect(matchThemePreset({ ...THEME_PRESETS.default.light, accent: '#7c3aed' }, 'light')).toBe(
    'custom',
  )
})

test('strict validators normalize hex values, strip extra keys, and reject invalid payloads', () => {
  expect(normalizeHexColor(' #ABCDEF ')).toBe('#abcdef')
  expect(normalizeHexColor('#fff')).toBeNull()
  expect(normalizeHexColor('not-a-color')).toBeNull()

  const parsedChrome = parseWindowThemeChrome({
    mode: 'dark',
    extra: 'ignored',
    light: { background: '#FFFFFF', symbolFocused: '#0A0A0A', symbolBlurred: '#5B5B5B', junk: 1 },
    dark: { background: '#121212', symbolFocused: '#FAFAFA', symbolBlurred: '#989898' },
  })
  expect(parsedChrome).toEqual({
    mode: 'dark',
    light: { background: '#ffffff', symbolFocused: '#0a0a0a', symbolBlurred: '#5b5b5b' },
    dark: { background: '#121212', symbolFocused: '#fafafa', symbolBlurred: '#989898' },
  })
  expect(parseWindowThemeChrome({ mode: 'invalid', light: {}, dark: {} })).toBeNull()
  expect(
    parseWindowThemeChrome({
      ...DEFAULT_WINDOW_THEME_CHROME,
      light: { ...DEFAULT_WINDOW_THEME_CHROME.light, background: 'rgb(0,0,0)' },
    }),
  ).toBeNull()

  const parsedAppearance = parseThemeAppearance({
    mode: 'light',
    contrast: 'strong',
    light: { background: '#FAF9F5', foreground: '#1C1B18', accent: '#C96442' },
    dark: { background: '#21201E', foreground: '#F2F0EA', accent: '#D97757' },
    unknown: true,
  })
  expect(parsedAppearance).toEqual({
    mode: 'light',
    contrast: 'strong',
    light: THEME_PRESETS.claude.light,
    dark: THEME_PRESETS.claude.dark,
  })
  expect(parseThemeAppearance({ mode: 'system', contrast: 'extreme' })).toBeNull()

  const lightDefault = deriveThemeTokens(DEFAULT_THEME_APPEARANCE.light, 'light', 'default')
  const darkDefault = deriveThemeTokens(DEFAULT_THEME_APPEARANCE.dark, 'dark', 'default')
  expect(toWindowThemeChrome(DEFAULT_THEME_APPEARANCE, lightDefault, darkDefault)).toEqual(
    DEFAULT_WINDOW_THEME_CHROME,
  )
})

test('appearance storage defaults cleanly, recovers from corrupt JSON, and clears when reset', () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
  })

  expect(readStoredAppearance()).toEqual(DEFAULT_THEME_APPEARANCE)
  expect(isDefaultThemeAppearance(DEFAULT_THEME_APPEARANCE)).toBe(true)

  storage.set(APPEARANCE_STORAGE_KEY, '{broken')
  expect(readStoredAppearance()).toEqual(DEFAULT_THEME_APPEARANCE)

  const custom = {
    mode: 'dark' as const,
    contrast: 'strong' as const,
    light: THEME_PRESETS.antigravity.light,
    dark: THEME_PRESETS.brand.dark,
  }
  saveStoredAppearance(custom)
  const rawSaved = storage.get(APPEARANCE_STORAGE_KEY)
  expect(rawSaved).toBeDefined()
  const savedJson = JSON.parse(rawSaved!) as {
    boot?: { light?: Record<string, string>; dark?: Record<string, string> }
  }
  expect(savedJson.boot?.light?.['--seed-accent']).toBe(THEME_PRESETS.antigravity.light.accent)
  expect(savedJson.boot?.dark?.['--seed-accent']).toBe(THEME_PRESETS.brand.dark.accent)
  expect(readStoredAppearance()).toEqual(custom)

  for (const dark of [false, true]) {
    const mermaid = resolveMermaidThemeColors(dark)
    for (const color of Object.values(mermaid)) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/)
    }
  }

  saveStoredAppearance(DEFAULT_THEME_APPEARANCE)
  expect(storage.has(APPEARANCE_STORAGE_KEY)).toBe(false)
  expect(readStoredAppearance()).toEqual(DEFAULT_THEME_APPEARANCE)
})
