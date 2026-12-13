import { readFileSync } from 'node:fs'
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
  THEME_MIX_RATIOS,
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
  expect(
    deriveThemeTokens(THEME_PRESETS.antigravity.light, 'light', 'default').cssVars[
      '--seed-primary-hover'
    ],
  ).toBe('#2b6db6')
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
  for (const mode of ['light', 'dark'] as const) {
    expect(savedJson.boot?.[mode]?.['--seed-primary-hover']).toMatch(/^#[0-9a-f]{6}$/)
    delete savedJson.boot?.[mode]?.['--seed-primary-hover']
  }
  // 已保存的旧主题只缺少启动缓存中的新派生值。
  storage.set(APPEARANCE_STORAGE_KEY, JSON.stringify(savedJson))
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

test('THEME_MIX_RATIOS stays strictly locked to theme.css OKLab color-mix percentages', () => {
  const css = readFileSync(new URL('../../src/styles/theme.css', import.meta.url), 'utf8')
  const readBlock = (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css)
    expect(match, `missing CSS block ${selector}`).not.toBeNull()
    return match![1]!
  }
  const readPct = (block: string, prop: string) => {
    const match = new RegExp(`${prop}:[^;]*?(\\d+(?:\\.\\d+)?)%`).exec(block)
    expect(match, `missing percentage for ${prop}`).not.toBeNull()
    return Number.parseFloat(match![1]!) / 100
  }

  const matrix = [
    { selector: ':root', mode: 'light', contrast: 'default' },
    { selector: ':root.dark', mode: 'dark', contrast: 'default' },
    { selector: ":root[data-contrast='strong']", mode: 'light', contrast: 'strong' },
    { selector: ":root.dark[data-contrast='strong']", mode: 'dark', contrast: 'strong' },
  ] as const

  for (const { selector, mode, contrast } of matrix) {
    const block = readBlock(selector)
    const expected = THEME_MIX_RATIOS[mode][contrast]
    if (mode === 'dark') {
      expect(readPct(block, '--background'), `${selector} canvas`).toBeCloseTo(expected.canvas, 6)
    }
    expect(
      readPct(block, mode === 'light' ? '--sidebar' : '--card'),
      `${selector} aux`,
    ).toBeCloseTo(expected.aux, 6)
    expect(readPct(block, '--border'), `${selector} border`).toBeCloseTo(expected.border, 6)
    expect(readPct(block, '--input'), `${selector} input`).toBeCloseTo(expected.input, 6)
    expect(readPct(block, '--md-body'), `${selector} md`).toBeCloseTo(expected.md, 6)
    expect(readPct(block, '--muted-foreground'), `${selector} muted`).toBeCloseTo(expected.muted, 6)
    expect(readPct(block, '--secondary'), `${selector} accent`).toBeCloseTo(expected.accent, 6)
    expect(readPct(block, '--selected'), `${selector} selected`).toBeCloseTo(expected.selected, 6)
    expect(readPct(block, '--primary-soft'), `${selector} tint`).toBeCloseTo(expected.tint, 6)
  }
})
