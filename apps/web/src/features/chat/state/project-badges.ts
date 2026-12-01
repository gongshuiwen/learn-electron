import type { Project } from '@/api'

export const projectBadgeHues = ['pine', 'slate', 'ochre', 'plum', 'rust', 'moss'] as const

export type ProjectBadgeHue = (typeof projectBadgeHues)[number]

export const projectBadgeHueLabels: Record<ProjectBadgeHue, string> = {
  pine: '墨绿',
  slate: '岩蓝',
  ochre: '暖赭',
  plum: '暮紫',
  rust: '砖红',
  moss: '苔绿',
}

export interface ProjectBadgeOverride {
  abbr?: string | undefined
  hue?: ProjectBadgeHue | undefined
}

export interface ResolvedProjectBadge {
  abbr: string
  hue: ProjectBadgeHue
  customized: boolean
}

const storageKey = 'ashore.project-badges.v1'
const maxStoredOverrides = 200
const hueSet = new Set<string>(projectBadgeHues)
const cjkPattern = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

export function isProjectBadgeHue(value: unknown): value is ProjectBadgeHue {
  return typeof value === 'string' && hueSet.has(value)
}

export function normalizeProjectAbbr(raw: string): string {
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\p{Cc}\s]+/gu, '')
    .trim()
  if (!cleaned) return ''
  return Array.from(cleaned).slice(0, 2).join('').toLocaleUpperCase()
}

function tokenizeProjectName(name: string): string[] {
  const normalized = name
    .normalize('NFKC')
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .trim()
  return normalized
    .split(/[-_\s./\\]+/u)
    .map((part) => part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean)
}

function firstChar(token: string): string {
  return Array.from(token)[0] ?? ''
}

function abbrCandidates(name: string): string[] {
  const tokens = tokenizeProjectName(name)
  const candidates: string[] = []
  const push = (value: string) => {
    const normalized = normalizeProjectAbbr(value)
    if (normalized && !candidates.includes(normalized)) candidates.push(normalized)
  }

  if (tokens.length >= 2) {
    const first = tokens[0]!
    const second = tokens[1]!
    const last = tokens[tokens.length - 1]!
    push(firstChar(first) + firstChar(second))
    push(firstChar(first) + firstChar(last))
    for (let index = 2; index < tokens.length - 1; index++) {
      push(firstChar(first) + firstChar(tokens[index]!))
    }
    const firstChars = Array.from(first)
    if (firstChars.length >= 2) push(firstChars[0]! + firstChars[1]!)
    for (const char of Array.from(last).slice(1)) {
      push(firstChar(first) + char)
    }
  } else if (tokens.length === 1) {
    const chars = Array.from(tokens[0]!)
    if (chars.length === 1) {
      push(chars[0]!)
    } else if (cjkPattern.test(chars[0]!)) {
      push(chars[0]!)
      push(chars[0]! + chars[1]!)
      for (const char of chars.slice(2)) push(chars[0]! + char)
    } else {
      push(chars[0]! + chars[1]!)
      for (const char of chars.slice(2)) push(chars[0]! + char)
      push(chars[0]!)
    }
  }

  const fallbackChars = Array.from(name.replace(/\s+/gu, ''))
  if (fallbackChars.length) {
    const head = fallbackChars[0]!
    push(head)
    for (let digit = 2; digit <= 9; digit++) push(`${head}${digit}`)
  }

  return candidates.length ? candidates : ['P']
}

export function computeSmartProjectBadges(
  projects: readonly Project[],
  overrides: Readonly<Record<string, ProjectBadgeOverride>> = {},
): Map<string, ResolvedProjectBadge> {
  const used = new Set<string>()
  const resolved = new Map<string, ResolvedProjectBadge>()

  for (const project of projects) {
    const override = overrides[project.id]
    const customAbbr = override?.abbr ? normalizeProjectAbbr(override.abbr) : ''
    if (customAbbr) used.add(customAbbr)
  }

  projects.forEach((project, index) => {
    const override = overrides[project.id]
    const customAbbr = override?.abbr ? normalizeProjectAbbr(override.abbr) : ''
    const customHue = override?.hue && isProjectBadgeHue(override.hue) ? override.hue : undefined
    const autoHue = projectBadgeHues[index % projectBadgeHues.length]!

    let abbr = customAbbr
    if (!abbr) {
      const candidates = abbrCandidates(project.name)
      abbr = candidates.find((candidate) => !used.has(candidate)) ?? candidates[0]!
      used.add(abbr)
    }

    resolved.set(project.id, {
      abbr,
      hue: customHue ?? autoHue,
      customized: Boolean(customAbbr || customHue),
    })
  })

  return resolved
}

export function readProjectBadgeOverrides(): Record<string, ProjectBadgeOverride> {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const restored: Record<string, ProjectBadgeOverride> = {}
    for (const [id, entry] of Object.entries(parsed).slice(0, maxStoredOverrides)) {
      if (!id || id.length > 128 || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue
      }
      const record = entry as Record<string, unknown>
      const abbr = typeof record.abbr === 'string' ? normalizeProjectAbbr(record.abbr) : ''
      const hue = isProjectBadgeHue(record.hue) ? record.hue : undefined
      if (abbr || hue) {
        restored[id] = {
          ...(abbr ? { abbr } : {}),
          ...(hue ? { hue } : {}),
        }
      }
    }
    return restored
  } catch {
    return {}
  }
}

export function saveProjectBadgeOverrides(overrides: Record<string, ProjectBadgeOverride>): void {
  try {
    const cleaned: Record<string, ProjectBadgeOverride> = {}
    for (const [id, entry] of Object.entries(overrides).slice(0, maxStoredOverrides)) {
      const abbr = entry.abbr ? normalizeProjectAbbr(entry.abbr) : ''
      const hue = entry.hue && isProjectBadgeHue(entry.hue) ? entry.hue : undefined
      if (abbr || hue) {
        cleaned[id] = {
          ...(abbr ? { abbr } : {}),
          ...(hue ? { hue } : {}),
        }
      }
    }
    if (Object.keys(cleaned).length) localStorage.setItem(storageKey, JSON.stringify(cleaned))
    else localStorage.removeItem(storageKey)
  } catch {
    // Storage is optional for this preference.
  }
}
