import type { Project } from '@/api'

const selectionKey = 'learn-electron.chat.selection.v1'
const draftSelectionPrefix = 'draft:'

export function savedSelection(): { id?: string | null; project?: Project } {
  try {
    const value = localStorage.getItem(selectionKey)
    if (!value) return {}
    if (!value.startsWith(draftSelectionPrefix)) return { id: value }
    const saved = value.slice(draftSelectionPrefix.length)
    if (!saved) return { id: null }
    const project = JSON.parse(saved) as Partial<Project> | null
    return typeof project?.id === 'string' && typeof project.name === 'string'
      ? { id: null, project: { id: project.id, name: project.name } }
      : { id: null }
  } catch {
    return {}
  }
}

export function rememberSelection(id: string | null, project?: Project): void {
  try {
    localStorage.setItem(
      selectionKey,
      id ?? draftSelectionPrefix + (project ? JSON.stringify(project) : ''),
    )
  } catch {
    /* The server remains authoritative when browser storage is disabled. */
  }
}
