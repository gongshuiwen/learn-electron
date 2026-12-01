import type { Project } from '@/api'

const selectionKey = 'ashore.chat.selection.v1'
const draftSelectionPrefix = 'draft:'

export type ProjectRef = Pick<Project, 'id' | 'name' | 'workspaceName'>

export function savedSelection(): { id?: string | null; project?: ProjectRef } {
  try {
    const value = localStorage.getItem(selectionKey)
    if (!value) return {}
    if (!value.startsWith(draftSelectionPrefix)) return { id: value }
    const saved = value.slice(draftSelectionPrefix.length)
    if (!saved) return { id: null }
    const project = JSON.parse(saved) as Partial<ProjectRef> | null
    return typeof project?.id === 'string' && typeof project.name === 'string'
      ? {
          id: null,
          project: {
            id: project.id,
            name: project.name,
            workspaceName:
              typeof project.workspaceName === 'string' ? project.workspaceName : project.name,
          },
        }
      : { id: null }
  } catch {
    return {}
  }
}

export function rememberSelection(id: string | null, project?: ProjectRef): void {
  try {
    const saved = project && {
      id: project.id,
      name: project.name,
      workspaceName: project.workspaceName,
    }
    localStorage.setItem(
      selectionKey,
      id ?? draftSelectionPrefix + (saved ? JSON.stringify(saved) : ''),
    )
  } catch {
    /* The server remains authoritative when browser storage is disabled. */
  }
}
