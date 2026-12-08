import type { Project, ProjectColor } from '@/api'

export const projectBadgeHueLabels: Record<ProjectColor, string> = {
  pine: '墨绿',
  slate: '岩蓝',
  ochre: '暖赭',
  plum: '暮紫',
  rust: '砖红',
  moss: '苔绿',
}

export const projectBadgeHues = Object.keys(projectBadgeHueLabels) as ProjectColor[]

interface LegacyProjectBadge {
  abbr?: string | undefined
  hue?: ProjectColor | undefined
}

export interface ResolvedProjectBadge {
  abbr: string
  hue: ProjectColor
}

const storageKey = 'ashore.project-badges.v1'
const maxStoredOverrides = 200
const cjkPattern = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

export function projectBadgeText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\p{Cc}\s]+/gu, '')
    .toUpperCase()
}

export function normalizeProjectAbbr(raw: string): string {
  return Array.from(projectBadgeText(raw)).slice(0, 2).join('')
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

export function computeAutoProjectHue(id: string): ProjectColor {
  let colorIndex = 0
  for (const character of id)
    colorIndex = (colorIndex * 31 + character.codePointAt(0)!) % projectBadgeHues.length
  return projectBadgeHues[colorIndex]!
}

export function computeSmartProjectBadges(
  projects: readonly Pick<Project, 'id' | 'name' | 'shortName' | 'color'>[],
): Map<string, ResolvedProjectBadge> {
  const used = new Set<string>()
  const resolved = new Map<string, ResolvedProjectBadge>()

  for (const project of projects) {
    if (project.shortName) used.add(project.shortName)
  }

  // The list is newest first. Reserve automatic abbreviations for older projects first.
  for (const project of [...projects].reverse()) {
    let abbr = project.shortName
    if (!abbr) {
      const candidates = abbrCandidates(project.name)
      abbr = candidates.find((candidate) => !used.has(candidate)) ?? candidates[0]!
      used.add(abbr)
    }

    resolved.set(project.id, { abbr, hue: project.color ?? computeAutoProjectHue(project.id) })
  }

  return resolved
}

export function readProjectBadgeOverrides(): Record<string, LegacyProjectBadge> {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const restored = Object.create(null) as Record<string, LegacyProjectBadge>
    for (const [id, entry] of Object.entries(parsed).slice(0, maxStoredOverrides)) {
      if (!id || id.length > 128 || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue
      }
      const record = entry as Record<string, unknown>
      const abbr = typeof record.abbr === 'string' ? normalizeProjectAbbr(record.abbr) : ''
      const hue =
        typeof record.hue === 'string' && Object.hasOwn(projectBadgeHueLabels, record.hue)
          ? (record.hue as ProjectColor)
          : undefined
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

export function clearLegacyProjectBadge(
  id: string,
  fields: { shortName?: unknown; color?: unknown },
): void {
  if (fields.shortName === undefined && fields.color === undefined) return
  try {
    const overrides = readProjectBadgeOverrides()
    const entry = overrides[id]
    if (!entry) return
    if (fields.shortName !== undefined) delete entry.abbr
    if (fields.color !== undefined) delete entry.hue
    if (!entry.abbr && !entry.hue) delete overrides[id]
    if (Object.keys(overrides).length) localStorage.setItem(storageKey, JSON.stringify(overrides))
    else localStorage.removeItem(storageKey)
  } catch {
    // Failure to clean up the legacy cache does not undo the saved project.
  }
}
