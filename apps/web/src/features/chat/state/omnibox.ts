import type { Project } from '@/api'
import type { ResolvedProjectBadge } from './project-badges'

export interface ParsedOmniboxQuery {
  isAtQuery: boolean
  atToken: string
  project?: Project | undefined
  promptText: string
}

function normalizeToken(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase()
}

function projectSearchKeys(
  project: Project,
  badges: ReadonlyMap<string, ResolvedProjectBadge>,
): string[] {
  const abbr = badges.get(project.id)?.abbr
  return [abbr, project.name, project.workspaceName]
    .filter((item): item is string => Boolean(item))
    .map(normalizeToken)
}

export function matchAtProjects(
  atToken: string,
  projects: readonly Project[],
  badges: ReadonlyMap<string, ResolvedProjectBadge>,
): Project[] {
  const normalized = normalizeToken(atToken)
  if (!normalized) return [...projects]
  return projects.filter((project) =>
    projectSearchKeys(project, badges).some((key) => key.includes(normalized)),
  )
}

export function parseOmniboxQuery(
  raw: string,
  projects: readonly Project[],
  badges: ReadonlyMap<string, ResolvedProjectBadge>,
): ParsedOmniboxQuery {
  const leadingTrimmed = raw.trimStart()
  const trimmed = leadingTrimmed.trim()
  if (!trimmed.startsWith('@') || projects.length === 0) {
    return { isAtQuery: false, atToken: '', promptText: trimmed }
  }

  const match = /^@([^\s]*)(\s+[\s\S]*)?$/u.exec(leadingTrimmed)
  if (!match) {
    return { isAtQuery: false, atToken: '', promptText: trimmed }
  }

  const atToken = match[1] ?? ''
  const trailing = match[2]
  const hasBoundary = trailing !== undefined
  const rest = trailing?.trim() ?? ''
  const normalized = normalizeToken(atToken)

  if (!hasBoundary || !normalized) {
    return { isAtQuery: true, atToken, promptText: '' }
  }

  const exact = projects.find((project) =>
    projectSearchKeys(project, badges).some((key) => key === normalized),
  )
  const prefix =
    exact ??
    projects.find((project) =>
      projectSearchKeys(project, badges).some((key) => key.startsWith(normalized)),
    )

  if (!prefix) {
    return { isAtQuery: true, atToken, promptText: trimmed }
  }

  return {
    isAtQuery: true,
    atToken,
    project: prefix,
    promptText: rest,
  }
}
