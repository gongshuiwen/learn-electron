import {
  isThemeSource,
  normalizeHexColor,
  type ThemeSource,
  type WindowThemeChrome,
} from '@ashore/native-bridge'

export type { ThemeSource }
export type ThemeContrast = 'default' | 'strong'
export type ThemeMode = 'light' | 'dark'
export type ThemePresetId = 'default' | 'brand' | 'antigravity' | 'notion' | 'claude' | 'midnight'

export interface ThemeSeedColors {
  readonly background: string
  readonly foreground: string
  readonly accent: string
}

export interface ThemeAppearance {
  readonly mode: ThemeSource
  readonly contrast: ThemeContrast
  readonly light: ThemeSeedColors
  readonly dark: ThemeSeedColors
}

export const THEME_PRESETS: Record<
  ThemePresetId,
  { readonly label: string; readonly light: ThemeSeedColors; readonly dark: ThemeSeedColors }
> = {
  default: {
    label: '默认极简',
    light: { background: '#ffffff', foreground: '#0a0a0a', accent: '#171717' },
    dark: { background: '#121212', foreground: '#fafafa', accent: '#f2f2f2' },
  },
  brand: {
    label: '矿石海松青',
    light: { background: '#f9faf9', foreground: '#1d2120', accent: '#136264' },
    dark: { background: '#161818', foreground: '#eef2f1', accent: '#1b6f6a' },
  },
  antigravity: {
    label: 'Antigravity',
    light: { background: '#ffffff', foreground: '#0a0a0c', accent: '#2f75c3' },
    dark: { background: '#070708', foreground: '#ffffff', accent: '#5896e0' },
  },
  notion: {
    label: 'ChatGPT / Notion',
    light: { background: '#ffffff', foreground: '#37352f', accent: '#3183d8' },
    dark: { background: '#191919', foreground: '#ededed', accent: '#529cca' },
  },
  claude: {
    label: 'Claude 暖纸',
    light: { background: '#faf9f5', foreground: '#1c1b18', accent: '#c96442' },
    dark: { background: '#21201e', foreground: '#f2f0ea', accent: '#d97757' },
  },
  midnight: {
    label: '极深纯黑 OLED',
    light: { background: '#ffffff', foreground: '#0a0a0a', accent: '#0a0a0a' },
    dark: { background: '#0a0a0a', foreground: '#f5f5f5', accent: '#ededed' },
  },
}

export const THEME_ACCENT_SWATCHES: Record<ThemeMode, readonly (readonly [string, string])[]> = {
  light: [
    ['#171717', '极简墨黑'],
    ['#136264', '海松青'],
    ['#2f75c3', 'Antigravity 蓝'],
    ['#3183d8', 'Notion 蓝'],
    ['#c96442', 'Claude 暖陶'],
    ['#6d3f8f', '典雅紫'],
  ],
  dark: [
    ['#f2f2f2', '极简近白'],
    ['#1b6f6a', '海松青'],
    ['#5896e0', 'Antigravity 蓝'],
    ['#529cca', 'Notion 蓝'],
    ['#d97757', 'Claude 暖陶'],
    ['#a78bfa', '亮梅紫'],
  ],
}

export const DEFAULT_THEME_APPEARANCE: ThemeAppearance = {
  mode: 'system',
  contrast: 'default',
  light: THEME_PRESETS.default.light,
  dark: THEME_PRESETS.default.dark,
}

export const APPEARANCE_STORAGE_KEY = 'ashore.appearance'

const SEED_CSS_VARS = [
  '--seed-bg',
  '--seed-fg',
  '--seed-accent',
  '--seed-primary-foreground',
  '--seed-primary-hover',
  '--seed-primary-text',
  '--seed-primary-tint',
  '--seed-mix-muted',
] as const

type SeedVarMap = Record<(typeof SEED_CSS_VARS)[number], string>

export interface DerivedThemeTokens {
  readonly cssVars: SeedVarMap
  readonly resolved: {
    readonly background: string
    readonly sidebar: string
    readonly card: string
    readonly border: string
    readonly input: string
    readonly foreground: string
    readonly mutedForeground: string
    readonly accentOnCard: string
    readonly primaryText: string
  }
  readonly aa: {
    readonly passes: boolean
    readonly failCount: number
    readonly minPair: { readonly label: string; readonly ratio: number }
  }
}

interface Rgb {
  readonly r: number
  readonly g: number
  readonly b: number
}

const WHITE: Rgb = { r: 1, g: 1, b: 1 }
const NEAR_BLACK: Rgb = { r: 5 / 255, g: 5 / 255, b: 5 / 255 }

export const THEME_MIX_RATIOS = {
  light: {
    default: {
      aux: 0.018,
      border: 0.09,
      input: 0.15,
      md: 0.94,
      muted: 0.68,
      accent: 0.045,
      selected: 0.085,
      tint: 0.1,
    },
    strong: {
      aux: 0.035,
      border: 0.18,
      input: 0.3,
      md: 0.98,
      muted: 0.78,
      accent: 0.07,
      selected: 0.12,
      tint: 0.14,
    },
  },
  dark: {
    default: {
      aux: 0.055,
      border: 0.145,
      input: 0.27,
      md: 0.92,
      muted: 0.68,
      accent: 0.07,
      selected: 0.105,
      tint: 0.13,
    },
    strong: {
      aux: 0.085,
      border: 0.24,
      input: 0.4,
      md: 0.96,
      muted: 0.8,
      accent: 0.105,
      selected: 0.15,
      tint: 0.18,
    },
  },
} as const

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toSrgb = (c: number) => {
  const x = Math.min(1, Math.max(0, c))
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
}

function rgbToOklab({ r, g, b }: Rgb) {
  const lr = toLinear(r)
  const lg = toLinear(g)
  const lb = toLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  }
}

function oklabToRgb(L: number, a: number, b: number): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return {
    r: toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  }
}

function parseHexRgb(value: string): Rgb | null {
  const hex = normalizeHexColor(value)
  if (!hex) return null
  return {
    r: Number.parseInt(hex.slice(1, 3), 16) / 255,
    g: Number.parseInt(hex.slice(3, 5), 16) / 255,
    b: Number.parseInt(hex.slice(5, 7), 16) / 255,
  }
}

const toHex = ({ r, g, b }: Rgb) =>
  `#${[r, g, b]
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

function mixOklab(c1: Rgb, p1: number, c2: Rgb): Rgb {
  const o1 = rgbToOklab(c1)
  const o2 = rgbToOklab(c2)
  const w2 = 1 - p1
  return oklabToRgb(o1.L * p1 + o2.L * w2, o1.a * p1 + o2.a * w2, o1.b * p1 + o2.b * w2)
}

function alphaOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  const inv = 1 - alpha
  return {
    r: fg.r * alpha + bg.r * inv,
    g: fg.g * alpha + bg.g * inv,
    b: fg.b * alpha + bg.b * inv,
  }
}

const relLum = ({ r, g, b }: Rgb) => {
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrastRatio(c1: Rgb, c2: Rgb): number {
  const l1 = relLum(c1)
  const l2 = relLum(c2)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

export function isThemeContrast(value: unknown): value is ThemeContrast {
  return value === 'default' || value === 'strong'
}

function parseSeedColors(value: unknown): ThemeSeedColors | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Record<string, unknown>
  const background = normalizeHexColor(r.background)
  const foreground = normalizeHexColor(r.foreground)
  const accent = normalizeHexColor(r.accent)
  return background && foreground && accent ? { background, foreground, accent } : null
}

export function parseThemeAppearance(value: unknown): ThemeAppearance | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Record<string, unknown>
  if (!isThemeSource(r.mode) || !isThemeContrast(r.contrast)) return null
  const light = parseSeedColors(r.light)
  const dark = parseSeedColors(r.dark)
  return light && dark ? { mode: r.mode, contrast: r.contrast, light, dark } : null
}

const seedsEqual = (a: ThemeSeedColors, b: ThemeSeedColors) =>
  a.background === b.background && a.foreground === b.foreground && a.accent === b.accent

export function isDefaultThemeAppearance(value: ThemeAppearance): boolean {
  return (
    value.mode === DEFAULT_THEME_APPEARANCE.mode &&
    value.contrast === DEFAULT_THEME_APPEARANCE.contrast &&
    seedsEqual(value.light, DEFAULT_THEME_APPEARANCE.light) &&
    seedsEqual(value.dark, DEFAULT_THEME_APPEARANCE.dark)
  )
}

export function matchThemePreset(
  seeds: ThemeSeedColors,
  mode: ThemeMode,
): ThemePresetId | 'custom' {
  for (const id of Object.keys(THEME_PRESETS) as ThemePresetId[]) {
    if (seedsEqual(THEME_PRESETS[id][mode], seeds)) return id
  }
  return 'custom'
}

export function deriveThemeTokens(
  seeds: ThemeSeedColors,
  mode: ThemeMode,
  contrast: ThemeContrast,
): DerivedThemeTokens {
  const defaults = THEME_PRESETS.default[mode]
  const bg = parseHexRgb(seeds.background) ?? parseHexRgb(defaults.background)!
  const fg = parseHexRgb(seeds.foreground) ?? parseHexRgb(defaults.foreground)!
  const acc = parseHexRgb(seeds.accent) ?? parseHexRgb(defaults.accent)!

  const isDark = mode === 'dark'
  const mix = THEME_MIX_RATIOS[mode][contrast]
  const sidebar = isDark ? bg : mixOklab(fg, mix.aux, bg)
  const card = isDark ? mixOklab(fg, mix.aux, bg) : bg
  const mutedSurface = isDark ? card : sidebar
  const border = mixOklab(fg, mix.border, bg)
  const input = mixOklab(fg, mix.input, bg)
  const mdBody = mixOklab(fg, mix.md, bg)

  const accentOnBg = alphaOver(fg, mix.accent, bg)
  const accentOnSidebar = alphaOver(fg, mix.accent, sidebar)
  const accentOnCard = alphaOver(fg, mix.accent, card)
  const selectedOnSidebar = alphaOver(fg, mix.selected, sidebar)
  const selectedOnCard = alphaOver(fg, mix.selected, card)

  // 自适应 --muted-foreground 混色比例护栏：保证次要文字在全载体、悬停与选中叠层稳过 AA
  const mutedMinCr = (p: number) => {
    const m = mixOklab(fg, p, bg)
    return Math.min(
      contrastRatio(m, bg),
      contrastRatio(m, sidebar),
      contrastRatio(m, card),
      contrastRatio(m, mutedSurface),
      contrastRatio(m, accentOnBg),
      contrastRatio(m, accentOnSidebar),
      contrastRatio(m, accentOnCard),
      contrastRatio(m, selectedOnSidebar),
      contrastRatio(m, selectedOnCard),
    )
  }
  let mutedMix: number = mix.muted
  if (mutedMinCr(mutedMix) < 4.65 && mutedMinCr(1) >= 4.65) {
    let lo = mutedMix
    let hi = 1
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2
      if (mutedMinCr(mid) >= 4.7) hi = mid
      else lo = mid
    }
    mutedMix = Math.min(1, Math.ceil(hi * 200) / 200)
  }
  const mutedForeground = mixOklab(fg, mutedMix, bg)

  // 1. 实心按钮字色 --primary-foreground（数学保底任意强调色 ≥ 4.51:1）
  const useWhiteInk = contrastRatio(WHITE, acc) >= contrastRatio(NEAR_BLACK, acc)
  const primaryForeground = useWhiteInk ? WHITE : NEAR_BLACK
  // 向文字相反的明度偏移，保持实底，不受按钮下方表面的影响。
  const primaryHover = mixOklab(acc, 0.95, useWhiteInk ? { r: 0, g: 0, b: 0 } : WHITE)
  const accLab = rgbToOklab(acc)
  const accC = Math.hypot(accLab.a, accLab.b)
  const accH = accC < 0.0005 ? 0 : Math.atan2(accLab.b, accLab.a)
  const isChromatic = accC >= 0.02

  // 2. 前景强调色 --primary-text（同步驱动 --ring）：针对 background / card / primary-soft / selected 四底校准至 ≥ 4.7:1
  const minTextCr = (c: Rgb) => {
    const tint = isChromatic ? c : fg
    return Math.min(
      contrastRatio(c, bg),
      contrastRatio(c, card),
      contrastRatio(c, alphaOver(tint, mix.tint, card)),
      contrastRatio(c, selectedOnCard),
    )
  }
  let primaryText = acc
  if (minTextCr(primaryText) < 4.65) {
    const targetDarker = relLum(bg) > 0.35
    let best = primaryText
    let bestCr = minTextCr(primaryText)
    for (const scale of [1, 0.85, 0.7, 0.5]) {
      const C = accC * scale
      let lo = targetDarker ? 0.08 : accLab.L
      let hi = targetDarker ? accLab.L : 0.96
      let found: Rgb | null = null
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2
        const cand = oklabToRgb(mid, C * Math.cos(accH), C * Math.sin(accH))
        const cr = minTextCr(cand)
        if (cr > bestCr) {
          bestCr = cr
          best = cand
        }
        if (cr >= 4.75) {
          found = cand
          if (targetDarker) lo = mid
          else hi = mid
        } else if (targetDarker) hi = mid
        else lo = mid
      }
      if (found) {
        primaryText = found
        break
      }
    }
    if (minTextCr(primaryText) < 4.65) primaryText = best
  }

  const primaryTint = isChromatic ? primaryText : fg
  const checks: readonly [string, number][] = [
    ['--foreground / --background', contrastRatio(fg, bg)],
    ['--foreground / --card', contrastRatio(fg, card)],
    ['--foreground / --selected(浮层)', contrastRatio(fg, selectedOnCard)],
    ['--md-body / --background', contrastRatio(mdBody, bg)],
    ['--muted-foreground / --sidebar', contrastRatio(mutedForeground, sidebar)],
    ['--muted-foreground / --accent(侧栏)', contrastRatio(mutedForeground, accentOnSidebar)],
    ['--muted-foreground / --accent(浮层)', contrastRatio(mutedForeground, accentOnCard)],
    ['--muted-foreground / --selected(侧栏)', contrastRatio(mutedForeground, selectedOnSidebar)],
    ['--muted-foreground / --selected(浮层)', contrastRatio(mutedForeground, selectedOnCard)],
    ['--primary-text / --background', contrastRatio(primaryText, bg)],
    [
      '--primary-text / --primary-soft',
      contrastRatio(primaryText, alphaOver(primaryTint, mix.tint, card)),
    ],
    ['--primary-text / --selected(浮层)', contrastRatio(primaryText, selectedOnCard)],
    ['--primary-foreground / --primary', contrastRatio(primaryForeground, acc)],
    ['--primary-foreground / --primary-hover', contrastRatio(primaryForeground, primaryHover)],
  ]

  let minPair = { label: checks[0]![0], ratio: checks[0]![1] }
  let failCount = 0
  for (const [label, ratio] of checks) {
    if (ratio < minPair.ratio) minPair = { label, ratio }
    if (ratio < 4.5) failCount++
  }

  const pct = (ratio: number) => `${+(ratio * 100).toFixed(1)}%`
  const bgHex = toHex(bg)
  const fgHex = toHex(fg)
  const primaryTextHex = toHex(primaryText)

  return {
    cssVars: {
      '--seed-bg': bgHex,
      '--seed-fg': fgHex,
      '--seed-accent': toHex(acc),
      '--seed-primary-foreground': toHex(primaryForeground),
      '--seed-primary-hover': toHex(primaryHover),
      '--seed-primary-text': primaryTextHex,
      '--seed-primary-tint': toHex(primaryTint),
      '--seed-mix-muted': pct(mutedMix),
    },
    resolved: {
      background: bgHex,
      sidebar: toHex(sidebar),
      card: toHex(card),
      border: toHex(border),
      input: toHex(input),
      foreground: fgHex,
      mutedForeground: toHex(mutedForeground),
      accentOnCard: toHex(accentOnCard),
      primaryText: primaryTextHex,
    },
    aa: { passes: failCount === 0, failCount, minPair },
  }
}

export function toWindowThemeChrome(
  appearance: ThemeAppearance,
  lightDerived: DerivedThemeTokens,
  darkDerived: DerivedThemeTokens,
): WindowThemeChrome {
  return {
    mode: appearance.mode,
    light: {
      background: lightDerived.resolved.background,
      symbolFocused: lightDerived.resolved.foreground,
      symbolBlurred: lightDerived.resolved.mutedForeground,
    },
    dark: {
      background: darkDerived.resolved.background,
      symbolFocused: darkDerived.resolved.foreground,
      symbolBlurred: darkDerived.resolved.mutedForeground,
    },
  }
}

export function readStoredAppearance(): ThemeAppearance {
  try {
    const raw = globalThis.localStorage?.getItem(APPEARANCE_STORAGE_KEY)
    return raw
      ? (parseThemeAppearance(JSON.parse(raw)) ?? DEFAULT_THEME_APPEARANCE)
      : DEFAULT_THEME_APPEARANCE
  } catch {
    return DEFAULT_THEME_APPEARANCE
  }
}

export function saveStoredAppearance(
  appearance: ThemeAppearance,
  lightDerived?: DerivedThemeTokens,
  darkDerived?: DerivedThemeTokens,
): void {
  try {
    if (isDefaultThemeAppearance(appearance)) {
      globalThis.localStorage?.removeItem(APPEARANCE_STORAGE_KEY)
      return
    }
    const light = lightDerived ?? deriveThemeTokens(appearance.light, 'light', appearance.contrast)
    const dark = darkDerived ?? deriveThemeTokens(appearance.dark, 'dark', appearance.contrast)
    globalThis.localStorage?.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ ...appearance, boot: { light: light.cssVars, dark: dark.cssVars } }),
    )
  } catch {
    // Allow live appearance switching even when browser storage is blocked.
  }
}

export function applyThemeToDocument(
  dark: boolean,
  appearance: ThemeAppearance,
  activeDerived: DerivedThemeTokens,
): void {
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  if (appearance.contrast === 'strong') root.dataset.contrast = 'strong'
  else delete root.dataset.contrast
  for (const name of SEED_CSS_VARS) root.style.setProperty(name, activeDerived.cssVars[name])
  const seeds = dark ? appearance.dark : appearance.light
  root.dataset.themeSig = `${dark ? 'dark' : 'light'}:${appearance.contrast}:${seeds.background}:${seeds.foreground}:${seeds.accent}`
}

export function clearDocumentTheme(): void {
  const root = document.documentElement
  root.classList.remove('dark')
  delete root.dataset.contrast
  delete root.dataset.themeSig
  for (const name of SEED_CSS_VARS) root.style.removeProperty(name)
}

export function resolveMermaidThemeColors(dark: boolean) {
  const appearance = readStoredAppearance()
  const contrast: ThemeContrast =
    globalThis.document?.documentElement.dataset.contrast === 'strong'
      ? 'strong'
      : appearance.contrast
  const mode: ThemeMode = dark ? 'dark' : 'light'
  const { resolved } = deriveThemeTokens(appearance[mode], mode, contrast)
  return {
    bg: resolved.card,
    fg: resolved.foreground,
    accent: resolved.primaryText,
    line: resolved.input,
    muted: resolved.mutedForeground,
    surface: resolved.accentOnCard,
    border: resolved.input,
  }
}
